-- Conferência do C3 da Jornada (migração 20261225090000_jornada_publicos.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-publicos-check.sql
--
-- O drift não vê RLS, ACL, CHECK, índice nem corpo de função. Tudo o que escreve fica entre begin e rollback, em duas lojas
-- falsas (ids c3000000-…). Cada bloco levanta 'FALHOU: …'. merge e forget mudaram aqui: rodar também os checks de rastro,
-- vendas, acertos e conversões. Dado inventado: telefones 11 90000-00xx.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('c3000000-0000-4000-8000-00000000000a', 'c3000000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-publicos-c3-ta'),
  ('c3000000-0000-4000-8000-00000000000b', 'c3000000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-publicos-c3-tb');
insert into public.journey_sites (tenant_id, site_key, own_keys) values
  ('c3000000-0000-4000-8000-00000000000a', 'gs_c3aaaaaaaaaaaaaa', '{1100000099}'),
  ('c3000000-0000-4000-8000-00000000000b', 'gs_c3bbbbbbbbbbbbbb', '{}');

create function pg_temp.espera(p boolean, p_msg text) returns void language plpgsql as $$
begin
  if p is not true then raise exception 'FALHOU: %', p_msg; end if;
end $$;
create function pg_temp.igual(p_tem anyelement, p_quer anyelement, p_msg text) returns void language plpgsql as $$
begin
  if p_tem is distinct from p_quer then raise exception 'FALHOU: % (veio %, era %)', p_msg, p_tem, p_quer; end if;
end $$;
-- Uma pessoa com o telefone 11 90000-00<n> e, com 'visita', uma visita com essas colunas.
create function pg_temp.pessoa(p_loja uuid, p_n text, p_visita jsonb default null) returns uuid language plpgsql as $$
declare v_p uuid; v_g uuid;
begin
  insert into public.journey_people (tenant_id) values (p_loja) returning id into v_p;
  insert into public.journey_keys (tenant_id, kind, value, person_id, source) values (p_loja, 'telefone', '11000000' || p_n, v_p, 'cadastro');
  if p_visita is null then return v_p; end if;
  insert into public.journey_visitors (tenant_id, visitor_key, person_id, person_via, consent, consent_version)
  values (p_loja, rpad('g' || p_n, 26, '0'), v_p, 'cadastro', coalesce(p_visita ->> 'consent', 'sem_resposta'), (p_visita ->> 'versao')::int) returning id into v_g;
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, person_id, person_via, person_at, started_at, last_at, surface, origin,
    contact_at, cart_at, did, pages)
  values (p_loja, v_g, rpad('v' || p_n, 26, '0'), v_p, 'cadastro', now(), now() - interval '2 days', now() - interval '2 days', 'site', 'etiqueta',
    (p_visita ->> 'contato')::timestamptz, (p_visita ->> 'sacola')::timestamptz,
    case when p_visita ? 'fez' then array[p_visita ->> 'fez'] else '{}' end, case when p_visita ? 'pagina' then array[p_visita ->> 'pagina'] else '{}' end);
  return v_p;
end $$;
-- Venda paga na Yampi, em loja sem Bling.
create function pg_temp.venda(p_loja uuid, p_pessoa uuid, p_ha interval, p_valor numeric, p_mais jsonb default '{}') returns uuid language sql as $$
  insert into public.journey_sales (tenant_id, person_id, yampi_order_id, status, yampi_status, sold_at, value, forgotten_at, bling_order_id)
  values (p_loja, p_pessoa, gen_random_uuid()::text, coalesce(p_mais ->> 'status', 'paga'), 'paga', now() - p_ha, p_valor,
          (p_mais ->> 'esquecida')::timestamptz, (p_mais ->> 'bling')::bigint) returning id $$;
create function pg_temp.lista(p_loja uuid, p_regra jsonb) returns text language sql as $$
  select string_agg(coalesce(k.value, 'fone:' || a.telefone), ' ' order by coalesce(k.value, 'fone:' || a.telefone))
    from public.audience_people(p_loja, p_regra) a
    left join lateral (select right(x.value, 2) as value from public.journey_keys x where x.person_id = a.person_id and x.kind = 'telefone' order by 1 limit 1) k on true $$;
