-- Conferência do V2d da Jornada (migração 20261225040000_jornada_vendas_acertos.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-acertos-check.sql
--
-- O drift não vê CHECK, índice, ACL nem corpo de função. Tudo o que escreve fica entre begin e rollback, em duas lojas
-- falsas (ids 50a70000-…). Cada bloco levanta 'FALHOU: …'. As regras antigas das três funções continuam cobertas por
-- jornada-rastro-check.sql e jornada-vendas-check.sql: rodar os três. Dado inventado: telefones 11 90000-00xx.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('50a70000-0000-4000-8000-00000000000a', '50a70000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-acertos-50a7-ta'),
  ('50a70000-0000-4000-8000-00000000000b', '50a70000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-acertos-50a7-tb');
insert into public.bling_connections (tenant_id, status) values ('50a70000-0000-4000-8000-00000000000a', 'ativa');

create function pg_temp.espera(p boolean, p_msg text) returns void language plpgsql as $$
begin
  if p is not true then raise exception 'FALHOU: %', p_msg; end if;
end $$;
create function pg_temp.venda(p_ids jsonb, p_mais jsonb default '{}') returns uuid language sql as $$
  select public.journey_sale_upsert('50a70000-0000-4000-8000-00000000000a', jsonb_build_object(
    'status', 'paga', 'sold_at', '2026-12-10T15:00:00Z', 'value', 100, 'phone_key', '1100000001')
    || case when p_ids ? 'yampi_order_id' then '{"yampi_at": "2026-12-10T15:00:00Z"}'::jsonb else '{}' end
    || p_ids || p_mais) $$;
create function pg_temp.itens(p_nome text) returns jsonb language sql as $$
  select jsonb_build_object('items', jsonb_build_array(jsonb_build_object('nome', p_nome))) $$;
-- "nome dos itens / fonte" da venda.
create function pg_temp.de_quem(p_id uuid) returns text language sql as $$
  select concat(s.items -> 0 ->> 'nome', '/', s.items_source) from public.journey_sales s where s.id = p_id $$;

-- 1) Colunas nulas e sem padrão, CHECK, índice, e as três funções só para o service_role.
do $$
declare
  v_x text;
begin
  foreach v_x in array array['site_captures.forgotten_at', 'lp_captures.forgotten_at', 'chat_sessions.forgotten_at', 'journey_sales.items_source'] loop
    perform pg_temp.espera((
      select not a.attnotnull and not a.atthasdef from pg_attribute a
       where a.attrelid = ('public.' || split_part(v_x, '.', 1))::regclass and a.attname = split_part(v_x, '.', 2)), v_x || ' tem de aceitar nulo, sem padrão');
    perform pg_temp.espera(not has_column_privilege('anon', 'public.' || split_part(v_x, '.', 1), split_part(v_x, '.', 2), 'SELECT')
      and not has_column_privilege('authenticated', 'public.' || split_part(v_x, '.', 1), split_part(v_x, '.', 2), 'UPDATE'), v_x || ': privilégio a mais');
  end loop;
  perform pg_temp.espera(exists (select 1 from pg_constraint where conrelid = 'public.journey_sales'::regclass
    and conname = 'journey_sales_fonte_dos_itens_valida' and convalidated), 'CHECK de items_source');
  perform pg_temp.espera(to_regclass('public.google_click_keywords_day_idx') is not null, 'índice do dia do clique');
  foreach v_x in array array['public.journey_sale_upsert(uuid,jsonb)', 'public.journey_forget(uuid,uuid)', 'public.journey_clean(integer,integer,integer)'] loop
    perform pg_temp.espera((select p.prosecdef and 'search_path=""' = any (p.proconfig) from pg_proc p where p.oid = to_regprocedure(v_x))
      and not has_function_privilege('anon', v_x, 'EXECUTE') and not has_function_privilege('authenticated', v_x, 'EXECUTE')
      and has_function_privilege('service_role', v_x, 'EXECUTE'), v_x || ': definer, search_path ou EXECUTE');
  end loop;
end $$;

