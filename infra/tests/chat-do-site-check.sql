-- Conferência do PR 1 do Chat do site (migração 20261207120000_chat_do_site.sql), nos DOIS bancos, depois
-- de aplicar. Rodar de apps\web (dev pode ser pelo executor; prod é do Igor, depois do migrate-prod):
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\chat-do-site-check.sql
--
-- Existe porque o gate de drift não vê RLS, policy, ACL, CHECK, índice, trigger nem corpo de função.
-- Tudo o que escreve fica entre begin e rollback: duas lojas falsas (TA, TB, ids c4a70000-…) e os chats,
-- conversas, cadastros e o pedido delas. Cada bloco levanta 'FALHOU: …' e o script para ali. Leitura de
-- conferência sempre num comando separado da escrita (memória finding-select-na-mesma-expressao-ve-snapshot-antigo).
-- now() é um só na transação inteira: os asserts de data usam igualdade.
-- Sem erro, a última linha traz `r` com a assinatura dos objetos para a baseline (dentro da transação).
-- Antes da migração o bloco 1 falha com 'FALHOU: tabela public.chat_flows ausente': é o RED.
--
-- Lojas: TA = c4a70000-0000-4000-8000-00000000000a, TB = …0b. Chats: F1 (TA) = …f1, FB (TB) = …f2.
-- Dado inventado: telefones +55119000000xx, nada de loja real.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('c4a70000-0000-4000-8000-00000000000a', 'c4a70000-0000-4000-8000-00000000000a',
   'Check chat TA', 'check-chat-c4a7-ta'),
  ('c4a70000-0000-4000-8000-00000000000b', 'c4a70000-0000-4000-8000-00000000000b',
   'Check chat TB', 'check-chat-c4a7-tb');

-- 1) Contrato das tabelas: as três com RLS e UMA policy, só de leitura, para authenticated, por
--    app.has_membership(tenant_id); anon sem nada; authenticated só com SELECT; service_role com
--    SELECT/INSERT/UPDATE/DELETE. Colunas novas de site_captures, constraints pelo nome, FKs e índices.
do $$
declare
  v_tabela text;
  v_ruins text;
