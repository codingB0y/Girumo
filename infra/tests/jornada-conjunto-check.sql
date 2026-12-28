-- Conferência da campanha pelo número do conjunto (migração 20261225140000_jornada_campanha_pelo_conjunto.sql), nos DOIS
-- bancos, depois de aplicar. Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-conjunto-check.sql
--
-- Existe porque o gate de drift não vê corpo de função. Tudo o que escreve fica entre begin e rollback, em duas lojas falsas
-- (ids c0a70000-…). Cada bloco levanta 'FALHOU: …' e o script para ali. Dado inventado. Sem erro, a última linha traz `r` = 'ok'.

begin;

-- 1) Cenário. Na conta 1: a campanha 1 gasta 60 no conjunto 21 e 30 no 22; a campanha 2 gasta 10 no 23. A conta 2, em dólar, não soma.
insert into public.organizations (id, tenant_id, name, slug) values
  ('c0a70000-0000-4000-8000-00000000000a', 'c0a70000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-jornada-c0a7-ta'),
  ('c0a70000-0000-4000-8000-00000000000b', 'c0a70000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-jornada-c0a7-tb');
create function pg_temp.ta() returns uuid language sql immutable as $$ select 'c0a70000-0000-4000-8000-00000000000a'::uuid $$;
create function pg_temp.tb() returns uuid language sql immutable as $$ select 'c0a70000-0000-4000-8000-00000000000b'::uuid $$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$ select ('c0a70000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.id(n int) returns text language sql immutable as $$ select '1202100000000000' || lpad(n::text, 2, '0') $$;
create function pg_temp.igual(o_que text, veio anyelement, esperado anyelement) returns void language plpgsql as $$
begin
  if veio is distinct from esperado then raise exception 'FALHOU: %: veio %, esperado %', o_que, veio, esperado; end if;
end $$;
create function pg_temp.l(camp int, nome text, conj int, anun int, custo numeric) returns jsonb language sql as $$
  select jsonb_build_object('dia', '2026-12-10', 'custo', custo, 'impressoes', 10, 'cliques', 1,
    'campanha', jsonb_build_object('id', pg_temp.id(camp), 'nome', nome), 'conjunto', jsonb_build_object('id', pg_temp.id(conj), 'nome', 'Público amplo'),
    'anuncio', jsonb_build_object('id', pg_temp.id(anun), 'nome', 'Anúncio')) $$;
create function pg_temp.linha(p_por text, k text) returns jsonb language sql as $$
  select l from jsonb_array_elements(public.journey_breakdown(pg_temp.ta(), '2026-12-01', '2026-12-31', p_por, 'todos', 'ultimo', 'todas') -> 'linhas') l
   where l ->> 'chave' = k $$;

insert into public.ad_accounts (tenant_id, platform, account_id, account_name, currency, timezone) values
  (pg_temp.ta(), 'meta', '1000000001', 'Conta Exemplo', 'BRL', 'America/Sao_Paulo'), (pg_temp.ta(), 'meta', '1000000002', 'Conta em dólar', 'USD', 'America/Sao_Paulo');
select public.journey_spend_save(pg_temp.ta(), 'meta', '1000000001', '2026-12-10', '2026-12-10', jsonb_build_array(
  pg_temp.l(1, 'Campanha Exemplo', 21, 31, 60), pg_temp.l(1, 'Campanha Exemplo', 22, 32, 30), pg_temp.l(2, 'Outra', 23, 33, 10)));
select public.journey_spend_save(pg_temp.ta(), 'meta', '1000000002', '2026-12-10', '2026-12-10', jsonb_build_array(pg_temp.l(8, 'Dólar', 28, 38, 99)));

insert into public.journey_pages (tenant_id, host, path, funnel) values
  (pg_temp.ta(), 'loja-exemplo.com.br', '/comprar', 'loja'), (pg_temp.ta(), 'loja-exemplo.com.br', '/grupo-vip', 'vip');
insert into public.journey_visitors (id, tenant_id, visitor_key) values (pg_temp.i(201), pg_temp.ta(), '7k3f2000000000000000000201');
insert into public.journey_visits (id, tenant_id, visitor_id, visit_key, started_at, surface, landing_host, landing_path, kind, channel, campaign, adset, ad_id, did, pages, origin)
select pg_temp.i(300 + v), pg_temp.ta(), pg_temp.i(201), lpad(v::text, 26, '0'), '2026-12-10 12:00-03', 'site', 'loja-exemplo.com.br', pagina, 'pago', 'Meta',
       campanha, conjunto, anuncio, '{pagina}', array['loja-exemplo.com.br' || pagina], 'etiqueta'
  from (values
  (1, '/grupo-vip', 'texto-do-link', pg_temp.id(21), null),
  (2, '/comprar', 'texto-do-link', null, pg_temp.id(32)),
  (3, '/comprar', null, pg_temp.id(22), null),
  (4, '/comprar', 'texto-do-link', 'Público amplo', null),
  (5, '/comprar', 'outro-texto', pg_temp.id(28), null),
  (6, '/grupo-vip', 'Outra', pg_temp.id(23), pg_temp.id(31)),
  (7, '/comprar', null, 'Público amplo', null),
  (8, '/comprar', 'texto-do-link', pg_temp.id(21), '7891234567890'),
  (9, '/comprar', 'Outra', pg_temp.id(28), null)) as x(v, pagina, campanha, conjunto, anuncio);
-- A loja já media antes do período: sem isso, o gasto não se reparte entre as visitas.
insert into public.journey_visits (id, tenant_id, visitor_id, visit_key, started_at, surface, landing_host, landing_path, kind, did, pages, origin)
values (pg_temp.i(310), pg_temp.ta(), pg_temp.i(201), lpad('10', 26, '0'), '2026-11-30 12:00-03', 'site', 'loja-exemplo.com.br', '/comprar', 'direto', '{pagina}', '{loja-exemplo.com.br/comprar}', 'etiqueta');

insert into public.orders (id, tenant_id, phone, value, created_at, source)
select pg_temp.i(400 + v), pg_temp.ta(), '', 100 * v, '2026-12-11 12:00-03', 'bling' from generate_series(1, 3) as v;
insert into public.journey_sales (id, tenant_id, order_id, bling_order_id, status, sold_at, value)
select pg_temp.i(500 + v), pg_temp.ta(), pg_temp.i(400 + v), v, 'paga', '2026-12-11 12:00-03', 100 * v from generate_series(1, 3) as v;
insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty, kind, channel, campaign, adset, ad_id)
select pg_temp.ta(), pg_temp.i(500 + v), 'ultimo', 'visita', 'telefone', 'pago', 'Meta', 'texto-do-link', conjunto, anuncio
  from (values (1, pg_temp.id(21), null), (2, pg_temp.id(22), '7891234567890'), (3, 'Público amplo', null)) as x(v, conjunto, anuncio);

