-- Conferência do T1 da Jornada (migração *_jornada_relatorio.sql) e do V8 (*_jornada_visita_ate_o_pedido.sql), nos DOIS
-- bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-relatorio-check.sql
--
-- Existe porque o gate de drift não vê ACL, search_path nem corpo de função. Tudo o que escreve fica entre begin e
-- rollback, em duas lojas falsas (ids 30a70000-…). Cada bloco levanta 'FALHOU: …' e o script para ali.
-- Dado inventado: telefones 11000000xx, loja-exemplo.com.br. Sem erro, a última linha traz `r` = 'ok'.

begin;

-- 1) Quem executa: só service_role; search_path vazio; as seis do contrato com security definer.
do $$
declare
  v_ruins text;
begin
  select string_agg(x.f, ', ') into v_ruins from unnest(array[
    'journey_report(uuid, date, date, text, text[], text, text)',
    'journey_breakdown(uuid, date, date, text, text, text, text)',
    'journey_people_page(uuid, date, date, text, text[], text, text, text, integer)',
    'journey_person(uuid, uuid)', 'journey_spend(uuid, date, date)', 'journey_ad_match(uuid, text, text)']) as x(f)
   where to_regprocedure('public.' || x.f) is null
      or not (select p.prosecdef and p.provolatile = 's' from pg_proc p where p.oid = to_regprocedure('public.' || x.f));
  if v_ruins is not null then raise exception 'FALHOU: funções do contrato ausentes ou fora do molde: %', v_ruins; end if;

  select string_agg(p.oid::regprocedure::text, ', ') into v_ruins
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and (p.proname like 'journey\_rel\_%' or p.proname in ('journey_report', 'journey_breakdown', 'journey_people_page',
          'journey_person', 'journey_spend', 'journey_ad_match', 'journey_campaign_key'))
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
          or not has_function_privilege('service_role', p.oid, 'execute')
          or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)
          or (p.proconfig @> array['search_path=""']) is not true);
  if v_ruins is not null then raise exception 'FALHOU: privilégio ou search_path em %', v_ruins; end if;
end $$;

-- 2) Cenário com a conta feita à mão. Período: dezembro de 2026.
insert into public.organizations (id, tenant_id, name, slug) values
  ('30a70000-0000-4000-8000-00000000000a', '30a70000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-jornada-30a7-ta'),
  ('30a70000-0000-4000-8000-00000000000b', '30a70000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-jornada-30a7-tb');
insert into public.bling_connections (tenant_id, status) values ('30a70000-0000-4000-8000-00000000000a', 'ativa');