create function pg_temp.h(p text) returns text language sql as $$ select 'ph:' || encode(sha256(p::bytea), 'hex') $$;
create function pg_temp.grupo(p_loja uuid, p_grupo text, p_lid text, p_fone text, p_ha interval default '0', p_admin boolean default false) returns void language sql as $$
  insert into public.group_participants (tenant_id, whatsapp_group_id, participant_lid, phone, is_admin, last_seen_at)
  values (p_loja, p_grupo, p_lid, p_fone, p_admin, now() - p_ha) $$;
create function pg_temp.estado(p_lista uuid) returns text language sql as $$
  select (select count(*) from public.audience_members m where m.audience_id = p_lista) || ' dentro, '
      || (select count(*) from public.audience_removals r where r.audience_id = p_lista and r.done_at is null) || ' a sair' $$;

-- 1) Forma: nasce desligado, RLS sem policy, ninguém além do service_role, só hash.
do $$
declare
  v_x text; v_y text;
begin
  perform pg_temp.igual((select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
    where a.attrelid = 'public.audience_syncs'::regclass and a.attname = 'enabled'), 'false', 'enabled tem de nascer falso');
  foreach v_y in array array['audiences', 'audience_syncs', 'audience_members', 'audience_removals', 'audience_blocks'] loop
    perform pg_temp.espera((select c.relrowsecurity from pg_class c where c.oid = ('public.' || v_y)::regclass)
      and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = v_y), v_y || ': RLS ligado e sem policy');
    foreach v_x in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      perform pg_temp.espera(not has_table_privilege('anon', 'public.' || v_y, v_x) and not has_table_privilege('authenticated', 'public.' || v_y, v_x)
        and has_table_privilege('service_role', 'public.' || v_y, v_x), v_y || ': privilégio ' || v_x);
    end loop;
    perform pg_temp.espera(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = v_y
      and column_name ~ 'phone|mail|telefone'), v_y || ': coluna de dado pessoal');
  end loop;
  foreach v_x in array array['audience_people(uuid,jsonb)', 'audience_page(uuid,uuid,text,text,integer)', 'audience_apply(uuid,uuid,text,text,jsonb,text[])',
    'audience_move(uuid,uuid,text,text,uuid)', 'audience_drop(uuid,uuid,text,text[])', 'audience_sent(uuid,uuid,text,text[],text)',
    'audience_removals_sent(uuid,uuid[],text)', 'audience_requests(uuid,text)', 'audience_settle(uuid,text,text,boolean,boolean,integer[],text)',
    'audience_reset(uuid,uuid,text,text)', 'audience_clean(uuid,integer)', 'audience_stores()', 'journey_merge(uuid,uuid,uuid)', 'journey_forget(uuid,uuid)'] loop
    perform pg_temp.espera((select p.prosecdef and 'search_path=""' = any (p.proconfig) from pg_proc p where p.oid = to_regprocedure('public.' || v_x))
      and not has_function_privilege('anon', 'public.' || v_x, 'EXECUTE') and not has_function_privilege('authenticated', 'public.' || v_x, 'EXECUTE')
      and has_function_privilege('service_role', 'public.' || v_x, 'EXECUTE'), v_x || ': definer, search_path ou EXECUTE');
  end loop;
  perform pg_temp.espera(not has_function_privilege('authenticated', 'public.audience_member_key(uuid,text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.audience_member_key(uuid,text)', 'EXECUTE'), 'audience_member_key: EXECUTE');
  foreach v_x in array array['audience_syncs_tenant_idx', 'audience_members_person_idx', 'audience_members_pedido_idx', 'audience_removals_abertas_idx',
    'audience_removals_feitas_idx', 'audience_removals_audience_idx'] loop
    perform pg_temp.espera(to_regclass('public.' || v_x) is not null, 'índice ' || v_x);
  end loop;
end $$;

-- 2) A regra de cada base, com a mesma gente na outra loja.
do $$
declare
  ta constant uuid := 'c3000000-0000-4000-8000-00000000000a'; tb constant uuid := 'c3000000-0000-4000-8000-00000000000b';
  p uuid[]; v_x text; v_sessao uuid := gen_random_uuid(); v_visita uuid;