-- 2) A campanha pelo número.
do $$
begin
  perform pg_temp.igual('pelo conjunto', public.journey_ad_match(pg_temp.ta(), pg_temp.id(21), 'texto-do-link'), 'Campanha Exemplo');
  perform pg_temp.igual('sem texto', public.journey_ad_match(pg_temp.ta(), pg_temp.id(22), null), 'Campanha Exemplo');
  perform pg_temp.igual('o anúncio continua valendo', public.journey_ad_match(pg_temp.ta(), pg_temp.id(33), 'texto-do-link'), 'Outra');
  perform pg_temp.igual('número desconhecido cai no texto', public.journey_ad_match(pg_temp.ta(), pg_temp.id(99), 'outra'), 'Outra');
  perform pg_temp.igual('número de campanha não é de conjunto', public.journey_ad_match(pg_temp.ta(), pg_temp.id(1), null), null::text);
  perform pg_temp.igual('conjunto de conta fora da soma', public.journey_ad_match(pg_temp.ta(), pg_temp.id(28), 'outra'), null::text);
  perform pg_temp.igual('conjunto de outra loja', public.journey_ad_match(pg_temp.tb(), pg_temp.id(21), 'texto-do-link'), null::text);
end $$;

-- 3) Muitos pares de uma vez: decide o primeiro número conhecido, e par repetido volta uma vez.
create function pg_temp.par(p_loja uuid, n text, x text) returns text[] language sql as $$
  select array[count(*)::text, min(m.numero), min(m.campanha)] from public.journey_rel_match(p_loja, array[n, n, ''], array[x, x, 'nenhuma']) m where m.numeros = n and m.texto = x $$;