create function pg_temp.i(n int) returns uuid language sql immutable as
  $$ select ('30a70000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.ta() returns uuid language sql immutable as $$ select '30a70000-0000-4000-8000-00000000000a'::uuid $$;
create function pg_temp.tb() returns uuid language sql immutable as $$ select '30a70000-0000-4000-8000-00000000000b'::uuid $$;
create function pg_temp.sp(t text) returns timestamptz language sql stable as $$ select t::timestamp at time zone 'America/Sao_Paulo' $$;
create function pg_temp.faixas(f text) returns text[] language sql immutable as $$
  select case f when 'vip' then array['visita', 'contato', 'grupo', 'grupo_entrada', 'pago']
                when 'x1' then array['visita', 'chat', 'whatsapp', 'pedido', 'pago']
                when 'loja' then array['visita', 'produto', 'sacola', 'checkout', 'pago']
                when 'catalogo' then array['visita', 'produto', 'whatsapp', 'contato', 'pago']
                when 'quiz' then array['visita', 'form', 'contato', 'pedido', 'pago']
                when 'bio' then array['visita', 'clique', 'contato', 'pedido', 'pago']
                else array['visita', 'interesse', 'contato', 'pedido', 'pago'] end $$;
create function pg_temp.rel(t uuid, funil text default 'todos', de date default '2026-12-01', ate date default '2026-12-31',
                            credito text default 'ultimo', compras text default 'todas') returns jsonb language sql as
  $$ select public.journey_report(t, de, ate, funil, pg_temp.faixas(funil), credito, compras) $$;
create function pg_temp.corte(t uuid, por text, funil text default 'todos', credito text default 'ultimo') returns jsonb
  language sql as $$ select public.journey_breakdown(t, '2026-12-01', '2026-12-31', por, funil, credito, 'todas') $$;
create function pg_temp.linha(c jsonb, k text) returns jsonb language sql as
  $$ select l from jsonb_array_elements(c -> 'linhas') l where l ->> 'chave' = k $$;
create function pg_temp.lista(t uuid, filtro text, busca text default null, funil text default 'todos', depois text default null,
                              n int default 50) returns jsonb language sql as
  $$ select public.journey_people_page(t, '2026-12-01', '2026-12-31', funil, pg_temp.faixas(funil), filtro, busca, depois, n) $$;
create function pg_temp.ids(p jsonb) returns text language sql as
  $$ select coalesce(string_agg(right(x ->> 'id', 3), ',' order by right(x ->> 'id', 3)), '') from jsonb_array_elements(p -> 'pessoas') x $$;
create function pg_temp.em_ordem(p jsonb) returns text language sql as
  $$ select coalesce(string_agg(right(x ->> 'id', 3) || ' ' || (x ->> 'vendido'), ', ' order by n), '')
       from jsonb_array_elements(p -> 'pessoas') with ordinality as t(x, n) $$;
create function pg_temp.igual(o text, veio anyelement, quero anyelement) returns void language plpgsql as $$
begin
  if veio is distinct from quero then raise exception 'FALHOU: %: veio %, esperado %', o, veio, quero; end if;
end $$;

insert into public.journey_pages (tenant_id, host, path, funnel, ignored) values
  (pg_temp.ta(), 'loja-exemplo.com.br', '/comprar', 'loja', false), (pg_temp.ta(), 'loja-exemplo.com.br', '/grupo-vip', 'vip', false),
  (pg_temp.ta(), 'loja-exemplo.com.br', '/x', null, false), (pg_temp.ta(), 'loja-exemplo.com.br', '/fora', 'loja', true),
  (pg_temp.tb(), 'loja-exemplo.com.br', '/x', 'loja', false);
insert into public.journey_sites (tenant_id, site_key, custom_funnels) values (pg_temp.ta(), 'gs_30a7000000000000',
  '[{"chave": "f_natal", "nome": "Natal", "paginas": ["loja-exemplo.com.br/x", "loja-exemplo.com.br/x"]}]');

-- Pessoas 101 a 108. 101: dois aparelhos. 102: visitou em novembro e pagou em dezembro. 103: só visita retroativa.
-- 105: só e-mail, com dois pedidos abertos. 106: sem visita nem venda na Jornada. 107: comprou antes e depois da
-- primeira visita. 108: visita de antes da janela. Navegadores 204 e 205: anônimos.
insert into public.journey_people (id, tenant_id) select pg_temp.i(n), pg_temp.ta() from unnest(array[101,102,103,105,107,108]) n;
insert into public.journey_people (id, tenant_id) values (pg_temp.i(151), pg_temp.tb());
insert into public.journey_people (id, tenant_id, merged_into) values (pg_temp.i(109), pg_temp.ta(), pg_temp.i(101));
insert into public.journey_keys (tenant_id, kind, value, person_id, source) values
  (pg_temp.ta(), 'telefone', '1100000001', pg_temp.i(101), 'cadastro'), (pg_temp.ta(), 'telefone', '1100000002', pg_temp.i(102), 'bling'),
  (pg_temp.ta(), 'telefone', '1100000003', pg_temp.i(103), 'cadastro'), (pg_temp.ta(), 'email', repeat('a', 64), pg_temp.i(105), 'yampi'),
  (pg_temp.ta(), 'telefone', '1100000007', pg_temp.i(107), 'cadastro'), (pg_temp.ta(), 'telefone', '1100000008', pg_temp.i(108), 'cadastro'),
  (pg_temp.tb(), 'telefone', '1100000001', pg_temp.i(151), 'cadastro');
insert into public.journey_visitors (id, tenant_id, visitor_key, person_id, person_via)
select pg_temp.i(g), t, k, p, case when p is not null then 'cadastro' end from (values
  (201, pg_temp.ta(), '7k3f2000000000000000000201', pg_temp.i(101)), (211, pg_temp.ta(), '7k3f3000000000000000000211', pg_temp.i(101)),
  (202, pg_temp.ta(), '7k3f4000000000000000000202', pg_temp.i(102)), (203, pg_temp.ta(), '7k3f5000000000000000000203', pg_temp.i(103)),
  (204, pg_temp.ta(), '7k3f6000000000000000000204', null), (205, pg_temp.ta(), '7k3f7000000000000000000205', null),
  (206, pg_temp.ta(), '7k3f8000000000000000000206', pg_temp.i(105)), (207, pg_temp.ta(), '7k3f9000000000000000000207', pg_temp.i(107)),
  (208, pg_temp.ta(), '7k3fa000000000000000000208', pg_temp.i(108)), (251, pg_temp.tb(), '7k3f2000000000000000000201', pg_temp.i(151))
) as x(g, t, k, p);
insert into public.journey_visits
  (id, tenant_id, visitor_id, visit_key, person_id, person_via, started_at, surface, landing_host, landing_path, kind, channel, campaign, keyword, did, pages, products, origin, fbp)
select pg_temp.i(v), t, pg_temp.i(g), lpad(v::text, 26, '0'), p, case when p is not null then 'cadastro' end, pg_temp.sp(em), 'site',
       'loja-exemplo.com.br', pagina, tipo, canal, campanha, palavra, did, array(select 'loja-exemplo.com.br' || u from unnest(paginas) u order by 1), produtos, origem, 'fb.1.1.1'
  from (values
  (301, pg_temp.ta(), 201, pg_temp.i(101), '2026-12-02 10:00', '/grupo-vip', 'pago', 'Instagram', 'Natal', null, '{grupo,pagina}'::text[], '{/grupo-vip}'::text[], '{}'::text[], 'etiqueta'),
  (311, pg_temp.ta(), 211, pg_temp.i(101), '2026-12-05 10:00', '/comprar', 'direto', 'Direto', null, null, '{pagina,produto,sacola}', '{/comprar}', '{KA}', 'etiqueta'),
  (302, pg_temp.ta(), 202, pg_temp.i(102), '2026-11-15 10:00', '/comprar', 'organico', 'Google', null, 'atacado', '{pagina}', '{/comprar}', '{}', 'servidor'),
  (303, pg_temp.ta(), 203, pg_temp.i(103), '2026-12-03 10:00', '/grupo-vip', 'pago', 'Instagram', 'Natal', null, '{pagina}', '{/grupo-vip}', '{}', 'retroativo'),
  (304, pg_temp.ta(), 204, null, '2026-12-04 10:00', '/comprar', 'direto', 'Direto', null, null, '{pagina}', '{/comprar}', '{}', 'etiqueta'),
  (305, pg_temp.ta(), 205, null, '2026-12-05 10:00', '/x', 'pago', 'Instagram', ' NATAL  ', null, '{pagina,whatsapp}', '{/fora,/x}', '{}', 'etiqueta'),
  (306, pg_temp.ta(), 206, pg_temp.i(105), '2026-12-15 10:00', '/x', 'organico', 'Google', null, null, '{pagina}', '{/x}', '{}', 'etiqueta'),
  (307, pg_temp.ta(), 207, pg_temp.i(107), '2026-12-08 10:00', '/comprar', 'organico', 'Google', null, null, '{pagina}', '{/comprar}', '{}', 'etiqueta'),
  (308, pg_temp.ta(), 208, pg_temp.i(108), '2026-08-01 10:00', '/comprar', 'pago', 'Instagram', 'Agosto', null, '{pagina}', '{/comprar}', '{}', 'etiqueta'),
  (351, pg_temp.tb(), 251, pg_temp.i(151), '2026-12-02 10:00', '/x', 'pago', 'Instagram', 'Natal', null, '{pagina}', '{/x}', '{}', 'etiqueta')
  ) as x(v, t, g, p, em, pagina, tipo, canal, campanha, palavra, did, paginas, produtos, origem);
insert into public.journey_events (tenant_id, visit_id, event_key, kind, at, host, path, product) values
  (pg_temp.ta(), pg_temp.i(311), 'e1', 'produto', pg_temp.sp('2026-12-05 10:01'), 'loja-exemplo.com.br', '/comprar', 'KA'),
  (pg_temp.ta(), pg_temp.i(311), 'e2', 'sacola', pg_temp.sp('2026-12-05 10:02'), 'loja-exemplo.com.br', '/comprar', 'KA');

insert into public.orders (id, tenant_id, phone, value, created_at, source)
select pg_temp.i(o), t, '', valor, pg_temp.sp(em), 'bling' from (values
  (401, pg_temp.ta(), 100.10, '2026-12-10 12:00'), (402, pg_temp.ta(), 200.20, '2026-12-20 12:00'), (403, pg_temp.ta(), 50, '2026-12-12 12:00'),
  (406, pg_temp.ta(), 10, '2026-12-31 23:30'), (416, pg_temp.ta(), 1000, '2027-01-01 00:10'), (417, pg_temp.ta(), 70, '2026-11-30 23:59'),
  (407, pg_temp.ta(), 30, '2026-12-05 12:00'), (427, pg_temp.ta(), 40, '2026-12-08 11:00'), (408, pg_temp.ta(), 5, '2026-12-02 12:00'),
  (451, pg_temp.tb(), 7777, '2026-12-10 12:00')) as x(o, t, valor, em);
insert into public.order_items (tenant_id, order_id, position, name, quantity, unit_price)
  values (pg_temp.ta(), pg_temp.i(402), 0, 'Kit B', 2, 100.10);
-- O valor e a data da linha da Jornada estão errados de propósito: valem os de orders.
insert into public.journey_sales (id, tenant_id, order_id, bling_order_id, yampi_order_id, person_id, status, sold_at, value, first_purchase, items)
select pg_temp.i(s), t, o, b, y, p, st, pg_temp.sp(em), valor, prim, it::jsonb from (values
  (501, pg_temp.ta(), pg_temp.i(401), 1::bigint, null, pg_temp.i(101), 'paga', '2026-12-09 12:00', 1.00, true, '[{"nome": "Kit A", "sku": "ka", "quantidade": 2, "preco": 50.05}]'),
  (502, pg_temp.ta(), pg_temp.i(402), 2, null, pg_temp.i(102), 'aberta', '2026-12-20 12:00', 200.20, true, null),
  (503, pg_temp.ta(), pg_temp.i(403), 3, null, pg_temp.i(103), 'paga', '2026-12-12 12:00', 50, true, null),
  (505, pg_temp.ta(), null, null, 'y1', pg_temp.i(105), 'aberta', '2026-12-16 12:00', 80, true, null),
  (515, pg_temp.ta(), null, null, 'y2', pg_temp.i(105), 'paga', '2026-12-17 12:00', 60, false, null),
  (507, pg_temp.ta(), pg_temp.i(407), 7, null, pg_temp.i(107), 'paga', '2026-12-05 12:00', 30, true, null),
  (527, pg_temp.ta(), pg_temp.i(427), 27, null, pg_temp.i(107), 'paga', '2026-12-08 11:00', 40, false, null),
  (508, pg_temp.ta(), pg_temp.i(408), 8, null, pg_temp.i(108), 'paga', '2026-12-02 12:00', 5, true, null),
  (509, pg_temp.ta(), null, 9, null, pg_temp.i(101), 'cancelada', '2026-12-06 12:00', 999, null, null),
  (510, pg_temp.ta(), null, null, null, pg_temp.i(101), 'paga', '2026-12-06 12:00', 999, null, null),
  (551, pg_temp.tb(), pg_temp.i(451), 1, null, pg_temp.i(151), 'paga', '2026-12-10 12:00', 7777, true, null)
  ) as x(s, t, o, b, y, p, st, em, valor, prim, it);
insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty, visit_id, kind, channel, campaign, keyword)
select t, pg_temp.i(s), m, via, c, case when v is not null then pg_temp.i(v) end, k, ch, ca, kw from (values
  (pg_temp.ta(), 501, 'ultimo', 'visita', 'telefone', 301, 'pago', 'Instagram', 'natal', null),
  (pg_temp.ta(), 501, 'primeiro', 'visita', 'telefone', 301, 'pago', 'Instagram', 'natal', null),
  (pg_temp.ta(), 502, 'ultimo', 'visita', 'confirmada', 302, 'organico', 'Google', null, 'Atacado '),
  (pg_temp.ta(), 503, 'ultimo', 'visita', 'telefone', 303, 'pago', 'Instagram', 'Natal', null),
  (pg_temp.ta(), 527, 'ultimo', 'declarada', 'declarada', null, 'indefinido', 'Indicação', null, null),
  (pg_temp.ta(), 507, 'ultimo', 'nenhuma', 'nenhuma', null, null, null, null, null),
  (pg_temp.tb(), 551, 'ultimo', 'visita', 'telefone', 351, 'pago', 'Instagram', 'Natal', null)) as x(t, s, m, via, c, v, k, ch, ca, kw);