begin
  -- 01 comprou há 10 dias, 300. 02 há 100 dias, 900. 03 cancelada. 04 deixou contato e não comprou. 05 deixou contato e comprou depois.
  -- 06 sacola sem compra. 07 sacola e comprou no mesmo dia. 08 frete. 09 nada.
  p := array[
    pg_temp.pessoa(ta, '01'), pg_temp.pessoa(ta, '02'), pg_temp.pessoa(ta, '03'),
    pg_temp.pessoa(ta, '04', jsonb_build_object('contato', now() - interval '5 days', 'pagina', 'loja-exemplo.com.br/vip')),
    pg_temp.pessoa(ta, '05', jsonb_build_object('contato', now() - interval '5 days')),
    pg_temp.pessoa(ta, '06', jsonb_build_object('sacola', now() - interval '3 days')),
    pg_temp.pessoa(ta, '07', jsonb_build_object('sacola', now() - interval '3 days')),
    pg_temp.pessoa(ta, '08', '{"fez": "frete"}'), pg_temp.pessoa(ta, '09', '{}')];
  perform pg_temp.venda(ta, p[1], '10 days', 300), pg_temp.venda(ta, p[2], '100 days', 900), pg_temp.venda(ta, p[3], '10 days', 900, '{"status": "cancelada"}'),
          pg_temp.venda(ta, p[5], '4 days', 50), pg_temp.venda(ta, p[7], '3 days', 50);
  perform pg_temp.venda(tb, pg_temp.pessoa(tb, '01'), '10 days', 9000);
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "pagou", "dias": 180}'), '01 02 05 07', 'pagou em 180 dias');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "pagou", "dias": 30}'), '01 05 07', 'pagou em 30 dias');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "acima_de", "dias": 365, "valor": 300}'), '01 02', 'acima de 300');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "sumiu", "dias": 90}'), '02', 'comprou e sumiu');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "contato_sem_compra", "dias": 30}'), '04', 'contato sem compra');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "contato_sem_compra", "dias": 3}'), null, 'contato fora da janela');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "sacola", "dias": 14}'), '06', 'sacola');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "frete", "dias": 14}'), '08', 'frete');
  perform pg_temp.igual(pg_temp.lista(tb, '{"base": "pagou", "dias": 180}'), '01', 'a loja B só vê a dela');
  -- Cadastro sem visita também é contato, e o marcado como esquecido não.
  insert into public.site_captures (tenant_id, whatsapp, event_id) values (ta, '+5511900000009', 'c3-9');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "contato_sem_compra", "dias": 30}'), '04 09', 'cadastro sem visita');
  update public.site_captures set forgotten_at = now() where tenant_id = ta;
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "contato_sem_compra", "dias": 30}'), '04', 'cadastro esquecido');
  delete from public.site_captures where tenant_id = ta;
  -- Funil: a página diz qual; a loja B com a mesma página não conta.
  insert into public.journey_pages (tenant_id, host, path, funnel) values (ta, 'loja-exemplo.com.br', '/vip', 'vip'), (tb, 'loja-exemplo.com.br', '/', 'x1');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "contato_sem_compra", "dias": 30, "funil": "vip"}'), '04', 'no funil');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "contato_sem_compra", "dias": 30, "funil": "x1"}'), null, 'noutro funil');
  -- Com Bling conectado, a Yampi sozinha ainda não é venda: quem confirma é ele. O pedido na Girumo é.
  insert into public.bling_connections (tenant_id, status) values (ta, 'ativa');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "pagou", "dias": 180}'), null, 'Yampi sem par em loja com Bling');
  insert into public.orders (tenant_id, phone, value, created_at) values (ta, '5511900000001', 700, now() - interval '9 days');
  update public.journey_sales s set order_id = (select o.id from public.orders o where o.tenant_id = ta) where s.person_id = p[1];
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "acima_de", "dias": 180, "valor": 600}'), '01', 'o valor é o do pedido');
  delete from public.bling_connections where tenant_id = ta;
  -- Fora do perfil e produto visto: pelo evento da visita.
  select v.id into v_visita from public.journey_visits v where v.person_id = p[9];
  insert into public.chat_flows (id, tenant_id, public_id, name, draft) values (v_sessao, ta, 'gw_c3c3c3c3c3c3c3c3', 'Chat', '{}');
  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version, status) values (v_sessao, ta, v_sessao, 1, 'desqualificado');
  insert into public.journey_events (tenant_id, visit_id, event_key, kind, at, host, path, product) values
    (ta, v_visita, left(encode(sha256(('chat:' || v_sessao)::bytea), 'hex'), 16), 'chat', now(), 'loja-exemplo.com.br', '/', null),
    (ta, v_visita, 'c3-produto', 'produto', now(), 'loja-exemplo.com.br', '/', 'blusa'), (ta, v_visita, 'c3-sacola', 'sacola', now(), 'loja-exemplo.com.br', '/', 'saia');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "fora_do_perfil", "dias": 90}'), '09', 'fora do perfil');
  update public.chat_sessions set status = 'aberta' where id = v_sessao;
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "fora_do_perfil", "dias": 90}'), null, 'chat sem resultado');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "viu_produto", "dias": 7}'), '09', 'viu produto');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "viu_produto", "dias": 7, "produto": "saia"}'), null, 'viu outro produto');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "sacola", "dias": 7, "produto": "saia"}'), '09', 'sacola com o produto');
  -- Regra torta não vira lista grande.
  foreach v_x in array array['{}', '{"base": "tudo", "dias": 3}', '{"base": "pagou"}', '{"base": "pagou", "dias": 0}', '{"base": "pagou", "dias": 366}',
    '{"base": "acima_de", "dias": 3}', '{"base": "pagou", "dias": 3, "valor": 1}', '{"base": "acima_de", "dias": 3, "valor": "1"}',
    '{"base": "pagou", "dias": 3, "produto": "x"}', '{"base": "no_grupo", "dias": 3, "funil": "vip"}'] loop
    begin
      perform public.audience_people(ta, v_x::jsonb);
      raise exception 'FALHOU: regra torta aceita: %', v_x;
    exception when raise_exception then
      if sqlerrm <> 'regra_invalida' then raise; end if;
    end;
  end loop;