do $$
declare
  desconhecido text := '7891234567890';
begin
  perform pg_temp.igual('anúncio desconhecido, conjunto conhecido', pg_temp.par(pg_temp.ta(), desconhecido || '|' || pg_temp.id(21), 'outra'), array['1', pg_temp.id(21), 'Campanha Exemplo']);
  perform pg_temp.igual('os dois conhecidos: o anúncio', pg_temp.par(pg_temp.ta(), pg_temp.id(33) || '|' || pg_temp.id(21), 'x'), array['1', pg_temp.id(33), 'Outra']);
  perform pg_temp.igual('nenhum conhecido: o texto', pg_temp.par(pg_temp.ta(), desconhecido || '|' || pg_temp.id(99), 'outra'), array['1', '', 'Outra']);
  perform pg_temp.igual('só o texto', pg_temp.par(pg_temp.ta(), '', 'OUTRA '), array['1', '', 'Outra']);
  perform pg_temp.igual('conta fora da soma', pg_temp.par(pg_temp.ta(), pg_temp.id(28), 'outra'), array['1', pg_temp.id(28), null]);
  perform pg_temp.igual('nada casa', pg_temp.par(pg_temp.ta(), desconhecido, ''), array['1', '', null]);
  perform pg_temp.igual('outra loja', pg_temp.par(pg_temp.tb(), pg_temp.id(33) || '|' || pg_temp.id(21), 'outra'), array['1', '', null]);
  perform pg_temp.igual('sem par', (select count(*) from public.journey_rel_match(pg_temp.ta(), null, null)), 0::bigint);
end $$;

-- 4) O relatório: 90 reais em cinco visitas (1, 2, 3, 6 e 8: na 6, o anúncio ganha do conjunto e do texto; na 8, ele é desconhecido).
do $$
declare
  l jsonb := pg_temp.linha('campanha', 'campanha exemplo');
begin
  perform pg_temp.igual('campanha', array[l ->> 'nome', l ->> 'visitas', l ->> 'gasto', l ->> 'pedidos', l ->> 'vendido'],
    array['Campanha Exemplo', '5', '90.00', '2', '300.00']);
  l := pg_temp.linha('campanha', 'texto-do-link');
  perform pg_temp.igual('conjunto em texto não casa', array[l ->> 'visitas', l ->> 'gasto', l ->> 'pedidos'], array['1', null, '1']);
  l := pg_temp.linha('campanha', 'outro-texto');
  perform pg_temp.igual('conta fora da soma não dá gasto', array[l ->> 'visitas', l ->> 'gasto'], array['1', null]);
  l := pg_temp.linha('campanha', 'outra');
  perform pg_temp.igual('o texto de conta fora da soma não leva o gasto da campanha de mesmo nome', array[l ->> 'visitas', l ->> 'gasto'], array['1', '10.00']);
  perform pg_temp.igual('gasto do funil', (public.journey_report(pg_temp.ta(), '2026-12-01', '2026-12-31', 'vip', array['visita', 'pago'], 'ultimo', 'todas')
    #>> '{doFunil,gasto}')::numeric, 36.00);
  perform pg_temp.igual('gasto da página de entrada', pg_temp.linha('pagina', 'loja-exemplo.com.br/comprar') ->> 'gasto', '54.00');
end $$;

rollback;
select 'ok' as r;