-- 2) De quem são os itens. Nenhum caso aqui tem store_number na venda que perde o par.
do $$
declare
  ta constant uuid := '50a70000-0000-4000-8000-00000000000a';
  a uuid; b uuid; c uuid;
begin
  -- Cartão recusado e refeito na Yampi: a venda do Bling troca de par, e os itens lidos no detalhe ficam.
  a := pg_temp.venda('{"bling_order_id": 1}');
  perform pg_temp.venda('{"yampi_order_id": "y1"}', '{"status": "aberta"}' || pg_temp.itens('Yampi 1'));
  perform pg_temp.espera(pg_temp.de_quem(a) = 'Yampi 1/yampi', 'a Yampi completa os itens que faltam');
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 1}'::jsonb || pg_temp.itens('Bling'));
  perform pg_temp.espera(pg_temp.de_quem(a) = 'Bling/bling', 'o detalhe do Bling vale mais que o aviso');
  perform pg_temp.venda('{"yampi_order_id": "y1"}', '{"status": "cancelada", "yampi_at": "2026-12-10T15:01:00Z"}');
  perform pg_temp.venda('{"yampi_order_id": "y2"}', '{"yampi_at": "2026-12-10T15:06:00Z"}' || pg_temp.itens('Yampi 2'));
  perform pg_temp.espera((select yampi_order_id = 'y2' and store_number is null from public.journey_sales where id = a), 'a troca de par não aconteceu');
  perform pg_temp.espera(pg_temp.de_quem(a) = 'Bling/bling', 'a troca de par levou os itens do Bling: ' || pg_temp.de_quem(a));
  select s.id into b from public.journey_sales s where s.tenant_id = ta and s.yampi_order_id = 'y1';
  perform pg_temp.espera(pg_temp.de_quem(b) = '/', 'a Yampi que saiu levou os itens do Bling: ' || pg_temp.de_quem(b));

  -- Outro pedido do Bling tira a Yampi dela pelo número: nem perde os itens, nem fica com os de ninguém.
  delete from public.journey_sales where tenant_id = ta;
  a := pg_temp.venda('{"bling_order_id": 1}', pg_temp.itens('Bling 1'));
  perform pg_temp.venda('{"yampi_order_id": "y1", "yampi_number": "501"}', pg_temp.itens('Yampi 1'));
  b := pg_temp.venda('{"bling_order_id": 2, "store_number": "501"}');
  perform pg_temp.espera((select yampi_order_id from public.journey_sales where id = b) = 'y1', 'o número não moveu a Yampi');
  perform pg_temp.espera(pg_temp.de_quem(a) = 'Bling 1/bling' and pg_temp.de_quem(b) = '/', 'número: ' || pg_temp.de_quem(a) || ' ' || pg_temp.de_quem(b));

  -- Itens da Yampi continuam indo com ela, e a venda lançada à mão guarda os seus.
  delete from public.journey_sales where tenant_id = ta;
  a := pg_temp.venda('{"bling_order_id": 1}');
  perform pg_temp.venda('{"yampi_order_id": "y1", "yampi_number": "501"}', pg_temp.itens('Yampi 1'));
  b := pg_temp.venda('{"bling_order_id": 2, "store_number": "501"}');
  perform pg_temp.espera(pg_temp.de_quem(a) = '/' and pg_temp.de_quem(b) = 'Yampi 1/yampi', 'os itens da Yampi não foram com ela');

  -- As duas com itens próprios se cruzam: cada Yampi leva os seus.
  delete from public.journey_sales where tenant_id = ta;
  a := pg_temp.venda('{"bling_order_id": 1}');
  perform pg_temp.venda('{"yampi_order_id": "y2", "yampi_number": "502"}', pg_temp.itens('Yampi 2'));
  c := pg_temp.venda('{"yampi_order_id": "y1", "yampi_number": "501"}', '{"value": 90}' || pg_temp.itens('Yampi 1'));
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 1, "store_number": "501"}');
  perform pg_temp.espera(pg_temp.de_quem(a) = 'Yampi 1/yampi' and pg_temp.de_quem(c) = 'Yampi 2/yampi', 'cruzadas: ' || pg_temp.de_quem(a) || ' ' || pg_temp.de_quem(c));

  -- Junção (a Yampi solta sai): os itens dela entram com a fonte.
  delete from public.journey_sales where tenant_id = ta;
  perform pg_temp.venda('{"yampi_order_id": "y1"}', pg_temp.itens('Yampi 1'));
  a := pg_temp.venda('{"bling_order_id": 1}');
  perform pg_temp.espera(pg_temp.de_quem(a) = 'Yampi 1/yampi', 'a junção perdeu a fonte: ' || pg_temp.de_quem(a));

  -- Linha de antes da coluna: vale a regra antiga (com store_number ficam, sem ele vão com a Yampi).
  delete from public.journey_sales where tenant_id = ta;
  a := pg_temp.venda('{"bling_order_id": 1}');
  perform pg_temp.venda('{"yampi_order_id": "y1", "yampi_number": "501"}', pg_temp.itens('Antigos'));
  update public.journey_sales set items_source = null where id = a;
  b := pg_temp.venda('{"bling_order_id": 2, "store_number": "501"}');
  perform pg_temp.espera(pg_temp.de_quem(a) = '/' and pg_temp.de_quem(b) = 'Antigos/yampi', 'linha antiga: ' || pg_temp.de_quem(a) || ' ' || pg_temp.de_quem(b));
  -- Antiga e ainda sem par: os itens só podem ser dela, e a troca seguinte não os leva.
  delete from public.journey_sales where tenant_id = ta;
  a := pg_temp.venda('{"bling_order_id": 1}', pg_temp.itens('Antigos'));
  update public.journey_sales set items_source = null where id = a;
  perform pg_temp.venda('{"yampi_order_id": "y1"}', '{"status": "aberta"}' || pg_temp.itens('Yampi 1'));
  perform pg_temp.venda('{"yampi_order_id": "y1"}', '{"status": "cancelada", "yampi_at": "2026-12-10T15:01:00Z"}');
  perform pg_temp.venda('{"yampi_order_id": "y2"}', '{"yampi_at": "2026-12-10T15:06:00Z"}' || pg_temp.itens('Yampi 2'));
  perform pg_temp.espera(pg_temp.de_quem(a) = 'Antigos/bling', 'antiga sem par: ' || pg_temp.de_quem(a));
  -- A fonte não se aceita do corpo da chamada.
  c := pg_temp.venda('{"bling_order_id": 3}', '{"value": 7, "items_source": "yampi"}' || pg_temp.itens('Bling 3'));
  perform pg_temp.espera(pg_temp.de_quem(c) = 'Bling 3/bling', 'a fonte veio do corpo');
  delete from public.journey_sales where tenant_id = ta;