end $$;

-- 3) No grupo: quem está hoje, sem a loja, sem administradora, sem telefone repartido, sem número de fora.
do $$
declare
  ta constant uuid := 'c3000000-0000-4000-8000-00000000000a'; tb constant uuid := 'c3000000-0000-4000-8000-00000000000b';
begin
  insert into public.groups (tenant_id, whatsapp_group_id, name, is_admin)
  select l, x.g, x.g, x.g <> 'g4' from unnest(array[ta, tb]) l, unnest(array['g1', 'g2', 'g3', 'g4']) x(g);
  -- Grupo que a loja não administra (g4), e o que já nem está na lista dela (g5).
  perform pg_temp.grupo(ta, 'g4', 'l51', '551100000051@s.whatsapp.net'), pg_temp.grupo(ta, 'g5', 'l52', '551100000052@s.whatsapp.net');
  perform pg_temp.grupo(ta, 'g1', 'l01', '551100000001@s.whatsapp.net'),       -- pessoa, sem o nono dígito
          pg_temp.grupo(ta, 'g2', 'l01', '5511900000001@s.whatsapp.net'),      -- a mesma, com ele, noutro grupo
          pg_temp.grupo(ta, 'g1', 'l31', '551100000031@s.whatsapp.net'),
          pg_temp.grupo(ta, 'g2', 'l31', '5511900000031'),
          pg_temp.grupo(ta, 'g1', 'l32', '551100000032@s.whatsapp.net', '2 days'),                 -- saiu do g1
          pg_temp.grupo(ta, 'g3', 'l33', '551100000033@s.whatsapp.net', '9 days'),                 -- grupo parado: ainda está
          pg_temp.grupo(ta, 'g3', 'l34', '551100000034@s.whatsapp.net', '9 days 59 minutes'),
          pg_temp.grupo(ta, 'g3', 'l35', '551100000035@s.whatsapp.net', '9 days 61 minutes'),
          pg_temp.grupo(ta, 'g1', 'l36', '551100000036@s.whatsapp.net', '0', true), pg_temp.grupo(ta, 'g2', 'l36', '5511900000036', '0', false),
          pg_temp.grupo(ta, 'g1', 'l99', '551100000099@s.whatsapp.net'),       -- número da loja
          pg_temp.grupo(ta, 'g1', 'l37', '551100000037@s.whatsapp.net'),       -- repartido
          pg_temp.grupo(ta, 'g1', 'l38', '14155550100@s.whatsapp.net'), pg_temp.grupo(ta, 'g1', 'l39', null),
          pg_temp.grupo(tb, 'g1', 'l41', '551100000041@s.whatsapp.net');
  perform pg_temp.pessoa(ta, '37');
  update public.journey_keys set shared = true where tenant_id = ta and value = '1100000037';
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "no_grupo", "dias": 1}'), '01 fone:1100000031 fone:1100000033 fone:1100000034', 'no grupo hoje');
  insert into public.instances (tenant_id, name, phone) values (ta, 'c3', '5511900000033');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "no_grupo", "dias": 1}'), '01 fone:1100000031 fone:1100000034', 'número conectado da loja');
  -- Quem pediu para ser esquecida antes de as listas existirem.
  insert into public.site_captures (tenant_id, whatsapp, event_id, forgotten_at) values (ta, '+5511900000034', 'c3-34', now());
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "no_grupo", "dias": 1}'), '01 fone:1100000031', 'esquecida que continua no grupo');
  perform pg_temp.igual(pg_temp.lista(tb, '{"base": "no_grupo", "dias": 1}'), 'fone:1100000041', 'grupo da loja B');
  perform pg_temp.igual((select count(*)::int from public.journey_people where tenant_id = tb), 1, 'o grupo não cria pessoa');