begin
  foreach v_tabela in array array['public.chat_flows', 'public.chat_flow_versions', 'public.chat_sessions'] loop
    if to_regclass(v_tabela) is null then
      raise exception 'FALHOU: tabela % ausente', v_tabela;
    end if;
    if (select c.relrowsecurity from pg_class c where c.oid = to_regclass(v_tabela)) is not true then
      raise exception 'FALHOU: RLS desligado em %', v_tabela;
    end if;
    if (select count(*) from pg_policy p where p.polrelid = to_regclass(v_tabela)) <> 1
       or not exists (
         select 1 from pg_policy p
          where p.polrelid = to_regclass(v_tabela) and p.polcmd = 'r' and p.polpermissive
            and p.polroles = array[(select r.oid from pg_roles r where r.rolname = 'authenticated')]
            and pg_get_expr(p.polqual, p.polrelid) like '%has_membership(tenant_id)%'
            and p.polwithcheck is null
       ) then
      raise exception 'FALHOU: % precisa de UMA policy, de SELECT, para authenticated, por app.has_membership(tenant_id)', v_tabela;
    end if;
    if has_table_privilege('anon', v_tabela, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('anon', v_tabela, 'SELECT,INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: anon com privilégio em %', v_tabela;
    end if;
    if not has_table_privilege('authenticated', v_tabela, 'SELECT') then
      raise exception 'FALHOU: authenticated sem SELECT em % (a policy de leitura não serve para nada)', v_tabela;
    end if;
    if has_table_privilege('authenticated', v_tabela, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('authenticated', v_tabela, 'INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: authenticated com escrita em %', v_tabela;
    end if;
    if (has_table_privilege('service_role', v_tabela, 'SELECT')
               and has_table_privilege('service_role', v_tabela, 'INSERT')
               and has_table_privilege('service_role', v_tabela, 'UPDATE')
               and has_table_privilege('service_role', v_tabela, 'DELETE')) is not true then
      raise exception 'FALHOU: service_role sem SELECT/INSERT/UPDATE/DELETE em %', v_tabela;
    end if;
  end loop;

  -- site_captures: as três colunas novas, e a escrita continua só do servidor.
  if (select count(*) from information_schema.columns c
       where c.table_schema = 'public' and c.table_name = 'site_captures'
         and (c.column_name, c.data_type, c.is_nullable, coalesce(c.column_default, '')) in (
           ('source', 'text', 'NO', '''site''::text'),
           ('chat_session_id', 'uuid', 'YES', ''),
           ('email_hash', 'text', 'YES', ''))) <> 3 then
    raise exception 'FALHOU: site_captures sem source (text not null default site), chat_session_id (uuid) e email_hash (text)';
  end if;
  if has_table_privilege('authenticated', 'public.site_captures', 'INSERT,UPDATE,DELETE,TRUNCATE')
     or has_any_column_privilege('authenticated', 'public.site_captures', 'INSERT,UPDATE')
     or has_table_privilege('anon', 'public.site_captures', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
     or has_any_column_privilege('anon', 'public.site_captures', 'SELECT,INSERT,UPDATE') then
    raise exception 'FALHOU: anon/authenticated com escrita em site_captures';
  end if;

  -- Constraints pelo nome (as stores leem o nome no 23505; a conferência do bloco 2 lê no 23514/23503).
  select string_agg(x.nome, ', ') into v_ruins
    from (values
      ('public.chat_flows', 'chat_flows_public_id_key', 'u'),
      ('public.chat_flows', 'chat_flows_tenant_id_id_key', 'u'),
      ('public.chat_flows', 'chat_flows_public_id_formato', 'c'),
      ('public.chat_flows', 'chat_flows_nome_tamanho', 'c'),
      ('public.chat_flows', 'chat_flows_status_valido', 'c'),
      ('public.chat_flows', 'chat_flows_publicado_tem_versao', 'c'),
      ('public.chat_flows', 'chat_flows_versao_positiva', 'c'),
      ('public.chat_flows', 'chat_flows_draft_objeto', 'c'),
      ('public.chat_flows', 'chat_flows_appearance_objeto', 'c'),
      ('public.chat_flows', 'chat_flows_settings_objeto', 'c'),
      ('public.chat_flows', 'chat_flows_dominios_limite', 'c'),
      ('public.chat_flows', 'chat_flows_rev_positivo', 'c'),
      ('public.chat_flow_versions', 'chat_flow_versions_pkey', 'p'),
      ('public.chat_flow_versions', 'chat_flow_versions_flow_fk', 'f'),
      ('public.chat_flow_versions', 'chat_flow_versions_versao_positiva', 'c'),
      ('public.chat_flow_versions', 'chat_flow_versions_flow_objeto', 'c'),
      ('public.chat_sessions', 'chat_sessions_tenant_event_unique', 'u'),
      ('public.chat_sessions', 'chat_sessions_flow_fk', 'f'),
      ('public.chat_sessions', 'chat_sessions_capture_fk', 'f'),
      ('public.chat_sessions', 'chat_sessions_status_valido', 'c'),
      ('public.chat_sessions', 'chat_sessions_fields_so_qualificado', 'c'),
      ('public.chat_sessions', 'chat_sessions_capture_so_qualificado', 'c'),
      ('public.chat_sessions', 'chat_sessions_versao_positiva', 'c'),
      ('public.chat_sessions', 'chat_sessions_answers_objeto', 'c'),
      ('public.chat_sessions', 'chat_sessions_fields_objeto', 'c'),
      ('public.chat_sessions', 'chat_sessions_context_tamanho', 'c'),
      ('public.site_captures', 'site_captures_source_valido', 'c'),
      ('public.site_captures', 'site_captures_email_hash_formato', 'c'),
      ('public.site_captures', 'site_captures_chat_session_fk', 'f')
    ) as x(tabela, nome, tipo)
   where not exists (
     select 1 from pg_constraint c
      where c.conrelid = to_regclass(x.tabela) and c.conname = x.nome and c.contype::text = x.tipo);
  if v_ruins is not null then
    raise exception 'FALHOU: constraints ausentes ou de outro tipo: %', v_ruins;
  end if;

  -- FKs: para onde apontam, quantas colunas e o que fazem no delete (c = cascade, n = set null).
  select string_agg(x.nome, ', ') into v_ruins
    from (values
      ('public.chat_flow_versions', 'chat_flow_versions_flow_fk', 'public.chat_flows', 2, 'c'),
      ('public.chat_sessions', 'chat_sessions_flow_fk', 'public.chat_flows', 2, 'c'),
      ('public.chat_sessions', 'chat_sessions_capture_fk', 'public.site_captures', 1, 'n'),
      ('public.site_captures', 'site_captures_chat_session_fk', 'public.chat_sessions', 1, 'n'),
      ('public.chat_flows', 'chat_flows_campaign_id_fkey', 'public.campaign_groups', 1, 'n'),
      ('public.chat_flows', 'chat_flows_tenant_id_fkey', 'public.organizations', 1, 'c'),
      ('public.chat_flow_versions', 'chat_flow_versions_tenant_id_fkey', 'public.organizations', 1, 'c'),
      ('public.chat_sessions', 'chat_sessions_tenant_id_fkey', 'public.organizations', 1, 'c')
    ) as x(tabela, nome, alvo, colunas, no_delete)
   where not exists (
     select 1 from pg_constraint c
      where c.conrelid = to_regclass(x.tabela) and c.conname = x.nome and c.contype = 'f'
        and c.confrelid = to_regclass(x.alvo) and array_length(c.conkey, 1) = x.colunas
        and c.confdeltype::text = x.no_delete);
  if v_ruins is not null then
    raise exception 'FALHOU: FKs fora do contrato (alvo, colunas ou on delete): %', v_ruins;
  end if;

  select string_agg(i.nome, ', ') into v_ruins
    from unnest(array['chat_flows_tenant_created_idx', 'chat_flows_campaign_idx', 'chat_sessions_flow_created_idx',
                      'chat_sessions_flow_status_idx', 'chat_sessions_capture_idx',
                      'site_captures_chat_session_idx']) as i(nome)
   where to_regclass('public.' || i.nome) is null;
  if v_ruins is not null then
    raise exception 'FALHOU: índices ausentes: %', v_ruins;
  end if;
end $$;

-- 2) CHECKs, uniques e FKs pelo insert direto. Cada caso roda num begin … exception e compara o SQLSTATE e o
--    nome da constraint que recusou: recusa por outro motivo também é falha. Nos comandos, %1$L = TA,
--    %2$L = TB, %3$L = F1 e %4$L = S0 (format).
do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
  tb constant uuid := 'c4a70000-0000-4000-8000-00000000000b';
  f1 constant uuid := 'c4a70000-0000-4000-8000-0000000000f1';
  fb constant uuid := 'c4a70000-0000-4000-8000-0000000000f2';
  s0 constant uuid := 'c4a70000-0000-4000-8000-0000000000e0';
  v_f public.chat_flows;
  v_s public.chat_sessions;
  v_c public.site_captures;
  v_caso record;
  v_estado text;
  v_constraint text;
  v_msg text;
begin
  -- O que tem de passar, com os padrões do contrato.
  insert into public.chat_flows (id, tenant_id, public_id, name, draft)
  values (f1, ta, 'gw_c4a7000000000ta1', 'Check chat', '{"v": 1, "start": "a", "nodes": [], "edges": []}'),
         (fb, tb, 'gw_c4a7000000000tb1', 'Check chat TB', '{"v": 1, "start": "a", "nodes": [], "edges": []}');
  select * into v_f from public.chat_flows where tenant_id = ta and id = f1;
  if v_f.status is distinct from 'draft' or v_f.published_version is not null or v_f.appearance is distinct from '{}'::jsonb
     or v_f.settings is distinct from '{}'::jsonb or v_f.allowed_domains is distinct from '{}'::text[] or v_f.campaign_id is not null
     or v_f.rev is distinct from 1 or v_f.created_at is distinct from now() or v_f.updated_at is distinct from now() then
    raise exception 'FALHOU: chat novo com padrão errado: %', row_to_json(v_f);
  end if;

  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version) values (s0, ta, f1, 1);
  select * into v_s from public.chat_sessions where tenant_id = ta and id = s0;
  if (v_s.status <> 'aberta' or v_s.answers <> '{}'::jsonb or v_s.filled <> '{}'::text[]
     or v_s.event_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or v_s.fields is not null or v_s.capture_id is not null or v_s.ended_at is not null) is not false then
    raise exception 'FALHOU: sessão nova com padrão errado: %', row_to_json(v_s);
  end if;

  insert into public.site_captures (tenant_id, whatsapp, event_id) values (ta, '+5511900000001', 'check-chat-site-1');
  select * into v_c from public.site_captures where tenant_id = ta and event_id = 'check-chat-site-1';
  if v_c.source is distinct from 'site' or v_c.chat_session_id is not null or v_c.email_hash is not null then
    raise exception 'FALHOU: cadastro do site com padrão errado: %', row_to_json(v_c);
  end if;

  -- O que tem de ser recusado.
  for v_caso in
    select * from (values
      ('chat: public_id fora do formato',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft) values (%1$L, 'gw_ABC', 'x', '{}')$q$,
       '23514', 'chat_flows_public_id_formato'),
      ('chat: public_id de TA repetido em TB',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft) values (%2$L, 'gw_c4a7000000000ta1', 'x', '{}')$q$,
       '23505', 'chat_flows_public_id_key'),
      ('chat: nome vazio',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft) values (%1$L, 'gw_c4a70000000000x1', '', '{}')$q$,
       '23514', 'chat_flows_nome_tamanho'),
      ('chat: nome com 81 caracteres',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft) values (%1$L, 'gw_c4a70000000000x2', repeat('n', 81), '{}')$q$,
       '23514', 'chat_flows_nome_tamanho'),
      ('chat: status desconhecido',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, status, published_version) values (%1$L, 'gw_c4a70000000000x3', 'x', '{}', 'xyz', 1)$q$,
       '23514', 'chat_flows_status_valido'),
      ('chat: publicado sem versão',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, status) values (%1$L, 'gw_c4a70000000000x4', 'x', '{}', 'published')$q$,
       '23514', 'chat_flows_publicado_tem_versao'),
      ('chat: pausado sem versão',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, status) values (%1$L, 'gw_c4a70000000000x5', 'x', '{}', 'paused')$q$,
       '23514', 'chat_flows_publicado_tem_versao'),
      ('chat: versão zero',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, published_version) values (%1$L, 'gw_c4a70000000000x6', 'x', '{}', 0)$q$,
       '23514', 'chat_flows_versao_positiva'),
      ('chat: draft que não é objeto',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft) values (%1$L, 'gw_c4a70000000000x7', 'x', '[]')$q$,
       '23514', 'chat_flows_draft_objeto'),
      ('chat: appearance que não é objeto',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, appearance) values (%1$L, 'gw_c4a70000000000x8', 'x', '{}', '[]')$q$,
       '23514', 'chat_flows_appearance_objeto'),
      ('chat: settings que não é objeto',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, settings) values (%1$L, 'gw_c4a70000000000x9', 'x', '{}', '"x"')$q$,
       '23514', 'chat_flows_settings_objeto'),
      ('chat: 11 sites autorizados',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, allowed_domains) values (%1$L, 'gw_c4a7000000000x10', 'x', '{}', (select array_agg('loja' || n || '.exemplo.com.br') from generate_series(1, 11) as g(n)))$q$,
       '23514', 'chat_flows_dominios_limite'),
      ('chat: rev zero',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, rev) values (%1$L, 'gw_c4a7000000000x11', 'x', '{}', 0)$q$,
       '23514', 'chat_flows_rev_positivo'),
      ('chat: campanha que não existe',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, campaign_id) values (%1$L, 'gw_c4a7000000000x12', 'x', '{}', 'c4a70000-0000-4000-8000-0000000000c9')$q$,
       '23503', 'chat_flows_campaign_id_fkey'),
      ('versão: chat de TA gravado como de TB',
       $q$insert into public.chat_flow_versions (flow_id, version, tenant_id, flow) values (%3$L, 1, %2$L, '{}')$q$,
       '23503', 'chat_flow_versions_flow_fk'),
      ('versão: número zero',
       $q$insert into public.chat_flow_versions (flow_id, version, tenant_id, flow) values (%3$L, 0, %1$L, '{}')$q$,
       '23514', 'chat_flow_versions_versao_positiva'),
      ('versão: roteiro que não é objeto',
       $q$insert into public.chat_flow_versions (flow_id, version, tenant_id, flow) values (%3$L, 9, %1$L, '[]')$q$,
       '23514', 'chat_flow_versions_flow_objeto'),
      ('sessão: status desconhecido',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, status) values (%1$L, %3$L, 1, 'xyz')$q$,
       '23514', 'chat_sessions_status_valido'),
      ('sessão: aberta com nome',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, fields) values (%1$L, %3$L, 1, '{"nome": "Ana"}')$q$,
       '23514', 'chat_sessions_fields_so_qualificado'),
      ('sessão: desqualificada com nome',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, status, fields) values (%1$L, %3$L, 1, 'desqualificado', '{"nome": "Ana"}')$q$,
       '23514', 'chat_sessions_fields_so_qualificado'),
      ('sessão: aberta ganha nome por update',
       $q$update public.chat_sessions set fields = '{"nome": "Ana"}' where id = %4$L$q$,
       '23514', 'chat_sessions_fields_so_qualificado'),
      ('sessão: vira desqualificada levando nome',
       $q$update public.chat_sessions set status = 'desqualificado', fields = '{"nome": "Ana"}' where id = %4$L$q$,
       '23514', 'chat_sessions_fields_so_qualificado'),
      ('sessão: aberta com cadastro',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, capture_id) values (%1$L, %3$L, 1, (select id from public.site_captures where event_id = 'check-chat-site-1'))$q$,
       '23514', 'chat_sessions_capture_so_qualificado'),
      ('sessão: qualificada com fields que não é objeto',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, status, fields) values (%1$L, %3$L, 1, 'qualificado', '[]')$q$,
       '23514', 'chat_sessions_fields_objeto'),
      ('sessão: answers que não é objeto',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, answers) values (%1$L, %3$L, 1, '[]')$q$,
       '23514', 'chat_sessions_answers_objeto'),
      ('sessão: versão zero',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version) values (%1$L, %3$L, 0)$q$,
       '23514', 'chat_sessions_versao_positiva'),
      ('sessão: contexto com 121 caracteres',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, context) values (%1$L, %3$L, 1, repeat('k', 121))$q$,
       '23514', 'chat_sessions_context_tamanho'),
      ('sessão: chat de TA gravado como de TB',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version) values (%2$L, %3$L, 1)$q$,
       '23503', 'chat_sessions_flow_fk'),
      ('sessão: event_id repetido na loja',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, event_id) select tenant_id, flow_id, 1, event_id from public.chat_sessions where id = %4$L$q$,
       '23505', 'chat_sessions_tenant_event_unique'),
      ('cadastro: source desconhecido',
       $q$insert into public.site_captures (tenant_id, whatsapp, event_id, source) values (%1$L, '+5511900000002', 'check-chat-site-2', 'xyz')$q$,
       '23514', 'site_captures_source_valido'),
      ('cadastro: email_hash curto',
       $q$insert into public.site_captures (tenant_id, whatsapp, event_id, email_hash) values (%1$L, '+5511900000002', 'check-chat-site-3', 'abc')$q$,
       '23514', 'site_captures_email_hash_formato'),
      ('cadastro: email_hash em maiúsculas',
       $q$insert into public.site_captures (tenant_id, whatsapp, event_id, email_hash) values (%1$L, '+5511900000002', 'check-chat-site-4', repeat('A', 64))$q$,
       '23514', 'site_captures_email_hash_formato'),
      ('cadastro: sessão que não existe',
       $q$insert into public.site_captures (tenant_id, whatsapp, event_id, source, chat_session_id) values (%1$L, '+5511900000002', 'check-chat-site-5', 'chat', 'c4a70000-0000-4000-8000-0000000000e9')$q$,
       '23503', 'site_captures_chat_session_fk')
    ) as t(nome, comando, estado, constraint_esperada)
  loop
    begin
      execute format(v_caso.comando, ta, tb, f1, s0);
      v_estado := 'aceito';
      v_constraint := null;
      v_msg := null;
    exception when others then
      get stacked diagnostics v_estado = returned_sqlstate, v_constraint = constraint_name, v_msg = message_text;
    end;
    if v_estado is distinct from v_caso.estado or v_constraint is distinct from v_caso.constraint_esperada then
      raise exception 'FALHOU: % → % / % (%); esperado % / %',
        v_caso.nome, v_estado, v_constraint, v_msg, v_caso.estado, v_caso.constraint_esperada;
    end if;
  end loop;

  -- Nada do que foi recusado ficou.
  if (select count(*) from public.chat_flows where tenant_id in (ta, tb)) <> 2
     or (select count(*) from public.chat_sessions where tenant_id in (ta, tb)) <> 1
     or (select count(*) from public.chat_flow_versions where tenant_id in (ta, tb)) <> 0
     or (select count(*) from public.site_captures where tenant_id in (ta, tb)) <> 1 then
    raise exception 'FALHOU: um caso recusado deixou linha';
  end if;
  select * into v_s from public.chat_sessions where id = s0;
  if v_s.status is distinct from 'aberta' or v_s.fields is not null then
    raise exception 'FALHOU: a sessão S0 mudou num caso recusado: %', row_to_json(v_s);
  end if;
end $$;

-- 3) A liberação por loja: coluna, trigger e a trava na prática. O servidor liga e desliga; authenticated,
--    mesmo com grant por coluna (o cenário que a trava existe para segurar), não liga.
do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
begin
  if not exists (
    select 1 from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = 'tenant_settings' and c.column_name = 'chat_enabled'
       and c.data_type = 'boolean' and c.is_nullable = 'NO' and c.column_default = 'false'
  ) then
    raise exception 'FALHOU: tenant_settings.chat_enabled não é boolean not null default false';
  end if;
  -- tgtype: 1 = por linha, 2 = before, 4 = insert, 16 = update.
  if not exists (
    select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
     where t.tgrelid = 'public.tenant_settings'::regclass and not t.tgisinternal
       and t.tgname = 'tenant_settings_guard_chat_flag' and t.tgenabled = 'O'
       and (t.tgtype & 23) = 23
       and p.oid = to_regprocedure('public.tenant_settings_guard_chat_flag()')
       and p.prosrc like '%chat_enabled%' and not p.prosecdef
       and exists (select 1 from unnest(p.proconfig) as c(cfg) where c.cfg like 'search_path=%')
  ) then
    raise exception 'FALHOU: tenant_settings sem o trigger tenant_settings_guard_chat_flag (before insert or update, por linha, ligado, search_path fixo)';
  end if;
  if has_function_privilege('anon', 'public.tenant_settings_guard_chat_flag()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.tenant_settings_guard_chat_flag()', 'EXECUTE') then
    raise exception 'FALHOU: anon/authenticated com EXECUTE em tenant_settings_guard_chat_flag';
  end if;

  insert into public.tenant_settings (tenant_id, chat_enabled) values (ta, true);
  update public.tenant_settings set chat_enabled = false where tenant_id = ta;
  if not found then
    raise exception 'FALHOU: o servidor não desligou chat_enabled';
  end if;
  update public.tenant_settings set chat_enabled = true where tenant_id = ta;
end $$;

grant insert (tenant_id, chat_enabled) on public.tenant_settings to authenticated;
set local role authenticated;

do $$
begin
  begin
    insert into public.tenant_settings (tenant_id, chat_enabled)
    values ('c4a70000-0000-4000-8000-00000000000b', true);
    raise exception 'FALHOU: authenticated ligou chat_enabled';
  exception when insufficient_privilege then
    if sqlerrm not like '%chat_enabled so pode ser alterado pelo servidor%' then
      raise exception 'FALHOU: recusado por outro motivo, não pela trava: %', sqlerrm;
    end if;
  end;
end $$;

reset role;
revoke insert (tenant_id, chat_enabled) on public.tenant_settings from authenticated;

-- 4) public.chat_publicar: contrato, numeração das versões, a loja errada e o rev conferido sob a trava (p_rev).
do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
  tb constant uuid := 'c4a70000-0000-4000-8000-00000000000b';
  f1 constant uuid := 'c4a70000-0000-4000-8000-0000000000f1';
  v_r1 constant jsonb := '{"v": 1, "start": "p1", "nodes": [], "edges": []}';
  v_r2 constant jsonb := '{"v": 1, "start": "p2", "nodes": [], "edges": []}';
  v_r3 constant jsonb := '{"v": 1, "start": "p3", "nodes": [], "edges": []}';
  v_r4 constant jsonb := '{"v": 1, "start": "p4", "nodes": [], "edges": []}';
  v_por constant uuid := 'c4a70000-0000-4000-8000-0000000000d1';
  v_ruins text;
  v_src text;
  v_n integer;
  v_f public.chat_flows;
  v_v public.chat_flow_versions;
  v_msg text;
begin
  select string_agg(f.sig, ', ') into v_ruins
    from (values ('public.chat_publicar(uuid,uuid,jsonb,uuid,integer)')) as f(sig)
    left join pg_proc p on p.oid = to_regprocedure(f.sig)
   where p.oid is null
      or not p.prosecdef
      or not exists (select 1 from unnest(p.proconfig) as c(cfg) where c.cfg = 'search_path=""')
      or pg_get_function_result(p.oid) <> 'integer'
      or has_function_privilege('anon', p.oid, 'EXECUTE')
      or has_function_privilege('authenticated', p.oid, 'EXECUTE')
      or not has_function_privilege('service_role', p.oid, 'EXECUTE');
  if v_ruins is not null then
    raise exception 'FALHOU: fora do contrato (existe, security definer, search_path vazio, devolve integer, EXECUTE só do service_role): %', v_ruins;
  end if;

  -- A trava vem antes de gravar a versão: duas publicações ao mesmo tempo não pegam o mesmo número.
  select regexp_replace(lower(p.prosrc), '--[^\n]*', '', 'g') into v_src
    from pg_proc p where p.oid = 'public.chat_publicar(uuid,uuid,jsonb,uuid,integer)'::regprocedure;
  if (0 < position('for update' in v_src)
          and position('for update' in v_src) < position('insert into public.chat_flow_versions' in v_src)
          and position('f.tenant_id = p_tenant' in v_src) > 0) is not true then
    raise exception 'FALHOU: chat_publicar precisa travar o chat (com a loja) antes de gravar a versão';
  end if;

  -- Primeira publicação
  v_n := public.chat_publicar(ta, f1, v_r1, v_por);
  select * into v_f from public.chat_flows where tenant_id = ta and id = f1;
  select * into v_v from public.chat_flow_versions where flow_id = f1 and version = 1;
  if v_n is distinct from 1 or v_f.status is distinct from 'published' or v_f.published_version is distinct from 1
     or v_f.rev is distinct from 2 or v_f.draft is distinct from v_r1
     or v_v.tenant_id is distinct from ta or v_v.flow is distinct from v_r1
     or v_v.published_by is distinct from v_por or v_v.published_at is distinct from now() then
    raise exception 'FALHOU: primeira publicação devolveu %, chat % e versão %', v_n, row_to_json(v_f), row_to_json(v_v);
  end if;

  -- Segunda: versão 2, a 1 fica como estava
  v_n := public.chat_publicar(ta, f1, v_r2, null);
  select * into v_f from public.chat_flows where tenant_id = ta and id = f1;
  select * into v_v from public.chat_flow_versions where flow_id = f1 and version = 1;
  if v_n is distinct from 2 or v_f.published_version is distinct from 2 or v_f.rev is distinct from 3
     or v_f.draft is distinct from v_r2 or v_v.flow is distinct from v_r1 then
    raise exception 'FALHOU: segunda publicação devolveu %, chat % e versão 1 %', v_n, row_to_json(v_f), row_to_json(v_v);
  end if;

  -- Chat pausado volta a publicado
  update public.chat_flows set status = 'paused' where tenant_id = ta and id = f1;
  v_n := public.chat_publicar(ta, f1, v_r3, null);
  select * into v_f from public.chat_flows where tenant_id = ta and id = f1;
  if v_n is distinct from 3 or v_f.status is distinct from 'published' or v_f.published_version is distinct from 3 or v_f.rev is distinct from 4 then
    raise exception 'FALHOU: publicar o chat pausado devolveu % e deixou %', v_n, row_to_json(v_f);
  end if;

  -- Outra loja não acha o chat; chat que não existe também não
  begin
    perform public.chat_publicar(tb, f1, v_r1, null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'chat_nao_encontrado' then
    raise exception 'FALHOU: TB publicou o chat de TA, ou foi recusada com outra mensagem: %', v_msg;
  end if;
  begin
    perform public.chat_publicar(ta, 'c4a70000-0000-4000-8000-0000000000f9', v_r1, null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'chat_nao_encontrado' then
    raise exception 'FALHOU: chat inexistente publicado, ou recusado com outra mensagem: %', v_msg;
  end if;

  select * into v_f from public.chat_flows where tenant_id = ta and id = f1;
  if (select count(*) from public.chat_flow_versions where flow_id = f1) is distinct from 3
     or (select count(*) from public.chat_flow_versions where tenant_id = tb) is distinct from 0
     or v_f.published_version is distinct from 3 or v_f.rev is distinct from 4 or v_f.draft is distinct from v_r3 then
    raise exception 'FALHOU: a publicação recusada mexeu no chat de TA: %', row_to_json(v_f);
  end if;

  -- A assinatura de 4 argumentos saiu: as chamadas sem p_rev caem na nova (p_rev nulo, sem conferência).
  if to_regprocedure('public.chat_publicar(uuid,uuid,jsonb,uuid)') is not null then
    raise exception 'FALHOU: chat_publicar de 4 argumentos ainda existe ao lado da de 5';
  end if;

  -- p_rev errado (o chat está no rev 4): rev_conflito e nada gravado
  begin
    perform public.chat_publicar(ta, f1, v_r4, null, 3);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  select * into v_f from public.chat_flows where tenant_id = ta and id = f1;
  if v_msg is distinct from 'rev_conflito'
     or (select count(*) from public.chat_flow_versions where flow_id = f1) is distinct from 3
     or v_f.status is distinct from 'published' or v_f.published_version is distinct from 3 or v_f.rev is distinct from 4
     or v_f.draft is distinct from v_r3 then
    raise exception 'FALHOU: p_rev errado deu % e deixou o chat %', v_msg, row_to_json(v_f);
  end if;

  -- Duas publicações com o mesmo p_rev: a primeira publica (versão 4, rev 5), a segunda dá rev_conflito
  v_n := public.chat_publicar(ta, f1, v_r4, null, 4);
  begin
    perform public.chat_publicar(ta, f1, v_r1, null, 4);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  select * into v_f from public.chat_flows where tenant_id = ta and id = f1;
  if v_n is distinct from 4 or v_msg is distinct from 'rev_conflito'
     or (select count(*) from public.chat_flow_versions where flow_id = f1) is distinct from 4
     or v_f.published_version is distinct from 4 or v_f.rev is distinct from 5 or v_f.draft is distinct from v_r4 then
    raise exception 'FALHOU: mesmo p_rev duas vezes devolveu % e %, chat %', v_n, v_msg, row_to_json(v_f);
  end if;
end $$;

-- 5) public.chat_concluir: contrato, loja errada, sessão desqualificada, número ruim, o cadastro gravado,
--    a segunda chamada (idempotência), event_id que já era de um cadastro, link de outra loja e os dois
--    on delete set null.
do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
  tb constant uuid := 'c4a70000-0000-4000-8000-00000000000b';
  f1 constant uuid := 'c4a70000-0000-4000-8000-0000000000f1';
  s1 constant uuid := 'c4a70000-0000-4000-8000-0000000000e1';
  s2 constant uuid := 'c4a70000-0000-4000-8000-0000000000e2';
  s3 constant uuid := 'c4a70000-0000-4000-8000-0000000000e3';
  s4 constant uuid := 'c4a70000-0000-4000-8000-0000000000e4';
  v_sig constant text := 'public.chat_concluir(uuid,uuid,text,text,jsonb,jsonb,text[],text,text,text,uuid)';
  v_hash constant text := repeat('ab', 32);
  v_campos constant jsonb := '{"nome": "Ana", "textos": {"n9": "Loja de bairro"}, "email": true}';
  v_respostas constant jsonb := '{"p1": "loja", "p2": "semana"}';
  v_ruins text;
  v_src text;
  v_la uuid;
  v_lb uuid;
  v_r record;
  v_r2 record;
  v_s public.chat_sessions;
  v_c public.site_captures;
  v_previo uuid;
  v_msg text;
  v_estado text;
begin
  select string_agg(f.sig, ', ') into v_ruins
    from (values (v_sig)) as f(sig)
    left join pg_proc p on p.oid = to_regprocedure(f.sig)
   where p.oid is null
      or not p.prosecdef
      or not exists (select 1 from unnest(p.proconfig) as c(cfg) where c.cfg = 'search_path=""')
      or pg_get_function_result(p.oid) <> 'TABLE(capture_id uuid, novo boolean)'
      or has_function_privilege('anon', p.oid, 'EXECUTE')
      or has_function_privilege('authenticated', p.oid, 'EXECUTE')
      or not has_function_privilege('service_role', p.oid, 'EXECUTE');
  if v_ruins is not null then
    raise exception 'FALHOU: fora do contrato (existe, security definer, search_path vazio, devolve (capture_id, novo), EXECUTE só do service_role): %', v_ruins;
  end if;

  -- Prova do toque duplo (a conferência é uma sessão só; a prova é a ordem no corpo mais a semântica do
  -- Postgres: em READ COMMITTED o segundo for update espera o primeiro commit e relê a linha já qualificada).
  select regexp_replace(lower(p.prosrc), '--[^\n]*', '', 'g') into v_src
    from pg_proc p where p.oid = to_regprocedure(v_sig);
  if (0 < position('for update' in v_src)
          and position('for update' in v_src) < position('v_sessao.status = ''qualificado''' in v_src)
          and position('v_sessao.status = ''qualificado''' in v_src) < position('insert into public.site_captures' in v_src)
          and position('insert into public.site_captures' in v_src) < position('update public.chat_sessions' in v_src)
          and position('s.tenant_id = p_tenant' in v_src) > 0
          and position('do nothing' in v_src) > 0) is not true then
    raise exception 'FALHOU: chat_concluir precisa travar a sessão (com a loja) antes de olhar o status e de gravar o cadastro';
  end if;

  insert into public.tracked_links (tenant_id, slug, target_url)
  values (ta, 'check-chat-c4a7-la', 'https://chat.whatsapp.com/check-chat-ta') returning id into v_la;
  insert into public.tracked_links (tenant_id, slug, target_url)
  values (tb, 'check-chat-c4a7-lb', 'https://chat.whatsapp.com/check-chat-tb') returning id into v_lb;

  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version, answers, filled, last_node, context,
    page_url, entry_url, referrer, utm_source, utm_medium, utm_campaign, utm_content, utm_term,
    fbclid, gclid, fbc, fbp, embed_origin)
  values (s1, ta, f1, 1, '{"p1": "loja"}', array['n1'], 'p2', 'Kit Verão',
    'https://loja-exemplo.com.br/atendimento', 'https://loja-exemplo.com.br/?utm_source=ig', 'https://l.instagram.com/',
    'ig', 'paid', 'check-chat-camp', 'check-chat-anuncio', 'check-chat-conj',
    'check-fbclid', 'check-gclid', 'fb.1.1700000000000.check-fbclid', 'fb.1.1700000000000.1234567890',
    'https://loja-exemplo.com.br');
  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version, status, end_node, reason, ended_at)
  values (s2, ta, f1, 1, 'desqualificado', 'fim_familia', 'Só pra família', now());
  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version, event_id)
  values (s3, ta, f1, 1, 'check-chat-evento-repetido');
  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version) values (s4, ta, f1, 1);

  -- Loja errada e sessão que não existe: não acha, não grava
  begin
    perform * from public.chat_concluir(tb, s1, '+5511900000011', null, v_campos, v_respostas, array['n1', 'n7'],
              'fim_q', 'quente', 'AT-Q', null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'sessao_nao_encontrada' then
    raise exception 'FALHOU: TB concluiu a sessão de TA, ou foi recusada com outra mensagem: %', v_msg;
  end if;
  begin
    perform * from public.chat_concluir(ta, 'c4a70000-0000-4000-8000-0000000000e9', '+5511900000011', null, v_campos,
              v_respostas, array['n1', 'n7'], 'fim_q', 'quente', 'AT-Q', null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'sessao_nao_encontrada' then
    raise exception 'FALHOU: sessão inexistente concluída, ou recusada com outra mensagem: %', v_msg;
  end if;

  -- Sessão desqualificada nunca vira cadastro
  begin
    perform * from public.chat_concluir(ta, s2, '+5511900000012', null, v_campos, v_respostas, array['n1', 'n7'],
              'fim_q', 'quente', 'AT-Q', null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'sessao_desqualificada' then
    raise exception 'FALHOU: sessão desqualificada concluída, ou recusada com outra mensagem: %', v_msg;
  end if;

  -- Número que não dá chave de telefone, número nulo e hash de e-mail fora do formato
  begin
    perform * from public.chat_concluir(ta, s1, '12345', null, v_campos, v_respostas, array['n1', 'n7'],
              'fim_q', 'quente', 'AT-Q', null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'whatsapp_invalido' then
    raise exception 'FALHOU: número sem chave de telefone aceito, ou recusado com outra mensagem: %', v_msg;
  end if;
  begin
    perform * from public.chat_concluir(ta, s1, null, null, v_campos, v_respostas, array['n1', 'n7'],
              'fim_q', 'quente', 'AT-Q', null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'whatsapp_invalido' then
    raise exception 'FALHOU: número nulo aceito, ou recusado com outra mensagem: %', v_msg;
  end if;
  begin
    perform * from public.chat_concluir(ta, s1, '+5511900000011', 'abc', v_campos, v_respostas, array['n1', 'n7'],
              'fim_q', 'quente', 'AT-Q', null);
    v_estado := 'aceito';
  exception when check_violation then
    get stacked diagnostics v_estado = constraint_name;
  end;
  if v_estado is distinct from 'site_captures_email_hash_formato' then
    raise exception 'FALHOU: hash de e-mail fora do formato aceito, ou recusado por outra constraint: %', v_estado;
  end if;

  -- Nenhuma das recusas gravou nada
  select * into v_s from public.chat_sessions where tenant_id = ta and id = s1;
  select * into v_r from public.chat_sessions where tenant_id = ta and id = s2;
  if v_s.status is distinct from 'aberta' or v_s.fields is not null or v_s.capture_id is not null
     or v_r.status is distinct from 'desqualificado' or v_r.fields is not null or v_r.capture_id is not null
     or exists (select 1 from public.site_captures c where c.tenant_id in (ta, tb) and c.source = 'chat') then
    raise exception 'FALHOU: uma conclusão recusada gravou cadastro ou mudou a sessão';
  end if;

  -- S1 conclui: um cadastro, com a origem da sessão
  select * into v_r from public.chat_concluir(ta, s1, '+5511900000011', v_hash, v_campos, v_respostas,
            array['n1', 'n7'], 'fim_q', 'quente', 'AT-Q', v_la);
  if v_r.novo is not true or v_r.capture_id is null then
    raise exception 'FALHOU: a primeira conclusão devolveu %', row_to_json(v_r);
  end if;
  select * into v_c from public.site_captures where tenant_id = ta and id = v_r.capture_id;
  select * into v_s from public.chat_sessions where tenant_id = ta and id = s1;
  if v_c.id is null or v_c.whatsapp is distinct from '+5511900000011' or v_c.phone_key is distinct from '1100000011'
     or v_c.event_id is distinct from v_s.event_id or v_c.source is distinct from 'chat'
     or v_c.chat_session_id is distinct from s1 or v_c.email_hash is distinct from v_hash
     or v_c.tracked_link_id is distinct from v_la
     or v_c.page_url is distinct from 'https://loja-exemplo.com.br/atendimento'
     or v_c.utm_source is distinct from 'ig' or v_c.utm_medium is distinct from 'paid'
     or v_c.utm_campaign is distinct from 'check-chat-camp' or v_c.utm_content is distinct from 'check-chat-anuncio'
     or v_c.utm_term is distinct from 'check-chat-conj' or v_c.fbclid is distinct from 'check-fbclid'
     or v_c.fbc is distinct from 'fb.1.1700000000000.check-fbclid'
     or v_c.fbp is distinct from 'fb.1.1700000000000.1234567890' then
    raise exception 'FALHOU: cadastro do chat gravado errado: %', row_to_json(v_c);
  end if;
  if v_s.status is distinct from 'qualificado' or v_s.capture_id is distinct from v_r.capture_id
     or v_s.fields is distinct from v_campos or v_s.answers is distinct from v_respostas
     or v_s.filled is distinct from array['n1', 'n7'] or v_s.end_node is distinct from 'fim_q'
     or v_s.last_node is distinct from 'fim_q' or v_s.label is distinct from 'quente'
     or v_s.code is distinct from 'AT-Q' or v_s.ended_at is distinct from now()
     or v_s.context is distinct from 'Kit Verão' then
    raise exception 'FALHOU: sessão concluída gravada errada: %', row_to_json(v_s);
  end if;

  -- Segunda chamada (toque duplo), até com dados diferentes: o mesmo cadastro, novo = false, nada muda
  select * into v_r2 from public.chat_concluir(ta, s1, '+5511900000099', null, '{"nome": "Outra"}', '{}',
            array[]::text[], 'fim_outro', 'morna', 'AT-M', null);
  if v_r2.novo is not false or v_r2.capture_id is distinct from v_r.capture_id then
    raise exception 'FALHOU: a segunda conclusão devolveu % (a primeira foi %)', row_to_json(v_r2), row_to_json(v_r);
  end if;
  select * into v_c from public.site_captures where tenant_id = ta and id = v_r.capture_id;
  select * into v_s from public.chat_sessions where tenant_id = ta and id = s1;
  if (select count(*) from public.site_captures c where c.tenant_id = ta and c.source = 'chat') is distinct from 1
     or v_c.whatsapp is distinct from '+5511900000011' or v_c.email_hash is distinct from v_hash
     or v_s.label is distinct from 'quente' or v_s.code is distinct from 'AT-Q'
     or v_s.fields is distinct from v_campos or v_s.end_node is distinct from 'fim_q' then
    raise exception 'FALHOU: a segunda conclusão gravou outro cadastro ou mexeu no primeiro';
  end if;

  -- S3: o event_id já era de um cadastro da loja (o site mandou o mesmo id). Sem segundo cadastro.
  insert into public.site_captures (tenant_id, whatsapp, event_id)
  values (ta, '+5511900000013', 'check-chat-evento-repetido') returning id into v_previo;
  select * into v_r from public.chat_concluir(ta, s3, '+5511900000013', null, null, null, null,
            'fim_q', null, null, null);
  select * into v_c from public.site_captures where tenant_id = ta and id = v_previo;
  select * into v_s from public.chat_sessions where tenant_id = ta and id = s3;
  if v_r.novo is not true or v_r.capture_id is distinct from v_previo or v_c.source is distinct from 'site'
     or (select count(*) from public.site_captures c where c.tenant_id = ta and c.event_id = 'check-chat-evento-repetido') is distinct from 1
     or v_s.status is distinct from 'qualificado' or v_s.capture_id is distinct from v_previo
     or v_s.fields is not null or v_s.answers is distinct from '{}'::jsonb or v_s.filled is distinct from '{}'::text[] then
    raise exception 'FALHOU: event_id repetido devolveu %, cadastro % e sessão %', row_to_json(v_r), row_to_json(v_c), row_to_json(v_s);
  end if;

  -- S4: link de campanha de OUTRA loja não entra no cadastro (o cadastro não se perde)
  select * into v_r from public.chat_concluir(ta, s4, '+5511900000014', null, '{"nome": "Bia"}', '{"p1": "loja"}',
            array['n1', 'n7'], 'fim_q', 'morna', 'AT-M', v_lb);
  select * into v_c from public.site_captures where tenant_id = ta and id = v_r.capture_id;
  if v_r.novo is not true or v_c.id is null or v_c.tracked_link_id is not null or v_c.source is distinct from 'chat' then
    raise exception 'FALHOU: link de TB entrou no cadastro de TA: %', row_to_json(v_c);
  end if;

  -- on delete set null dos dois lados: apagar o cadastro não apaga a conversa, e vice-versa
  delete from public.site_captures where tenant_id = ta and id = v_r.capture_id;
  select * into v_s from public.chat_sessions where tenant_id = ta and id = s4;
  if v_s.id is null or v_s.status is distinct from 'qualificado' or v_s.capture_id is not null then
    raise exception 'FALHOU: apagar o cadastro mexeu errado na sessão S4: %', row_to_json(v_s);
  end if;
  select * into v_r2 from public.chat_concluir(ta, s4, '+5511900000014', null, null, null, null, 'fim_q', null, null, null);
  if v_r2.novo is not false or v_r2.capture_id is not null
     or exists (select 1 from public.site_captures c where c.tenant_id = ta and c.chat_session_id = s4) then
    raise exception 'FALHOU: concluir de novo a sessão cujo cadastro foi apagado devolveu % ou recriou o cadastro', row_to_json(v_r2);
  end if;
  select c.id into v_previo from public.site_captures c where c.tenant_id = ta and c.chat_session_id = s1;
  delete from public.chat_sessions where tenant_id = ta and id = s1;
  select * into v_c from public.site_captures where tenant_id = ta and id = v_previo;
  if v_c.id is null or v_c.chat_session_id is not null or v_c.source is distinct from 'chat' then
    raise exception 'FALHOU: apagar a sessão mexeu errado no cadastro: %', row_to_json(v_c);
  end if;
end $$;

-- 6) Os privilégios na prática. authenticated sem loja (sem JWT, app.has_membership é falso) não lê linha
--    nenhuma, não escreve e não executa as RPCs; anon nem lê. Nos comandos, %1$L = TA, %2$L = F1, %3$L = S4.
set local role authenticated;

do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
  f1 constant uuid := 'c4a70000-0000-4000-8000-0000000000f1';
  s4 constant uuid := 'c4a70000-0000-4000-8000-0000000000e4';
  v_caso record;
  v_estado text;
  v_n bigint;
begin
  select (select count(*) from public.chat_flows) + (select count(*) from public.chat_flow_versions)
       + (select count(*) from public.chat_sessions) into v_n;
  if v_n <> 0 then
    raise exception 'FALHOU: authenticated sem loja leu % linha(s) do chat', v_n;
  end if;
  for v_caso in
    select * from (values
      ('insert em chat_flows',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft) values (%1$L, 'gw_c4a7000000000au1', 'x', '{}')$q$),
      ('update em chat_flows', $q$update public.chat_flows set status = 'paused'$q$),
      ('delete em chat_flow_versions', $q$delete from public.chat_flow_versions$q$),
      ('insert em chat_sessions',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version) values (%1$L, %2$L, 1)$q$),
      ('update em chat_sessions', $q$update public.chat_sessions set status = 'qualificado'$q$),
      ('chat_publicar',
       $q$select public.chat_publicar(%1$L, %2$L, '{}', null)$q$),
      ('chat_concluir',
       $q$select * from public.chat_concluir(%1$L, %3$L, '+5511900000015', null, null, null, null, 'fim_q', null, null, null)$q$)
    ) as t(nome, comando)
  loop
    begin
      execute format(v_caso.comando, ta, f1, s4);
      v_estado := 'aceito';
    exception when others then
      get stacked diagnostics v_estado = returned_sqlstate;
    end;
    if v_estado is distinct from '42501' then
      raise exception 'FALHOU: authenticated, % → % (esperado 42501)', v_caso.nome, v_estado;
    end if;
  end loop;
end $$;

reset role;
set local role anon;

do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
  f1 constant uuid := 'c4a70000-0000-4000-8000-0000000000f1';
  s4 constant uuid := 'c4a70000-0000-4000-8000-0000000000e4';
  v_caso record;
  v_estado text;
begin
  for v_caso in
    select * from (values
      ('select em chat_flows', $q$select count(*) from public.chat_flows$q$),
      ('select em chat_flow_versions', $q$select count(*) from public.chat_flow_versions$q$),
      ('select em chat_sessions', $q$select count(*) from public.chat_sessions$q$),
      ('chat_publicar',
       $q$select public.chat_publicar(%1$L, %2$L, '{}', null)$q$),
      ('chat_concluir',
       $q$select * from public.chat_concluir(%1$L, %3$L, '+5511900000015', null, null, null, null, 'fim_q', null, null, null)$q$)
    ) as t(nome, comando)
  loop
    begin
      execute format(v_caso.comando, ta, f1, s4);
      v_estado := 'aceito';
    exception when others then
      get stacked diagnostics v_estado = returned_sqlstate;
    end;
    if v_estado is distinct from '42501' then
      raise exception 'FALHOU: anon, % → % (esperado 42501)', v_caso.nome, v_estado;
    end if;
  end loop;
end $$;

reset role;

-- 7) A premissa do spec: o cadastro do chat (source = 'chat', sem link de campanha) entra no funil de
--    anúncios como cadastro e casa com o pedido pela chave de telefone, sem mexer em relatório nenhum.
--    O pedido vem sem o 55 e sem o nono dígito, como o Bling costuma mandar.
do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
  f1 constant uuid := 'c4a70000-0000-4000-8000-0000000000f1';
  s5 constant uuid := 'c4a70000-0000-4000-8000-0000000000e5';
  v_hoje constant date := (now() at time zone 'America/Sao_Paulo')::date;
  v_r record;
  v_c public.site_captures;
  v_rel jsonb;
  v_linha jsonb;
begin
  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version, utm_source, utm_campaign, utm_term, utm_content)
  values (s5, ta, f1, 1, 'ig', 'check-funil-camp', 'check-funil-conj', 'check-funil-anuncio');
  select * into v_r from public.chat_concluir(ta, s5, '+5511911112222', null, '{"nome": "Cris"}', '{}', array['n7'],
            'fim_q', 'quente', 'AT-Q', null);
  select * into v_c from public.site_captures where tenant_id = ta and id = v_r.capture_id;
  if v_c.tracked_link_id is not null or v_c.source is distinct from 'chat' or v_c.phone_key is distinct from '1111112222' then
    raise exception 'FALHOU: cadastro do funil gravado errado: %', row_to_json(v_c);
  end if;

  insert into public.orders (tenant_id, phone, value, created_at) values (ta, '(11) 1111-2222', 150.00, now());

  v_rel := public.attribution_report(ta, v_hoje, v_hoje);
  select l into v_linha from jsonb_array_elements(v_rel -> 'linhas') as l
   where l ->> 'nivel' = 'anuncio' and l ->> 'campanha' = 'check-funil-camp'
     and l ->> 'conjunto' = 'check-funil-conj' and l ->> 'anuncio' = 'check-funil-anuncio';
  if v_linha is null or (v_linha ->> 'cadastros')::int is distinct from 1 or (v_linha ->> 'pedidos')::int is distinct from 1
     or (v_linha ->> 'compradores')::int is distinct from 1 or (v_linha ->> 'vendido')::numeric is distinct from 150.00 then
    raise exception 'FALHOU: o cadastro do chat não entrou no funil com o pedido: linha % (relatório %)', v_linha, v_rel;
  end if;
  if ((v_rel -> 'total' ->> 'cadastros')::int
       <> (select count(*) from public.site_captures c where c.tenant_id = ta and c.phone_key is not null)
     or (v_rel -> 'fora' ->> 'pedidos_sem_origem')::int <> 0) is not false then
    raise exception 'FALHOU: total do funil não bate com os cadastros da loja: %', v_rel;
  end if;
end $$;

-- Assinaturas para a baseline (dentro da transação, para aparecer também no dry-run).
select json_object_agg(kind || '|' || nome, sig order by kind || '|' || nome collate "C") as r
  from public.schema_signature()
 where nome like 'chat\_%' or nome in ('site_captures', 'tenant_settings', 'tenant_settings_guard_chat_flag()');
rollback;