insert into public.leads (id, tenant_id, phone, name, source_group_name, entered_at) values
  (pg_temp.i(601), pg_temp.ta(), '+5511900000001', 'Cliente Exemplo Um', 'Grupo Exemplo', pg_temp.sp('2026-12-09 10:00')),
  (pg_temp.i(607), pg_temp.ta(), '+5511900000007', 'Cliente 100% Sete', 'Grupo Exemplo', pg_temp.sp('2026-12-15 10:01')),
  (pg_temp.i(651), pg_temp.tb(), '+5511900000001', 'Cliente da Outra Loja', 'Grupo B', pg_temp.sp('2026-12-09 10:00'));
-- NATAL: 100 em 10 dias, 5 deles em dezembro, mais 20 com outra grafia. Sozinha: gasto sem visita.
insert into public.ad_spend (tenant_id, utm_campaign, starts_on, ends_on, amount) values
  (pg_temp.ta(), 'NATAL', '2026-11-26', '2026-12-05', 100), (pg_temp.ta(), ' natal', '2026-12-01', '2026-12-01', 20),
  (pg_temp.ta(), 'Sozinha', '2026-12-01', '2026-12-31', 31), (pg_temp.tb(), 'Natal', '2026-12-01', '2026-12-31', 5000);

do $$
declare
  r jsonb := pg_temp.rel(pg_temp.ta());
  v jsonb;
begin
  perform pg_temp.igual('vendido', (r ->> 'vendido')::numeric, 435.30);
  perform pg_temp.igual('vendido = orders', (r ->> 'vendido')::numeric, (select sum(o.value) from public.orders o where o.tenant_id = pg_temp.ta()
    and o.created_at >= pg_temp.sp('2026-12-01') and o.created_at < pg_temp.sp('2027-01-01')));
  perform pg_temp.igual('pagos', (r ->> 'pagos')::int, 7);
  perform pg_temp.igual('abertos', (r ->> 'abertos')::int, 2);
  perform pg_temp.igual('gasto', (r ->> 'gasto')::numeric, 101.00);
  perform pg_temp.igual('anterior', r -> 'anterior', '{"vendido": 70, "pagos": 1}'::jsonb);
  perform pg_temp.igual('certeza', r -> 'certeza', '{"confirmada": 200.20, "telefone": 150.10, "declarada": 40, "nenhuma": 45}'::jsonb);
  perform pg_temp.igual('tipos', r -> 'tipos', '[{"tipo": "pago", "valor": 150.10, "pedidos": 2}, {"tipo": "organico", "valor": 200.20, "pedidos": 1},
    {"tipo": "indefinido", "valor": 40, "pedidos": 1}, {"tipo": "sem", "valor": 45, "pedidos": 5}]'::jsonb);
  perform pg_temp.igual('dia da venda das 23h30', (select d ->> 'valor' from jsonb_array_elements(r -> 'dias') d where d ->> 'dia' = '2026-12-31'), '10.00');
  perform pg_temp.igual('faixas', r -> 'faixas', '[6, 5, 4, 4, 3]'::jsonb);
  perform pg_temp.igual('fora', r -> 'fora', '{"pedidos": 4, "valor": 95}'::jsonb);
  perform pg_temp.igual('doFunil', r -> 'doFunil', '{"vendido": 340.30, "pedidos": 5, "gasto": 101}'::jsonb);
  perform pg_temp.igual('funis', (select jsonb_object_agg(f ->> 'chave', f -> 'vendido') from jsonb_array_elements(r -> 'funis') f),
    '{"todos": 340.30, "vip": 100.10, "x1": 0, "loja": 340.30, "catalogo": 0, "quiz": 0, "bio": 0, "f_natal": 0}'::jsonb);
  perform pg_temp.igual('nome do funil da loja', (select f ->> 'nome' from jsonb_array_elements(r -> 'funis') f where f ->> 'chave' = 'f_natal'), 'Natal');

  -- Grupo VIP: 101 visitou e entrou no grupo exatos 7 dias depois. O gasto é metade: a outra visita entrou por /x.
  v := pg_temp.rel(pg_temp.ta(), 'vip');
  perform pg_temp.igual('vip', v -> 'faixas', '[1, 1, 1, 1, 1]'::jsonb);
  perform pg_temp.igual('vip gasto', v -> 'doFunil', '{"vendido": 100.10, "pedidos": 1, "gasto": 35}'::jsonb);
  perform pg_temp.igual('vip fora', v -> 'fora', 'null'::jsonb);
  perform pg_temp.igual('loja toda não muda com o funil', v - array['doFunil', 'faixas', 'fora'], r - array['doFunil', 'faixas', 'fora']);
  -- Loja: 101, 102 (pela venda), 107 e o navegador 204. /fora não é da loja.
  perform pg_temp.igual('loja', pg_temp.rel(pg_temp.ta(), 'loja') -> 'faixas', '[4, 3, 3, 3, 3]'::jsonb);
  perform pg_temp.igual('f_natal', pg_temp.rel(pg_temp.ta(), 'f_natal') -> 'faixas', '[2, 2, 1, 1, 0]'::jsonb);
  perform pg_temp.igual('primeira compra', pg_temp.rel(pg_temp.ta(), compras => 'primeira') ->> 'vendido', '385.30');
  perform pg_temp.igual('recompra', pg_temp.rel(pg_temp.ta(), compras => 'recompra') ->> 'vendido', '40.00');
  perform pg_temp.igual('primeiro clique', pg_temp.rel(pg_temp.ta(), credito => 'primeiro') -> 'certeza' ->> 'telefone', '100.10');
  perform pg_temp.igual('outra loja', (pg_temp.rel(pg_temp.tb()) ->> 'vendido')::numeric, 7777.00);
  perform pg_temp.igual('outra loja, gasto', (pg_temp.rel(pg_temp.tb()) ->> 'gasto')::numeric, 5000.00);

  -- Sem os eventos, as faixas são as mesmas; trocar o funil de uma página muda o passado; sem Bling, a paga na Yampi soma.
  delete from public.journey_events where tenant_id = pg_temp.ta();
  perform pg_temp.igual('sem eventos', pg_temp.rel(pg_temp.ta()), r);
  update public.journey_pages set funnel = 'vip' where tenant_id = pg_temp.ta() and path = '/x';
  perform pg_temp.igual('página trocada de funil', pg_temp.rel(pg_temp.ta(), 'vip') -> 'faixas', '[3, 2, 1, 1, 1]'::jsonb);
  perform pg_temp.igual('gasto dos funis soma', (pg_temp.rel(pg_temp.ta(), 'vip') -> 'doFunil' ->> 'gasto')::numeric, 70.00);
  update public.journey_pages set funnel = null where tenant_id = pg_temp.ta() and path = '/x';
  update public.bling_connections set status = 'desconectada' where tenant_id = pg_temp.ta();
  v := pg_temp.rel(pg_temp.ta());
  perform pg_temp.igual('sem bling', array[v ->> 'vendido', v ->> 'pagos', v ->> 'abertos'], array['495.30', '8', '1']);
  update public.bling_connections set status = 'ativa' where tenant_id = pg_temp.ta();
  -- Venda apagada em Vendas sai na hora.
  delete from public.orders where id = pg_temp.i(406);
  perform pg_temp.igual('venda apagada', pg_temp.rel(pg_temp.ta()) ->> 'vendido', '425.30');
  insert into public.orders (id, tenant_id, phone, value, created_at) values (pg_temp.i(406), pg_temp.ta(), '', 10, pg_temp.sp('2026-12-31 23:30'));
  insert into public.journey_events (tenant_id, visit_id, event_key, kind, at, host, path, product) values
    (pg_temp.ta(), pg_temp.i(311), 'e2', 'sacola', pg_temp.sp('2026-12-05 10:02'), 'loja-exemplo.com.br', '/comprar', 'KA');