end $$;

-- 4) O que sai e o que entra.
do $$
declare
  ta constant uuid := 'c3000000-0000-4000-8000-00000000000a'; tb constant uuid := 'c3000000-0000-4000-8000-00000000000b';
  la uuid; lb uuid; v_1 uuid; v_31 uuid; v_f31 text; v_f42 text; v_x jsonb; v_t text; v_id uuid;
begin
  insert into public.audiences (tenant_id, name, rule, use) values (ta, 'No grupo', '{"base": "no_grupo", "dias": 1}', 'fora') returning id into la;
  insert into public.audiences (tenant_id, name, rule, use) values (ta, 'Pagou', '{"base": "pagou", "dias": 180}', 'fora') returning id into lb;
  insert into public.audience_syncs (tenant_id, audience_id, platform, enabled, external_id) values (ta, la, 'google', true, 'L1'), (ta, lb, 'google', true, 'L2');
  select person_id into v_1 from public.journey_keys where tenant_id = ta and value = '1100000001';
  v_f31 := public.audience_member_key(ta, '1100000031');
  perform pg_temp.espera(v_f31 <> public.audience_member_key(tb, '1100000031'), 'o mesmo telefone se reconhece entre lojas');
  begin
    perform public.audience_page(tb, la, 'google', null, 10);
    raise exception 'FALHOU: a loja B leu a lista da A';
  exception when raise_exception then
    if sqlerrm <> 'lista_nao_encontrada' then raise; end if;
  end;

  v_x := public.audience_page(ta, la, 'google', null, 10);
  perform pg_temp.igual(jsonb_array_length(v_x), 2, 'página');
  -- Paginar dá o mesmo, na mesma ordem.
  perform pg_temp.igual(public.audience_page(ta, la, 'google', null, 1) || public.audience_page(ta, la, 'google', v_x -> 0 ->> 'm', 1), v_x, 'paginar');
  perform pg_temp.igual((select e.x -> 't' from jsonb_array_elements(v_x) e(x) where e.x ->> 'm' = v_f31), '["1100000031"]'::jsonb, 'telefone de quem não é pessoa');

  -- Só hash, e nada que não seja da lista de agora.
  begin
    perform public.audience_apply(ta, la, 'google', 'L1', jsonb_build_array(jsonb_build_object('m', v_f31, 'h', array['+5511900000031'])), '{}');
    raise exception 'FALHOU: telefone cru aceito';
  exception when check_violation then null; end;
  begin
    perform public.audience_apply(ta, la, 'google', 'OUTRA', '[]', '{}');
    raise exception 'FALHOU: lista trocada aceita';
  exception when raise_exception then
    if sqlerrm <> 'lista_trocada' then raise; end if;
  end;

  perform pg_temp.igual(cardinality(public.audience_apply(ta, la, 'google', 'L1', jsonb_build_array(
    jsonb_build_object('m', v_1, 'h', array[pg_temp.h('1')]), jsonb_build_object('m', v_f31, 'h', array[pg_temp.h('31')]),
    -- Pessoa que não existe, ou que é de outra loja.
    jsonb_build_object('m', gen_random_uuid(), 'h', array[pg_temp.h('x')]),
    jsonb_build_object('m', (select person_id from public.journey_keys where tenant_id = tb and value = '1100000001'), 'h', array[pg_temp.h('x')])), '{}')), 2, 'só entra quem existe na loja');
  perform public.audience_apply(ta, lb, 'google', 'L2', jsonb_build_array(jsonb_build_object('m', v_1, 'h', array[pg_temp.h('1')])), '{}');
  perform pg_temp.espera((select bool_and(sent_at is null) from public.audience_members where audience_id = la), 'entrou como mandado antes de ir');
  perform public.audience_sent(ta, la, 'google', array[v_1::text, v_f31], 'R1');

  -- Virou pessoa: troca a chave, não sai nem entra. E a mesma página diz que já foi mandada.
  v_31 := pg_temp.pessoa(ta, '31');
  v_x := public.audience_page(ta, la, 'google', null, 10);
  perform pg_temp.igual(pg_temp.estado(la), '2 dentro, 0 a sair', 'virou pessoa');
  perform pg_temp.espera((select e.x -> 'h' = to_jsonb(array[pg_temp.h('31')]) and e.x ? 'q' and (e.x ->> 'd')::boolean
    from jsonb_array_elements(v_x) e(x) where e.x ->> 'm' = v_31::text), 'virou pessoa: perdeu o que já foi mandado');
  perform pg_temp.igual((select person_id from public.audience_members where audience_id = la and member = v_31::text), v_31, 'virou pessoa: person_id');

  -- Juntada com quem também está: uma linha só, com o que foi mandado das duas; e nada sai.
  perform public.journey_merge(ta, v_1, v_31);
  perform pg_temp.igual(pg_temp.estado(la), '1 dentro, 0 a sair', 'juntada');
  perform pg_temp.igual((select cardinality(sent_hashes) || request_id from public.audience_members where audience_id = la and member = v_1::text), '2R1', 'juntada: hashes');
  perform pg_temp.igual(pg_temp.estado(lb), '1 dentro, 0 a sair', 'a outra lista');
  -- E com quem não está: a linha muda de dona.
  v_id := pg_temp.pessoa(ta, '43');
  perform public.journey_merge(ta, v_id, v_1);
  perform pg_temp.igual((select member from public.audience_members where audience_id = lb), v_id::text, 'juntada em quem não estava');
  v_1 := v_id;

  -- Esquecida: sai das duas listas, a linha some, e não volta pelo grupo.
  perform public.journey_forget(ta, v_1);
  perform pg_temp.igual(pg_temp.estado(la) || ' / ' || pg_temp.estado(lb), '0 dentro, 1 a sair / 0 dentro, 1 a sair', 'esquecida');
  perform pg_temp.igual((select wait_request from public.audience_removals where audience_id = la), 'R1', 'a saída espera a entrada');
  perform pg_temp.igual(pg_temp.lista(ta, '{"base": "no_grupo", "dias": 1}'), null, 'esquecida voltou pelo grupo');
  perform pg_temp.igual(public.audience_apply(ta, la, 'google', 'L1', jsonb_build_array(jsonb_build_object('m', v_f31, 'h', array[pg_temp.h('9')])), '{}'), '{}'::text[], 'esquecida no meio');
  -- Só telefone, mandada, e esquecida já como pessoa, sem uma página no meio.
  v_f42 := public.audience_member_key(ta, '1100000042');
  perform public.audience_apply(ta, la, 'google', 'L1', jsonb_build_array(jsonb_build_object('m', v_f42, 'h', array[pg_temp.h('42')])), '{}');
  perform public.journey_forget(ta, pg_temp.pessoa(ta, '42'));
  perform pg_temp.igual(pg_temp.estado(la), '0 dentro, 2 a sair', 'esquecida com a linha do telefone');

  -- O resultado: a entrada solta quem esperava; a saída só acaba confirmada.
  perform pg_temp.igual((select string_agg(request_id || entrada, ' ' order by request_id desc) from public.audience_requests(ta, 'google') where audience_id = la), 'R1true indotrue', 'pedido por conferir');
  perform public.audience_settle(tb, 'google', 'R1', true, true, null, null);
  perform pg_temp.igual((select count(*)::int from public.audience_requests(ta, 'google') where request_id = 'R1'), 1, 'a loja B mexeu no pedido da A');
  perform public.audience_settle(ta, 'google', 'R1', true, true, null, null);
  perform pg_temp.igual((select count(*)::int from public.audience_removals where audience_id = la and wait_request = 'indo'), 1, 'soltou a de outro pedido');
  perform public.audience_settle(ta, 'google', 'indo', true, true, null, null);
  perform pg_temp.igual((select count(*)::int from public.audience_removals where tenant_id = ta and wait_request is not null), 0, 'soltou a espera');
  perform public.audience_removals_sent(ta, array(select id from public.audience_removals where audience_id = la order by asked_at, id), 'R2');
  perform public.audience_settle(ta, 'google', 'R2', false, true, '{1}', 'google X');
  perform pg_temp.igual((select string_agg(coalesce(last_error, 'ok') || (done_at is not null) || attempts, ' ' order by done_at nulls last)
    from public.audience_removals where audience_id = la), 'oktrue1 google Xfalse1', 'uma recusada no pedido');
  -- Quem ainda tem saída aberta não entra; confirmada, entra.
  v_id := pg_temp.pessoa(ta, '44');
  select hashes[1] into v_t from public.audience_removals where audience_id = la and done_at is null;
  perform pg_temp.igual(public.audience_apply(ta, la, 'google', 'L1', jsonb_build_array(jsonb_build_object('m', v_id, 'h', array[v_t])), '{}'), '{}'::text[], 'entrou com a saída aberta');
  update public.audience_removals set done_at = now() where audience_id = la;
  perform pg_temp.igual(public.audience_apply(ta, la, 'google', 'L1', jsonb_build_array(jsonb_build_object('m', v_id, 'h', array[v_t])), '{}'), array[v_id::text], 'não voltou depois da saída');
  -- Uma recusada dentro de um pedido que valeu vai de novo; a outra, não.
  perform public.audience_sent(ta, la, 'google', array['quem-saiu', v_id::text], 'R5');
  perform public.audience_settle(ta, 'google', 'R5', true, true, '{0}', 'google X');
  perform pg_temp.espera((select sent_at is not null from public.audience_members where audience_id = la), 'recusou a posição errada');
  perform public.audience_sent(ta, la, 'google', array['quem-saiu', v_id::text], 'R6');
  perform public.audience_settle(ta, 'google', 'R6', true, true, '{1}', 'google X');
  perform pg_temp.espera((select sent_at is null and request_index is null from public.audience_members where audience_id = la), 'a recusada não volta');
  -- A entrada recusada vai de novo.
  update public.audience_syncs set synced_at = now() where audience_id = la;
  perform public.audience_sent(ta, la, 'google', array[v_id::text], 'R3');
  perform public.audience_settle(ta, 'google', 'R3', true, false, null, 'google Y');
  perform pg_temp.espera((select m.sent_at is null and m.request_id is null and y.synced_at is null from public.audience_members m
    join public.audience_syncs y using (audience_id, platform) where m.audience_id = la), 'a entrada recusada não volta');
  -- Quem saiu enquanto o pedido ia espera por ele.
  perform public.audience_apply(ta, la, 'google', 'L1', jsonb_build_array(jsonb_build_object('m', v_id, 'h', array[v_t])), '{}');
  perform public.audience_apply(ta, la, 'google', 'L1', '[]', array[v_id::text]);
  perform pg_temp.igual((select wait_request from public.audience_removals where audience_id = la and done_at is null), 'indo', 'saiu com o pedido por mandar');
  perform public.audience_sent(ta, la, 'google', array[v_id::text], 'R4');
  perform pg_temp.igual((select wait_request from public.audience_removals where audience_id = la and done_at is null), 'R4', 'saiu com o pedido no ar');

  -- O hash que outra ainda usa fica; os demais saem de dez em dez.
  insert into public.audience_members (tenant_id, audience_id, platform, member, sent_hashes)
  values (ta, lb, 'google', repeat('a', 64), array(select pg_temp.h(i::text) from generate_series(1, 23) i)), (ta, lb, 'google', repeat('b', 64), array[pg_temp.h('1')]);
  delete from public.audience_removals where audience_id = lb;
  perform public.audience_drop(ta, lb, 'google', array[repeat('a', 64)]);
  perform pg_temp.igual((select string_agg(cardinality(hashes)::text, ' ' order by cardinality(hashes)) from public.audience_removals where audience_id = lb), '2 10 10', 'dez por linha');

  -- Limpeza: só a confirmada há mais de 7 dias.
  update public.audience_removals set done_at = now() - interval '8 days' where audience_id = lb and cardinality(hashes) = 2;
  update public.audience_removals set done_at = now() - interval '6 days' where audience_id = lb and cardinality(hashes) = 10;
  update public.audience_removals set done_at = null, asked_at = now() - interval '90 days' where audience_id = la;
  perform pg_temp.igual(public.audience_clean(ta, 100), 1, 'limpeza');
  perform pg_temp.espera(ta = any (public.audience_stores()) and tb <> all (public.audience_stores()), 'lojas com saída');

  -- Conta trocada: a lista antiga não recebe mais nada, e a outra lista não muda.
  perform public.audience_reset(ta, la, 'google', 'conta_trocada');
  perform pg_temp.igual(pg_temp.estado(la) || ' / ' || pg_temp.estado(lb), '0 dentro, 0 a sair / 1 dentro, 0 a sair', 'conta trocada');
  perform pg_temp.espera((select external_id is null and enabled from public.audience_syncs where audience_id = la), 'conta trocada: a ligação');
  -- Lista que já saiu não se apaga; a loja, sim.
  begin
    delete from public.audiences where id = lb;
    raise exception 'FALHOU: apagou uma lista com gente lá fora';
  exception when foreign_key_violation then null; end;
  delete from public.organizations where id = ta;