end $$;

-- 3) Esquecer marca os cadastros e as conversas dela, e só dela.
create function pg_temp.pagina(p_loja uuid, p_whatsapp text, p_chave text) returns uuid language plpgsql as $$
declare
  v_pagina uuid; v_contato uuid; v_id uuid;
begin
  select id into v_pagina from public.landing_pages where tenant_id = p_loja limit 1;
  if v_pagina is null then
    insert into public.landing_pages (tenant_id, template_id, slug)
    select p_loja, t.id, 'check-acertos-' || right(p_loja::text, 1) from public.landing_page_templates t order by t.id limit 1
    returning id into v_pagina;
  end if;
  insert into public.lp_contacts (tenant_id, whatsapp) values (p_loja, p_whatsapp) returning id into v_contato;
  insert into public.lp_captures (tenant_id, landing_page_id, contact_id, notice_version, notice_text, idem_key)
  values (p_loja, v_pagina, v_contato, 'v1', 'aviso', p_chave) returning id into v_id;
  return v_id;
end $$;
do $$
declare
  ta constant uuid := '50a70000-0000-4000-8000-00000000000a';
  tb constant uuid := '50a70000-0000-4000-8000-00000000000b';
  p uuid; q uuid; g uuid; f_a uuid; f_b uuid; x uuid; lp1 uuid; lp2 uuid; lp3 uuid; lpb uuid;
  v_antes text;
  v_marcados text;