end $$;

-- 3) Cortes.
do $$
declare
  c jsonb := pg_temp.corte(pg_temp.ta(), 'origem');
  l jsonb;
begin
  perform pg_temp.igual('origem soma', (select sum((x ->> 'vendido')::numeric) from jsonb_array_elements(c -> 'linhas') x), 435.30);
  perform pg_temp.igual('origem soma os pedidos', (select sum((x ->> 'pedidos')::int) from jsonb_array_elements(c -> 'linhas') x), 9::bigint);
  l := pg_temp.linha(c, 'pago:instagram');
  perform pg_temp.igual('origem paga', l - array['detalhe', 'estimado'], '{"chave": "pago:instagram", "nome": "Instagram", "tipo": "pago", "visitas": 2,
    "contatos": 1, "pedidos": 2, "vendido": 150.10, "viram": null, "naSacola": null, "gasto": 70, "retorno": 2.14}'::jsonb);
  l := pg_temp.linha(c, 'sem');
  perform pg_temp.igual('sem origem', array[l ->> 'nome', l ->> 'vendido', l ->> 'pedidos'], array['Sem origem', '45.00', '5']);

  c := pg_temp.corte(pg_temp.ta(), 'campanha');
  l := pg_temp.linha(c, 'natal');
  perform pg_temp.igual('campanha', array[l ->> 'visitas', l ->> 'pedidos', l ->> 'vendido', l ->> 'gasto', l ->> 'detalhe'], array['2', '2', '150.10', '70.00', 'Instagram']);
  l := pg_temp.linha(c, 'sozinha');
  perform pg_temp.igual('campanha só com gasto', array[l ->> 'visitas', l ->> 'gasto', l ->> 'retorno'], array['0', '31.00', '0.00']);
  perform pg_temp.igual('campanha no funil', pg_temp.linha(pg_temp.corte(pg_temp.ta(), 'campanha', 'vip'), 'natal') ->> 'gasto', '35.00');

  c := pg_temp.corte(pg_temp.ta(), 'pagina');
  l := pg_temp.linha(c, 'loja-exemplo.com.br/comprar');
  perform pg_temp.igual('página', array[l ->> 'visitas', l ->> 'pedidos', l ->> 'vendido', l ->> 'detalhe'], array['3', '3', '340.30', 'loja']);
  perform pg_temp.igual('página ignorada', pg_temp.linha(c, 'loja-exemplo.com.br/fora'), null::jsonb);

  c := pg_temp.corte(pg_temp.ta(), 'funil', 'vip');
  perform pg_temp.igual('corte por funil = funis', (select jsonb_object_agg(x ->> 'chave', x -> 'vendido') from jsonb_array_elements(c -> 'linhas') x),
    '{"vip": 100.10, "loja": 340.30, "f_natal": 0}'::jsonb);
  perform pg_temp.igual('nome do funil da loja no corte', pg_temp.linha(c, 'f_natal') ->> 'nome', 'Natal');
  perform pg_temp.igual('corte por funil, gasto', pg_temp.linha(c, 'f_natal') ->> 'gasto', '35.00');

  l := pg_temp.linha(pg_temp.corte(pg_temp.ta(), 'palavra'), 'atacado');
  perform pg_temp.igual('palavra', array[l ->> 'vendido', l ->> 'estimado', l ->> 'tipo'], array['200.20', 'false', 'organico']);

  c := pg_temp.corte(pg_temp.ta(), 'produto');
  l := pg_temp.linha(c, 'ka');
  perform pg_temp.igual('produto pelo código', array[l ->> 'nome', l ->> 'viram', l ->> 'naSacola', l ->> 'pedidos', l ->> 'vendido', l ->> 'gasto'],
    array['Kit A', '1', '1', '1', '100.10', null]);
  perform pg_temp.igual('produto da venda lançada à mão', pg_temp.linha(c, 'kit b') ->> 'vendido', '200.20');
  perform pg_temp.igual('itens não lidos', pg_temp.linha(c, 'itens_nao_lidos') ->> 'vendido', '135.00');
  perform pg_temp.igual('total de linhas', (c ->> 'total')::int, jsonb_array_length(c -> 'linhas'));
  perform pg_temp.igual('casa o gasto', public.journey_ad_match(pg_temp.ta(), null, '  Natal '), public.journey_ad_match(pg_temp.ta(), null, 'NATAL'));
  perform pg_temp.igual('sem gasto não casa', public.journey_ad_match(pg_temp.ta(), null, 'Agosto'), null);
  perform pg_temp.igual('gasto por campanha', (select sum(s.cost) from public.journey_spend(pg_temp.ta(), '2026-12-01', '2026-12-31') s
    where s.campaign = public.journey_ad_match(pg_temp.ta(), null, 'natal')), 70.00);
end $$;

-- 4) Pessoas.
do $$
declare
  p jsonb := pg_temp.lista(pg_temp.ta(), 'todos');
  a jsonb;
  b jsonb;
  f jsonb;
