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
    if not (select c.relrowsecurity from pg_class c where c.oid = to_regclass(v_tabela)) then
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
    if not (has_table_privilege('service_role', v_tabela, 'SELECT')
               and has_table_privilege('service_role', v_tabela, 'INSERT')
               and has_table_privilege('service_role', v_tabela, 'UPDATE')
               and has_table_privilege('service_role', v_tabela, 'DELETE')) then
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
  if v_f.status <> 'draft' or v_f.published_version is not null or v_f.appearance <> '{}'::jsonb
     or v_f.settings <> '{}'::jsonb or v_f.allowed_domains <> '{}'::text[] or v_f.campaign_id is not null
     or v_f.rev <> 1 or v_f.created_at is distinct from now() or v_f.updated_at is distinct from now() then
    raise exception 'FALHOU: chat novo com padrão errado: %', row_to_json(v_f);
  end if;

  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version) values (s0, ta, f1, 1);
  select * into v_s from public.chat_sessions where tenant_id = ta and id = s0;
  if v_s.status <> 'aberta' or v_s.answers <> '{}'::jsonb or v_s.filled <> '{}'::text[]
     or v_s.event_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or v_s.fields is not null or v_s.capture_id is not null or v_s.ended_at is not null then
    raise exception 'FALHOU: sessão nova com padrão errado: %', row_to_json(v_s);
  end if;

  insert into public.site_captures (tenant_id, whatsapp, event_id) values (ta, '+5511900000001', 'check-chat-site-1');
  select * into v_c from public.site_captures where tenant_id = ta and event_id = 'check-chat-site-1';
  if v_c.source <> 'site' or v_c.chat_session_id is not null or v_c.email_hash is not null then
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
  if v_s.status <> 'aberta' or v_s.fields is not null then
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

-- Assinaturas para a baseline (dentro da transação, para aparecer também no dry-run).
select json_object_agg(kind || '|' || nome, sig order by kind || '|' || nome collate "C") as r
  from public.schema_signature()
 where nome like 'chat\_%' or nome in ('site_captures', 'tenant_settings', 'tenant_settings_guard_chat_flag()');
rollback;