begin
  insert into public.journey_people (tenant_id) values (ta) returning id into p;
  insert into public.journey_people (tenant_id) values (ta) returning id into q;
  -- p tem dois telefones e um "da família", que não é só dela; q é outra pessoa.
  insert into public.journey_keys (tenant_id, kind, value, person_id, source, shared) values
    (ta, 'telefone', '1100000001', p, 'cadastro', false), (ta, 'telefone', '1100000002', p, 'cadastro', false),
    (ta, 'telefone', '1100000003', p, 'cadastro', true), (ta, 'telefone', '1100000004', q, 'cadastro', false);
  insert into public.journey_visitors (tenant_id, visitor_key, person_id) values (ta, rpad('ccccc', 26, '0'), p) returning id into g;
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, person_id, surface, origin, fbp)
  values (ta, g, rpad('v5', 26, '0'), p, 'site', 'etiqueta', 'fb.1.1.visita');
  -- Visitas sem pessoa (a conversa que um reprocessamento já tinha montado) e a de outra pessoa no mesmo navegador.
  insert into public.journey_visitors (tenant_id, visitor_key) values (ta, rpad('ddddd', 26, '0')) returning id into g;
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, person_id, surface, origin, fbp, fbclid) values
    (ta, g, rpad('v6', 26, '0'), null, 'chat', 'retroativo', 'fb.1.1.cadastro', 'x'), (ta, g, rpad('v7', 26, '0'), null, 'chat', 'retroativo', 'fb.1.1.outro', 'x'),
    (ta, g, rpad('v8', 26, '0'), q, 'chat', 'retroativo', 'fb.1.1.visita', 'x');
  insert into public.site_captures (tenant_id, event_id, whatsapp, fbp) values
    (ta, 'c1', '+5511900000001', 'fb.1.1.cadastro'), (ta, 'c2', '+5511900000002', null), (ta, 'c3', '+5511900000003', null),
    (ta, 'c4', '+5511900000004', 'fb.1.1.visita'), (tb, 'c1', '+5511900000001', null);
  insert into public.chat_flows (tenant_id, public_id, name, draft) values (ta, 'gw_50a700000000000a', 'Chat Exemplo', '{}') returning id into f_a;
  insert into public.chat_flows (tenant_id, public_id, name, draft) values (tb, 'gw_50a700000000000b', 'Chat Exemplo', '{}') returning id into f_b;
  insert into public.chat_sessions (tenant_id, flow_id, flow_version, event_id, status, capture_id, fbp)
  select ta, f_a, 1, s.e, s.st, (select c.id from public.site_captures c where c.tenant_id = ta and c.event_id = s.c), s.f
    from (values ('s1', 'qualificado', 'c1', null), ('s2', 'aberta', null, 'fb.1.1.visita'), ('s3', 'aberta', null, 'fb.1.1.cadastro'),
                 ('s4', 'qualificado', 'c4', 'fb.1.1.visita'), ('s5', 'aberta', null, 'fb.1.1.outro'), ('s6', 'aberta', null, null)) as s(e, st, c, f);
  insert into public.chat_sessions (tenant_id, flow_id, flow_version, event_id, fbp) values (tb, f_b, 1, 's2', 'fb.1.1.visita');
  lp1 := pg_temp.pagina(ta, '+5511900000001', 'k1');
  lp2 := pg_temp.pagina(ta, '+551100000002', 'k2');  -- sem o nono dígito, a mesma chave
  lp3 := pg_temp.pagina(ta, '+5511900000004', 'k3');
  lpb := pg_temp.pagina(tb, '+5511900000001', 'k1');

  v_antes := (select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) from public.site_captures c where c.tenant_id in (ta, tb));
  perform pg_temp.espera(not public.journey_forget(tb, p) and v_antes = (
    select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) from public.site_captures c where c.tenant_id in (ta, tb)), 'a loja B marcou cadastro da A');
  perform pg_temp.espera(public.journey_forget(ta, p), 'forget');

  select string_agg(m.x, ',' order by m.x) into v_marcados from (
    select right(c.tenant_id::text, 1) || c.event_id as x from public.site_captures c where c.tenant_id in (ta, tb) and c.forgotten_at is not null
    union all
    select right(h.tenant_id::text, 1) || h.event_id from public.chat_sessions h where h.tenant_id in (ta, tb) and h.forgotten_at is not null
    union all
    select right(l.tenant_id::text, 1) || l.idem_key from public.lp_captures l where l.tenant_id in (ta, tb) and l.forgotten_at is not null) m;
  perform pg_temp.espera(v_marcados = 'ac1,ac2,ak1,ak2,as1,as2,as3', 'marcados: ' || coalesce(v_marcados, 'nenhum'));
  perform pg_temp.espera((select string_agg(left(v.visit_key, 2), ',' order by v.visit_key) from public.journey_visits v
    where v.tenant_id = ta and num_nonnulls(v.fbp, v.fbclid) > 0) = 'v7,v8', 'o clique ou o navegador dela ficou numa visita, ou saiu da de outra pessoa');
  -- Marcar, sem apagar nem mexer no resto.
  perform pg_temp.espera((select count(*) = 5 and count(whatsapp) = 5 from public.site_captures where tenant_id in (ta, tb))
    and v_antes = (select md5(string_agg((to_jsonb(c) || '{"forgotten_at": null}')::text, '' order by c.id)) from public.site_captures c where c.tenant_id in (ta, tb)), 'forget mexeu no cadastro');

  -- O cadastro feito depois é de quem voltou por vontade própria: nasce sem marca.
  insert into public.site_captures (tenant_id, event_id, whatsapp) values (ta, 'c5', '+5511900000001') returning id into x;
  perform pg_temp.espera((select forgotten_at is null from public.site_captures where id = x), 'cadastro novo nasceu marcado');