begin
  perform pg_temp.igual('todas', pg_temp.ids(p), '101,102,103,105,107,108,204,205');
  perform pg_temp.igual('sem origem', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'sem_origem')), '105,107,108');
  perform pg_temp.igual('comprou', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'comprou')), '101,102,103,107,108');
  perform pg_temp.igual('voltou', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'voltou')), '101');
  perform pg_temp.igual('parou na visita', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'parou_1')), '204');
  perform pg_temp.igual('parou no interesse', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'parou_2')), '205');
  perform pg_temp.igual('parou no pedido', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'parou_4')), '105');
  perform pg_temp.igual('funil', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'todos', funil => 'loja')), '101,102,107,204');
  a := (select x from jsonb_array_elements(p -> 'pessoas') x where x ->> 'id' = pg_temp.i(101)::text);
  perform pg_temp.igual('linha', a - array['primeira', 'ultima'], jsonb_build_object('id', pg_temp.i(101), 'anonima', false, 'nome', 'Cliente Exemplo Um',
    'telefone', '+5511900000001', 'codigo', '7K3F3', 'tipo', 'pago', 'canal', 'Instagram', 'campanha', 'Natal', 'via', 'cadastro', 'faixa', 5,
    'visitas', 2, 'pedidos', 1, 'vendido', 100.10));

  perform pg_temp.igual('busca pelo nome', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'todos', 'exemplo um')), '101');
  perform pg_temp.igual('busca com curinga', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'todos', '100%')), '107');
  perform pg_temp.igual('curinga não casa tudo', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'todos', 'a%m')), '');
  perform pg_temp.igual('busca pelo telefone', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'todos', '(11) 90000-0001')), '101');
  perform pg_temp.igual('busca pelo código', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'todos', '7k3f6')), '204');
  perform pg_temp.igual('nome de outra loja', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'todos', 'outra')), '');
  perform pg_temp.igual('busca fora do período', pg_temp.ids(public.journey_people_page(pg_temp.ta(), '2026-01-01', '2026-01-31', 'todos',
    pg_temp.faixas('todos'), 'todos', '7K3FA', null, 50)), '108');

  perform pg_temp.igual('busca num funil acha quem comprou fora dele', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'todos', '100%', 'vip')), '107');
  perform pg_temp.igual('com filtro, a busca fica no funil', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'comprou', '100%', 'vip')), '');

  a := pg_temp.lista(pg_temp.ta(), 'todos', n => 5);
  b := pg_temp.lista(pg_temp.ta(), 'todos', depois => a ->> 'proxima', n => 5);
  perform pg_temp.igual('páginas', array[jsonb_array_length(a -> 'pessoas'), jsonb_array_length(b -> 'pessoas')], array[5, 3]);
  perform pg_temp.igual('páginas sem repetir', (a -> 'pessoas') || (b -> 'pessoas'), p -> 'pessoas');
  perform pg_temp.igual('fim da lista', b ->> 'proxima', null);

  f := public.journey_person(pg_temp.ta(), pg_temp.i(109));
  perform pg_temp.igual('a unida abre a que ficou', f ->> 'id', pg_temp.i(101)::text);
  perform pg_temp.igual('ficha', array[f ->> 'nome', f ->> 'telefone', jsonb_array_length(f -> 'visitas')::text, jsonb_array_length(f -> 'pedidos')::text, f #>> '{grupos,0,grupo}'],
    array['Cliente Exemplo Um', '+5511900000001', '2', '2', 'Grupo Exemplo']);
  perform pg_temp.igual('pedido na ficha', array[f #>> '{pedidos,0,valor}', f #>> '{pedidos,0,situacao}', f #>> '{pedidos,0,ultimo,canal}'], array['100.10', 'paga', 'Instagram']);
  perform pg_temp.igual('ficha anônima', public.journey_person(pg_temp.ta(), pg_temp.i(204)) ->> 'anonima', 'true');
  perform pg_temp.igual('pessoa de outra loja', public.journey_person(pg_temp.tb(), pg_temp.i(101)), null::jsonb);
  perform pg_temp.igual('visitante de outra loja', public.journey_person(pg_temp.tb(), pg_temp.i(204)), null::jsonb);
  if (f::text like '%fb.1.1%' or f::text like '%7k3f2000%') is not false then raise exception 'FALHOU: a ficha leva cookie ou chave do visitante'; end if;
end $$;

-- Venda sem pessoa, ligada só ao navegador: conta para a dona dele, na lista e na ficha. Visita sem pessoa dá origem com
-- certeza 'nenhuma': não é "sem origem". Cliente do Bling sem telefone tem nome. Página ignorada não conta em funil nenhum.
do $$
declare
  p jsonb;
  a jsonb;
begin
  insert into public.journey_sales (id, tenant_id, bling_order_id, visitor_id, visitor_via, status, sold_at, value) values
    (pg_temp.i(531), pg_temp.ta(), 31, pg_temp.i(201), 'codigo', 'aberta', pg_temp.sp('2026-12-11 12:00'), 33),
    (pg_temp.i(532), pg_temp.ta(), 32, pg_temp.i(205), 'codigo', 'aberta', pg_temp.sp('2026-12-11 12:00'), 44);
  insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty, visit_id, kind, channel)
    values (pg_temp.ta(), pg_temp.i(532), 'ultimo', 'visita', 'nenhuma', pg_temp.i(305), 'pago', 'Instagram');
  p := pg_temp.lista(pg_temp.ta(), 'todos', 'exemplo um');
  perform pg_temp.igual('pedidos na lista', p #>> '{pessoas,0,pedidos}', '2');
  perform pg_temp.igual('os mesmos na ficha, mais o cancelado', jsonb_array_length(public.journey_person(pg_temp.ta(), pg_temp.i(101)) -> 'pedidos'), 3);
  perform pg_temp.igual('sem origem é pelo crédito', pg_temp.ids(pg_temp.lista(pg_temp.ta(), 'sem_origem')), '101,105,107,108');
  -- A lista "Sem origem" vem do maior valor para o menor, e a página seguinte continua de onde a primeira parou (V6).
  p := pg_temp.lista(pg_temp.ta(), 'sem_origem');
  perform pg_temp.igual('sem origem, do maior para o menor', pg_temp.em_ordem(p), '101 100.10, 107 70.00, 108 5.00, 105 0');
  a := pg_temp.lista(pg_temp.ta(), 'sem_origem', n => 3);
  perform pg_temp.igual('sem origem, em páginas', (a -> 'pessoas') || (pg_temp.lista(pg_temp.ta(), 'sem_origem', depois => a ->> 'proxima', n => 3) -> 'pessoas'),
    p -> 'pessoas');
  -- "Já era cliente" é resposta aceita; palavra solta, não.
  update public.journey_sales set declared = 'ja_era_cliente' where tenant_id = pg_temp.ta() and id = pg_temp.i(531);
  begin
    update public.journey_sales set declared = 'freguesa' where tenant_id = pg_temp.ta() and id = pg_temp.i(531);
    raise exception 'FALHOU: origem declarada fora da lista passou';
  exception when check_violation then null;
  end;

  insert into public.bling_contacts (tenant_id, bling_contact_id, name) values (pg_temp.ta(), 777, 'Contato Só do Bling');
  insert into public.journey_keys (tenant_id, kind, value, person_id, source) values (pg_temp.ta(), 'bling', '777', pg_temp.i(105), 'bling');
  p := pg_temp.lista(pg_temp.ta(), 'todos', 'só do bling');
  perform pg_temp.igual('nome pelo contato do Bling', array[pg_temp.ids(p), p #>> '{pessoas,0,nome}'], array['105', 'Contato Só do Bling']);

  update public.journey_sites set custom_funnels = '[{"chave": "f_natal", "nome": "Natal", "paginas": ["loja-exemplo.com.br/fora"]},
    {"chave": "f_Torta", "nome": "Torta", "paginas": ["loja-exemplo.com.br/x"]}]' where tenant_id = pg_temp.ta();
  perform pg_temp.igual('ignorada no funil da loja', pg_temp.rel(pg_temp.ta(), 'f_natal') -> 'faixas', '[0, 0, 0, 0, 0]'::jsonb);
  perform pg_temp.igual('chave fora do formato não aparece', jsonb_array_length(pg_temp.rel(pg_temp.ta()) -> 'funis'), 8);

  -- Apagada de orders com o id do Bling ainda na linha: sai do vendido e fica em aberto até a fonte falar de novo.
  p := pg_temp.rel(pg_temp.ta());
  delete from public.orders where id = pg_temp.i(401);
  perform pg_temp.igual('apagada com linha na Jornada', array[(pg_temp.rel(pg_temp.ta()) ->> 'vendido')::numeric, (pg_temp.rel(pg_temp.ta()) ->> 'abertos')::numeric],
    array[(p ->> 'vendido')::numeric - 100.10, (p ->> 'abertos')::numeric + 1]);
end $$;

-- 5) Parâmetro errado é erro, com a mensagem sem dado.
do $$
declare
  v_sql text;
  v_estado text;
begin
  foreach v_sql in array array[
    $q$pg_temp.rel(pg_temp.ta(), 'xis')$q$, $q$pg_temp.rel(pg_temp.ta(), 'f_nada')$q$,
    $q$pg_temp.rel(pg_temp.ta(), credito => 'meio')$q$, $q$pg_temp.rel(pg_temp.ta(), compras => 'x')$q$,
    $q$pg_temp.rel(pg_temp.ta(), de => '2025-11-25')$q$, $q$pg_temp.rel(pg_temp.ta(), de => '2027-01-01')$q$,
    $q$pg_temp.rel(null)$q$, $q$pg_temp.rel(pg_temp.i(999))$q$,
    $q$public.journey_report(pg_temp.ta(), '2026-12-01', '2026-12-31', 'todos', array['visita', 'xis'], 'ultimo', 'todas')$q$,
    $q$public.journey_report(pg_temp.ta(), '2026-12-01', '2026-12-31', 'todos', '{}', 'ultimo', 'todas')$q$,
    $q$pg_temp.corte(pg_temp.ta(), 'xis')$q$, $q$pg_temp.lista(pg_temp.ta(), 'xis')$q$, $q$pg_temp.lista(pg_temp.ta(), 'todos', depois => 'torto')$q$
  ] loop
    v_estado := 'nenhum';
    begin
      execute 'select ' || v_sql;
    exception when others then v_estado := sqlstate;
    end;
    if v_estado is distinct from '22023' then raise exception 'FALHOU: % devia dar 22023, deu %', v_sql, v_estado; end if;
  end loop;
  perform pg_temp.rel(pg_temp.ta(), de => '2025-11-26');  -- 400 dias passa
end $$;

-- 6) Propriedade: dados sorteados contra uma conta ingênua, pessoa por pessoa, em todo funil e em três períodos.
select setseed(0.42);
insert into public.organizations (id, tenant_id, name, slug)
  values (pg_temp.i(9), pg_temp.i(9), 'Loja Exemplo C', 'check-jornada-30a7-tc');
insert into public.journey_pages (tenant_id, host, path, funnel)
  select pg_temp.i(9), 'h', '/' || f, f from unnest(array['vip', 'x1', 'loja', 'catalogo', 'quiz', 'bio']) f;
insert into public.journey_people (id, tenant_id) select pg_temp.i(1000 + n), pg_temp.i(9) from generate_series(1, 60) n;
insert into public.journey_keys (tenant_id, kind, value, person_id, source)
  select pg_temp.i(9), 'telefone', (1100000000 + n)::text, pg_temp.i(1000 + n), 'cadastro' from generate_series(1, 40) n;
insert into public.leads (tenant_id, phone, entered_at)
  select pg_temp.i(9), '+5511900000' || lpad(n::text, 3, '0'), pg_temp.sp('2026-10-01') + random() * interval '90 days' from generate_series(1, 40) n;
insert into public.journey_visitors (id, tenant_id, visitor_key, person_id)
  select pg_temp.i(2000 + n), pg_temp.i(9), lpad(n::text, 26, '0'), case when n <= 80 then pg_temp.i(1001 + n % 60) end from generate_series(1, 120) n;
insert into public.journey_visits (tenant_id, visitor_id, visit_key, person_id, started_at, surface, landing_host, landing_path, kind, channel, campaign, did, pages, origin)
  select pg_temp.i(9), g.id, lpad((5000 + n)::text, 26, '0'), g.person_id, pg_temp.sp('2026-07-01') + random() * interval '183 days', 'site', 'h', x.p[1],
         (array['pago', 'organico', 'direto'])[1 + floor(random() * 3)::int], 'Canal', (array['C1', 'c1', 'C2', null])[1 + floor(random() * 4)::int],
         array(select d from unnest(array['pagina', 'clique', 'whatsapp', 'produto', 'sacola', 'checkout', 'video', 'form', 'grupo', 'chat']) d where random() < 0.1 order by d),
         array(select 'h' || q from unnest(x.p) q), case when random() < 0.1 then 'retroativo' else 'etiqueta' end
    from generate_series(1, 700) n
    cross join lateral (select (array['/vip', '/x1', '/loja', '/catalogo', '/quiz', '/bio'])[(1 + floor(random() * 5)::int + n * 0):6] as p) x
    join public.journey_visitors g on g.id = pg_temp.i(2001 + n % 120);
insert into public.orders (id, tenant_id, phone, value, created_at)
  select pg_temp.i(3000 + n), pg_temp.i(9), '', round((random() * 500)::numeric, 2), pg_temp.sp('2026-09-01') + random() * interval '121 days' from generate_series(1, 150) n;
insert into public.journey_sales (id, tenant_id, order_id, yampi_order_id, person_id, status, sold_at, value, first_purchase)
  select pg_temp.i(4000 + n), pg_temp.i(9), case when n <= 120 then pg_temp.i(3000 + n) end, 'y' || n, case when random() < 0.85 then pg_temp.i(1001 + n % 60) end,
         (array['aberta', 'paga', 'cancelada'])[1 + n % 3], pg_temp.sp('2026-09-01') + random() * interval '121 days', 10.01, n % 2 = 0 from generate_series(1, 160) n;
-- A venda sem pessoa vem ligada a um navegador, de alguém ou anônimo.
update public.journey_sales s set visitor_id = pg_temp.i(2001 + (('x' || right(replace(s.id::text, '-', ''), 4))::bit(16)::int * 7) % 120)
 where s.tenant_id = pg_temp.i(9) and s.person_id is null;
-- Um quarto das vendas só tem o dia (12:00 em ponto), quase metade foi paga até 3 horas antes ou depois, e cada uma ganha
-- uma visita até 7 horas antes ou depois: é em volta da compra que o corte decide.
update public.orders o
   set created_at = date_trunc('day', o.created_at at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo' + interval '12 hours'
 where o.tenant_id = pg_temp.i(9) and random() < 0.25;
update public.journey_sales s
   set paid_at = coalesce((select o.created_at from public.orders o where o.id = s.order_id), s.sold_at) + (random() - 0.5) * interval '6 hours'
 where s.tenant_id = pg_temp.i(9) and random() < 0.45;
insert into public.journey_visits (tenant_id, visitor_id, visit_key, person_id, started_at, surface, landing_host, landing_path, kind, channel, did, pages, origin)
  select pg_temp.i(9), g.id, 'v' || lpad(right(s.id::text, 4), 25, '0'), g.person_id,
         coalesce(o.created_at, s.sold_at) + (random() - 0.5) * interval '14 hours', 'site', 'h', x.p, 'organico', 'Canal',
         '{pagina,sacola}', array['h' || x.p], 'etiqueta'
    from public.journey_sales s
    left join public.orders o on o.id = s.order_id
    cross join lateral (select w.id, w.person_id from public.journey_visitors w
                         where w.tenant_id = pg_temp.i(9) and (w.id = s.visitor_id or (s.visitor_id is null and w.person_id = s.person_id))
                         order by w.id limit 1) g
    cross join lateral (select (array['/vip', '/x1', '/loja', '/catalogo', '/quiz', '/bio'])[1 + ('x' || right(s.id::text, 2))::bit(8)::int % 6] as p) x
   where s.tenant_id = pg_temp.i(9);
insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty, kind, channel)
  select pg_temp.i(9), pg_temp.i(4000 + n), m, 'visita', 'telefone', 'pago', 'Canal' || n % 3 from generate_series(1, 110) n, unnest(array['ultimo', 'primeiro']) m;
insert into public.ad_spend (tenant_id, utm_campaign, starts_on, ends_on, amount) values (pg_temp.i(9), 'C1', '2026-07-01', '2026-12-31', 1000), (pg_temp.i(9), 'C2', '2026-10-01', '2026-10-31', 77.77);

create function pg_temp.ingenua(p_funil text, de date, ate date) returns jsonb language sql as $$
  with ini as (select de::timestamp at time zone 'America/Sao_Paulo' as i, (ate + 1)::timestamp at time zone 'America/Sao_Paulo' as f),
  v as (select coalesce(w.person_id, w.visitor_id) as quem, w.* from public.journey_visits w
         where w.tenant_id = pg_temp.i(9) and w.origin <> 'retroativo' and (p_funil = 'todos' or 'h/' || p_funil = any (w.pages))),
  s as (select coalesce(x.person_id, g.person_id, x.visitor_id) as quem, coalesce(o.created_at, x.sold_at) as em, coalesce(o.value, x.value) as valor,
               o.id is not null or x.status = 'paga' as paga, x.paid_at as pago
          from public.journey_sales x left join public.orders o on o.id = x.order_id left join public.journey_visitors g on g.id = x.visitor_id
         where x.tenant_id = pg_temp.i(9) and (o.id is not null or x.status <> 'cancelada')
        union all select null, o.created_at, o.value, true, null from public.orders o
         where o.tenant_id = pg_temp.i(9) and not exists (select 1 from public.journey_sales x where x.order_id = o.id)),
  d as (select s.*, (select array_agg(v.id) from v cross join lateral (select v.started_at - interval '5 minutes' as com_folga) r
                      where v.quem = s.quem
                        and (v.started_at at time zone 'America/Sao_Paulo')::date >= (s.em at time zone 'America/Sao_Paulo')::date - 90
                        and (s.pago is null or r.com_folga <= s.pago)
                        and case when (s.em at time zone 'America/Sao_Paulo')::time = '12:00'
                                 then (r.com_folga at time zone 'America/Sao_Paulo')::date <= (s.em at time zone 'America/Sao_Paulo')::date
                                 else r.com_folga <= s.em end) as vis
          from s, ini where s.em >= ini.i and s.em < ini.f),
  c as (select v.quem, v.id from v, ini where v.started_at >= ini.i and v.started_at < ini.f
        union select d.quem, u.id from d, unnest(d.vis) as u(id)),
  p as (select q.quem, (select max(f.n) from unnest(pg_temp.faixas(p_funil)) with ordinality as f(q, n)
          where case f.q when 'visita' then true
                         when 'contato' then exists (select 1 from public.journey_keys k where k.person_id = q.quem)
                         when 'pedido' then exists (select 1 from d where d.quem = q.quem and d.vis is not null)
                         when 'pago' then exists (select 1 from d where d.quem = q.quem and d.vis is not null and d.paga)
                         when 'grupo_entrada' then exists (select 1 from c join v on v.id = c.id
                                join public.journey_keys k on k.person_id = c.quem join public.leads l on l.tenant_id = pg_temp.i(9) and public.phone_key(l.phone) = k.value
                                where c.quem = q.quem and l.entered_at between v.started_at and v.started_at + interval '7 days')
                         when 'interesse' then exists (select 1 from c join v on v.id = c.id where c.quem = q.quem
                                and v.did && array['produto', 'video', 'chat', 'sacola', 'frete', 'checkout', 'whatsapp', 'conversa'])
                         else exists (select 1 from c join v on v.id = c.id where c.quem = q.quem and f.q = any (v.did)) end) as ate
          from (select distinct quem from c) q)
  select jsonb_build_object(
    'faixas', (select jsonb_agg((select count(*) from p where p.ate >= n) order by n) from generate_series(1, 5) n),
    'vendido', (select coalesce(sum(valor) filter (where paga), 0) from d), 'pedidos', (select count(*) from d),
    'do_funil', (select coalesce(sum(valor) filter (where paga and vis is not null), 0) from d),
    'com_visita', (select count(*) from d where vis is not null)) $$;

do $$
declare
  v_f text;
  v_p record;
  r jsonb;
  n jsonb;
  v_gasto numeric;
  v_parou int;
  v_vazias int := 0;
begin
  for v_p in select * from (values ('2026-12-01'::date, '2026-12-31'::date), ('2026-10-15', '2026-11-03'), ('2026-07-01', '2026-12-31')) as x(de, ate) loop
    v_gasto := 0;
    foreach v_f in array array['todos', 'vip', 'x1', 'loja', 'catalogo', 'quiz', 'bio'] loop
      r := pg_temp.rel(pg_temp.i(9), v_f, v_p.de, v_p.ate);
      n := pg_temp.ingenua(v_f, v_p.de, v_p.ate);
      perform pg_temp.igual(format('sorteio %s %s: faixas', v_f, v_p.de), r -> 'faixas', n -> 'faixas');
      perform pg_temp.igual(format('sorteio %s %s: do funil', v_f, v_p.de), (r #>> '{doFunil,vendido}')::numeric, (n ->> 'do_funil')::numeric);
      perform pg_temp.igual(format('sorteio %s %s: pedidos do funil', v_f, v_p.de), r #>> '{doFunil,pedidos}', n ->> 'com_visita');
      perform pg_temp.igual('sorteio: vendido', (r ->> 'vendido')::numeric, (n ->> 'vendido')::numeric);
      perform pg_temp.igual('sorteio: tipos somam', (select sum((t ->> 'valor')::numeric) from jsonb_array_elements(r -> 'tipos') t), (n ->> 'vendido')::numeric);
      perform pg_temp.igual('sorteio: dias somam', (select sum((t ->> 'valor')::numeric) from jsonb_array_elements(r -> 'dias') t), (n ->> 'vendido')::numeric);
      perform pg_temp.igual('sorteio: certeza soma', (select sum(value::numeric) from jsonb_each_text(r -> 'certeza')), (n ->> 'vendido')::numeric);
      perform pg_temp.igual('sorteio: funis', (select (x ->> 'vendido')::numeric from jsonb_array_elements(r -> 'funis') x where x ->> 'chave' = v_f), (n ->> 'do_funil')::numeric);
      if v_f = 'todos' then
        perform pg_temp.igual('sorteio: corte origem soma', (select sum((x ->> 'vendido')::numeric) from jsonb_array_elements(
          public.journey_breakdown(pg_temp.i(9), v_p.de, v_p.ate, 'origem', 'todos', 'ultimo', 'todas') -> 'linhas') x), (n ->> 'vendido')::numeric);
        perform pg_temp.igual('sorteio: com visita + fora', (r #>> '{doFunil,vendido}')::numeric + (r #>> '{fora,valor}')::numeric, (n ->> 'vendido')::numeric);
        perform pg_temp.igual('sorteio: pedidos com visita + fora', (r #>> '{doFunil,pedidos}')::int + (r #>> '{fora,pedidos}')::int, (n ->> 'pedidos')::int);
      else
        v_gasto := v_gasto + (r #>> '{doFunil,gasto}')::numeric;
      end if;
      for i in 1..4 loop
        if ((r -> 'faixas' ->> i)::int > (r -> 'faixas' ->> (i - 1))::int) is not false then raise exception 'FALHOU: faixa cresce em %', v_f; end if;
        select count(*) into v_parou from jsonb_array_elements(public.journey_people_page(pg_temp.i(9), v_p.de, v_p.ate, v_f, pg_temp.faixas(v_f), 'parou_' || i, null, null, 100) -> 'pessoas');
        perform pg_temp.igual(format('sorteio %s: parou_%s', v_f, i), v_parou, least(100, (r -> 'faixas' ->> (i - 1))::int - (r -> 'faixas' ->> i)::int));
        if v_parou = 0 then v_vazias := v_vazias + 1; end if;
      end loop;
    end loop;
    -- Cada visita entra por uma página de um funil só, e as duas campanhas têm visita: o gasto dos funis soma o total.
    if (abs(v_gasto - (r ->> 'gasto')::numeric) > 0.04) is not false then raise exception 'FALHOU: gasto dos funis % e total %', v_gasto, r ->> 'gasto'; end if;
  end loop;
  if (v_vazias > 40) is not false then raise exception 'FALHOU: o sorteio não provou nada (% faixas vazias)', v_vazias; end if;
end $$;

-- 7) Até quando a visita conta como caminho até o pedido (V8): a hora dele ou a do pagamento, a que vier antes, com 5 minutos
--    de folga; o que só tem o dia (12:00 em ponto de São Paulo), até o fim dele. Cada caso é uma pessoa com uma venda e uma
--    visita. O crédito faz a mesma conta: src/lib/jornada/credito.integration.test.ts compara os dois.
insert into public.organizations (id, tenant_id, name, slug)
  values (pg_temp.i(8), pg_temp.i(8), 'Loja Exemplo D', 'check-jornada-30a7-td');
create temp table casos (n int primary key, o text, vendida text, paga text, visita text, conta boolean, em_orders text, anonima boolean default false) on commit drop;
insert into casos (n, o, vendida, paga, visita, conta) values
  (1, 'um minuto antes do pedido', '2026-12-10 15:00', null, '2026-12-10 14:59', true),
  (2, 'a folga do relógio', '2026-12-10 15:00', null, '2026-12-10 15:05', true),
  (3, 'passou da folga', '2026-12-10 15:00', null, '2026-12-10 15:05:00.001', false),
  (4, 'voltou à noite', '2026-12-10 15:00', null, '2026-12-10 22:00', false),
  (5, 'pago antes da hora do pedido: voltou depois de pagar', '2026-12-10 15:00', '2026-12-10 13:31', '2026-12-10 13:53', false),
  (6, 'pago antes: a folga é do pagamento', '2026-12-10 15:00', '2026-12-10 13:31', '2026-12-10 13:36', true),
  (7, 'pago depois: voltou só para pagar', '2026-12-10 15:00', '2026-12-10 18:00', '2026-12-10 17:00', false),
  (8, 'só o dia: a noite conta', '2026-12-10 12:00', null, '2026-12-10 23:59', true),
  (9, 'só o dia: a folga passa da meia-noite', '2026-12-10 12:00', null, '2026-12-11 00:04:59.999', true),
  (10, 'só o dia: o dia seguinte não', '2026-12-10 12:00', null, '2026-12-11 00:05', false),
  (11, 'só o dia, com pagamento: vale o pagamento', '2026-12-10 12:00', '2026-12-10 16:00', '2026-12-10 20:00', false),
  (12, 'um segundo depois do meio-dia já é hora', '2026-12-10 12:00:01', null, '2026-12-10 12:10', false),
  (13, 'meio-dia de Londres não é o de São Paulo', '2026-12-10 09:00', null, '2026-12-10 10:00', false),
  (14, 'o começo da janela segue pelo dia', '2026-12-10 15:00', null, '2026-09-11 00:00', true),
  (15, 'antes da janela', '2026-12-10 15:00', null, '2026-09-10 23:59:59', false);
insert into casos (n, o, vendida, visita, conta, em_orders) values
  (16, 'a hora que vale é a de orders', '2026-12-10 22:00', '2026-12-10 16:00', false, '2026-12-10 15:00'),
  (17, 'orders só tem o dia', '2026-12-10 09:00', '2026-12-10 16:00', true, '2026-12-10 12:00');
insert into casos (n, o, vendida, visita, conta, anonima) values
  (18, 'venda só do navegador: a folga', '2026-12-10 15:00', '2026-12-10 15:05', true, true),
  (19, 'venda só do navegador: passou da folga', '2026-12-10 15:00', '2026-12-10 15:05:00.001', false, true),
  (20, 'venda só do navegador: antes da janela', '2026-12-10 15:00', '2026-09-10 23:59:59', false, true);
insert into public.journey_people (id, tenant_id) select pg_temp.i(5000 + n), pg_temp.i(8) from casos where not anonima;
insert into public.journey_visitors (id, tenant_id, visitor_key, person_id)
  select pg_temp.i(6000 + n), pg_temp.i(8), lpad(n::text, 26, '0'), case when not anonima then pg_temp.i(5000 + n) end from casos;
insert into public.journey_visits (id, tenant_id, visitor_id, visit_key, person_id, started_at, surface, landing_host, landing_path, kind, channel, did, pages, origin)
  select pg_temp.i(7000 + n), pg_temp.i(8), pg_temp.i(6000 + n), lpad(n::text, 26, '0'), case when not anonima then pg_temp.i(5000 + n) end,
         pg_temp.sp(visita), 'site', 'h', '/loja', 'organico', 'Canal', '{pagina}', '{h/loja}', 'etiqueta' from casos;
insert into public.orders (id, tenant_id, phone, value, created_at)
  select pg_temp.i(9000 + n), pg_temp.i(8), '', 10, pg_temp.sp(em_orders) from casos where em_orders is not null;
insert into public.journey_sales (id, tenant_id, order_id, yampi_order_id, person_id, visitor_id, visitor_via, status, sold_at, paid_at, value)
  select pg_temp.i(8000 + n), pg_temp.i(8), case when em_orders is not null then pg_temp.i(9000 + n) end, 'd' || n,
         case when not anonima then pg_temp.i(5000 + n) end, case when anonima then pg_temp.i(6000 + n) end, case when anonima then 'codigo' end,
         'aberta', pg_temp.sp(vendida), pg_temp.sp(paga), 10 from casos;

do $$
declare
  v_ruins text;
begin
  select string_agg(format('%s (%s)', c.n, c.o), '; ' order by c.n) into v_ruins
    from casos c
    left join public.journey_rel_sale_visits(pg_temp.i(8), pg_temp.sp('2026-12-01'), pg_temp.sp('2027-01-01'), 'todas') r
      on r.venda = pg_temp.i(8000 + c.n)
   where (r.visita is not distinct from pg_temp.i(7000 + c.n)) is distinct from c.conta;
  if v_ruins is not null then raise exception 'FALHOU: até quando a visita conta: %', v_ruins; end if;
end $$;

rollback;
select 'ok' as r;