end $$;

-- 5) Os fatos de podeSair, pessoa a pessoa.
do $$
declare
  tb constant uuid := 'c3000000-0000-4000-8000-00000000000b';
  l uuid; p uuid; q uuid; v_x jsonb;
begin
  insert into public.audiences (tenant_id, name, rule, use) values (tb, 'Pagou', '{"base": "pagou", "dias": 180}', 'fora') returning id into l;
  p := pg_temp.pessoa(tb, '51', '{"consent": "pode", "versao": 3}');
  q := pg_temp.pessoa(tb, '52', '{"consent": "so_medir", "versao": 3}');
  perform pg_temp.venda(tb, p, '1 day', 10), pg_temp.venda(tb, q, '1 day', 10);
  insert into public.journey_keys (tenant_id, kind, value, person_id, source, shared) values
    (tb, 'email', repeat('e', 64), p, 'cadastro', false), (tb, 'telefone', '1100000059', p, 'cadastro', true);
  select e.x into v_x from jsonb_array_elements(public.audience_page(tb, l, null, null, 10)) e(x) where e.x ->> 'm' = p::text;
  perform pg_temp.igual(v_x - 'm', jsonb_build_object('d', true, 't', '["1100000051"]'::jsonb, 'e', jsonb_build_array(repeat('e', 64)), 'v', true, 's', null, 'c', '[3]'::jsonb) - 's'
    || case when v_x ? 's' then '{"s": "sobrou"}'::jsonb else '{}' end, 'quem disse pode');
  -- Quem disse "só medir", e quem já esteve no navegador dela.
  perform pg_temp.espera((select (e.x ->> 's')::boolean from jsonb_array_elements(public.audience_page(tb, l, null, null, 10)) e(x) where e.x ->> 'm' = q::text), 'só medir');
  update public.journey_visits set person_id = p where tenant_id = tb and person_id = q;
  perform pg_temp.espera((select (e.x ->> 's')::boolean from jsonb_array_elements(public.audience_page(tb, l, null, null, 10)) e(x) where e.x ->> 'm' = p::text), 'só medir num navegador que hoje é de outra');
  -- O descadastro vale por qualquer telefone dela, repartido ou não, em qualquer formato.
  insert into public.optouts (tenant_id, phone) values (tb, '1100000059');
  perform pg_temp.espera((select (e.x ->> 'x')::boolean from jsonb_array_elements(public.audience_page(tb, l, null, null, 10)) e(x) where e.x ->> 'm' = p::text), 'descadastro');
  update public.audiences set rule = '{"base": "no_grupo", "dias": 1}' where id = l;
  insert into public.optouts (tenant_id, phone) values (tb, '5511900000041');
  perform pg_temp.espera((select (e.x ->> 'x')::boolean and not e.x ? 'v' from jsonb_array_elements(public.audience_page(tb, l, null, null, 10)) e(x)), 'descadastro de quem é só telefone');
end $$;

rollback;
select 'ok' as jornada_publicos;