end $$;

-- 4) A faxina: termo e clique no prazo da visita (400 dias), com limite por chamada.
do $$
declare
  ta constant uuid := '50a70000-0000-4000-8000-00000000000a';
  tb constant uuid := '50a70000-0000-4000-8000-00000000000b';
  hoje constant date := (now() at time zone 'America/Sao_Paulo')::date;
  v_r jsonb;
begin
  insert into public.search_terms_daily (tenant_id, day, campaign_id, adset_id, term)
  select t, hoje - d, 'c', 'a', 'termo ' || n from (values (ta, 401), (ta, 500), (ta, 400), (ta, 0), (tb, 401), (tb, 90)) as x(t, d), generate_series(1, 2) n;
  insert into public.google_click_keywords (tenant_id, gclid, day)
  select t, 'g' || d || '-' || n, hoje - d from (values (ta, 401), (ta, 500), (ta, 400), (ta, 0), (tb, 401), (tb, 90)) as x(t, d), generate_series(1, 2) n;
  v_r := public.journey_clean(90, 400, 1);
  perform pg_temp.espera((v_r ->> 'termos')::int = 1 and (v_r ->> 'cliques')::int = 1, 'limite da faxina: ' || v_r::text);
  perform public.journey_clean(90, 400, 100000);
  perform pg_temp.espera((select string_agg(distinct right(tenant_id::text, 1) || (hoje - day), ',') from public.search_terms_daily where tenant_id in (ta, tb)) = 'a0,a400,b90', 'termos que ficaram');
  perform pg_temp.espera((select string_agg(distinct right(tenant_id::text, 1) || (hoje - day), ',') from public.google_click_keywords where tenant_id in (ta, tb)) = 'a0,a400,b90', 'cliques que ficaram');
  v_r := public.journey_clean(90, 400, 100000);
  perform pg_temp.espera((v_r ->> 'termos')::int = 0 and (v_r ->> 'cliques')::int = 0, 'a segunda vez devolve zero');
end $$;

-- Assinaturas para a baseline (dentro da transação, para aparecer também no dry-run).
select json_object_agg(kind || '|' || nome, sig order by kind || '|' || nome collate "C") as r
  from public.schema_signature()
 where kind = 't' and nome in ('site_captures', 'lp_captures', 'chat_sessions', 'journey_sales');
rollback;
