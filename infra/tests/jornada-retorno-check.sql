-- Conferência da chave `anuncios` de journey_report (migração *_jornada_retorno_por_rede.sql): o gasto, a venda, a visita e a
-- conta de cada rede de anúncio. O gate de drift não vê corpo de função.
--
-- Tudo entre begin e rollback, em lojas falsas (ids 30a71000-…). Dado inventado. As datas são contadas de hoje, porque a
-- regra da conta em dia olha o relógio. Cada bloco levanta 'FALHOU: …' e o script para ali; sem erro, `r` = 'ok'.

begin;

create function pg_temp.i(n int) returns uuid language sql immutable as
  $$ select ('30a71000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.hoje() returns date language sql stable as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;
-- O começo do dia de n dias atrás, em São Paulo.
create function pg_temp.dia(n int) returns timestamptz language sql stable as
  $$ select (pg_temp.hoje() - n)::timestamp at time zone 'America/Sao_Paulo' $$;
create function pg_temp.igual(o text, veio anyelement, quero anyelement) returns void language plpgsql as $$
begin
  if veio is distinct from quero then raise exception 'FALHOU: %: veio %, esperado %', o, veio, quero; end if;
end $$;
-- Do dia `de` ao dia `ate`, em dias atrás.
create function pg_temp.redes(loja int, de int default 9, ate int default 0, credito text default 'ultimo', compras text default 'todas',
                              funil text default 'todos') returns jsonb language sql as
  $$ select public.journey_report(pg_temp.i(loja), pg_temp.hoje() - de, pg_temp.hoje() - ate, funil,
                                  array['visita', 'interesse', 'contato', 'pedido', 'pago'], credito, compras) -> 'anuncios' $$;
create function pg_temp.rede(conta boolean, gasto numeric, vendido numeric, pedidos int, visitas int) returns jsonb language sql as
  $$ select jsonb_build_object('conta', conta, 'gasto', gasto, 'vendido', vendido, 'pedidos', pedidos, 'visitas', visitas) $$;

insert into public.organizations (id, tenant_id, name, slug)
  select pg_temp.i(n), pg_temp.i(n), 'Loja Exemplo ' || n, 'check-retorno-30a71-' || n from generate_series(1, 3) n;
insert into public.journey_visitors (id, tenant_id, visitor_key)
  select pg_temp.i(100 + n), pg_temp.i(n), lpad(n::text, 26, '0') from generate_series(1, 3) n;

-- Loja 1: uma visita paga de cada canal, há 5 dias.
insert into public.journey_visits (id, tenant_id, visitor_id, visit_key, started_at, surface, landing_host, landing_path, kind, channel, origin)
select pg_temp.i(1000 + n), pg_temp.i(loja), pg_temp.i(100 + loja), lpad((1000 + n)::text, 26, '0'), em, 'site', 'loja-exemplo.com.br', '/', tipo, canal, origem
  from (values
    (1, 1, 'pago', 'Google', pg_temp.dia(5), 'etiqueta'), (2, 1, 'pago', 'YouTube', pg_temp.dia(5), 'servidor'),
    (3, 1, 'pago', 'Meta', pg_temp.dia(5), 'etiqueta'), (4, 1, 'pago', 'Instagram', pg_temp.dia(5), 'etiqueta'),
    (5, 1, 'pago', 'Facebook', pg_temp.dia(5), 'etiqueta'), (6, 1, 'pago', 'Threads', pg_temp.dia(5), 'etiqueta'),
    (7, 1, 'pago', 'TikTok', pg_temp.dia(5), 'etiqueta'), (8, 1, 'pago', 'fonte da loja', pg_temp.dia(5), 'etiqueta'),
    (9, 1, 'pago', null, pg_temp.dia(5), 'etiqueta'), (16, 1, 'pago', 'WhatsApp', pg_temp.dia(5), 'etiqueta'),
    -- Não contam: a orgânica, a do grupo e a de antes da medição.
    (10, 1, 'organico', 'Google', pg_temp.dia(5), 'etiqueta'), (17, 1, 'grupo', 'WhatsApp', pg_temp.dia(5), 'etiqueta'),
    (11, 1, 'pago', 'Google', pg_temp.dia(5), 'retroativo'),
    -- As pontas do período de 9 a 2 dias atrás: a 12 e a 13 ficam de fora, a 14 entra (o último dia conta inteiro).
    (12, 1, 'pago', 'Google', pg_temp.dia(9) - interval '1 second', 'etiqueta'), (13, 1, 'pago', 'Meta', pg_temp.dia(1), 'etiqueta'),
    (14, 1, 'pago', 'Meta', pg_temp.dia(1) - interval '1 second', 'etiqueta'),
    (15, 2, 'pago', 'Google', pg_temp.dia(5), 'etiqueta')
  ) as x(n, loja, tipo, canal, em, origem);

-- Pedidos: o 5 é pago e sem origem, o 6 é de antes do período e o 7 é da loja 2. A venda 8 está em aberto: é pedido, e não
-- venda.
insert into public.orders (id, tenant_id, phone, value, created_at, source)
select pg_temp.i(2000 + n), pg_temp.i(loja), '', valor, pg_temp.dia(em), 'manual'
  from (values (1, 1, 100.10, 5), (2, 1, 20.02, 5), (3, 1, 3.03, 5), (4, 1, 400, 5), (5, 1, 50, 5), (6, 1, 6000, 12), (7, 2, 7777, 5)) as x(n, loja, valor, em);
insert into public.journey_sales (id, tenant_id, order_id, yampi_order_id, status, sold_at, value, first_purchase)
select pg_temp.i(3000 + n), pg_temp.i(case n when 7 then 2 else 1 end), case when n <= 7 then pg_temp.i(2000 + n) end, 'y' || n,
       case when n <= 7 then 'paga' else 'aberta' end, pg_temp.dia(5), 9, n % 2 = 1
  from generate_series(1, 8) n;
insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty, kind, channel)
select pg_temp.i(case n when 7 then 2 else 1 end), pg_temp.i(3000 + n), modelo, 'visita', 'telefone', tipo, canal
  from (values
    (1, 'ultimo', 'pago', 'Google'), (1, 'primeiro', 'pago', 'Threads'),
    (2, 'ultimo', 'pago', 'Instagram'), (2, 'primeiro', 'pago', 'Instagram'),
    (3, 'ultimo', 'pago', 'Kwai'), (3, 'primeiro', 'pago', 'Kwai'),
    (4, 'ultimo', 'organico', 'Instagram'), (4, 'primeiro', 'organico', 'Instagram'),
    (6, 'ultimo', 'pago', 'Google'), (6, 'primeiro', 'pago', 'Google'),  -- de antes do período
    (7, 'ultimo', 'pago', 'Google'), (7, 'primeiro', 'pago', 'Google'),  -- da loja 2
    (8, 'ultimo', 'pago', 'Facebook'), (8, 'primeiro', 'pago', 'Facebook')  -- em aberto
  ) as x(n, modelo, tipo, canal);

-- 1) Sem conta: `conta` nula nas três, e o gasto lançado à mão não é de rede nenhuma.
insert into public.ad_spend (tenant_id, utm_campaign, starts_on, ends_on, amount)
  values (pg_temp.i(1), 'Campanha', pg_temp.hoje() - 5, pg_temp.hoje() - 5, 40);
do $$
declare
  v jsonb := pg_temp.redes(1, 9, 2);
begin
  perform pg_temp.igual('google', v -> 'google', pg_temp.rede(null, 0, 100.10, 1, 2));
  perform pg_temp.igual('meta', v -> 'meta', pg_temp.rede(null, 0, 20.02, 2, 6));
  perform pg_temp.igual('outra', v -> 'outra', pg_temp.rede(null, 0, 3.03, 1, 3));
  perform pg_temp.igual('só três redes', (select count(*) from jsonb_object_keys(v)), 3::bigint);
  perform pg_temp.igual('o último dia entra inteiro', pg_temp.redes(1, 9, 1) #> '{meta,visitas}', '7'::jsonb);
  perform pg_temp.igual('o crédito da primeira visita', array[pg_temp.redes(1, 9, 2, 'primeiro') #>> '{google,pedidos}',
    pg_temp.redes(1, 9, 2, 'primeiro') #>> '{meta,vendido}'], array['0', '120.12']);
  perform pg_temp.igual('só primeira compra', array[pg_temp.redes(1, 9, 2, compras => 'primeira') #>> '{google,pedidos}',
    pg_temp.redes(1, 9, 2, compras => 'primeira') #>> '{meta,pedidos}'], array['1', '0']);
  perform pg_temp.igual('é da loja toda em qualquer funil', pg_temp.redes(1, 9, 2, funil => 'vip'), v);
  perform pg_temp.igual('a outra loja só vê o dela', pg_temp.redes(2) -> 'google', pg_temp.rede(null, 0, 7777, 1, 1));
  perform pg_temp.igual('loja sem nada', pg_temp.redes(3), jsonb_build_object('google', pg_temp.rede(null, 0, 0, 0, 0),
    'meta', pg_temp.rede(null, 0, 0, 0, 0), 'outra', pg_temp.rede(null, 0, 0, 0, 0)));
end $$;

-- 2) O gasto de cada conta vai para a rede dela, com o imposto; o das duas mais o lançado à mão é o `gasto` de cima.
insert into public.ad_accounts (tenant_id, platform, account_id, currency, timezone, tax_pct, last_sync_at) values
  (pg_temp.i(1), 'google', 'g1', 'BRL', 'America/Sao_Paulo', null, now()), (pg_temp.i(1), 'meta', 'm1', 'BRL', 'America/Sao_Paulo', 10, now()),
  (pg_temp.i(2), 'meta', 'm2', 'BRL', 'America/Sao_Paulo', null, now());
insert into public.ad_entities (tenant_id, platform, kind, external_id, account_id, name) values
  (pg_temp.i(1), 'google', 'campanha', 'cg', 'g1', 'Do Google'), (pg_temp.i(1), 'meta', 'campanha', 'cm', 'm1', 'Da Meta'),
  (pg_temp.i(2), 'meta', 'campanha', 'cm', 'm2', 'Da Meta');
insert into public.ad_spend_daily (tenant_id, platform, account_id, day, campaign_id, adset_id, ad_id, cost) values
  (pg_temp.i(1), 'google', 'g1', pg_temp.hoje() - 5, 'cg', '', '', 300), (pg_temp.i(1), 'meta', 'm1', pg_temp.hoje() - 5, 'cm', '', '', 50),
  (pg_temp.i(2), 'meta', 'm2', pg_temp.hoje() - 5, 'cm', '', '', 9000);
do $$
declare
  v jsonb := pg_temp.redes(1, 9, 2);
begin
  perform pg_temp.igual('gasto de cada rede', array[v #>> '{google,gasto}', v #>> '{meta,gasto}', v #>> '{outra,gasto}']::numeric[], array[300, 55, 0]::numeric[]);
  perform pg_temp.igual('contas em dia', array[v #>> '{google,conta}', v #>> '{meta,conta}', v #>> '{outra,conta}'], array['true', 'true', null]);
  perform pg_temp.igual('e o total', (public.journey_report(pg_temp.i(1), pg_temp.hoje() - 9, pg_temp.hoje() - 2, 'todos',
    array['visita', 'interesse', 'contato', 'pedido', 'pago'], 'ultimo', 'todas') ->> 'gasto')::numeric, 395::numeric);
end $$;

-- 3) Quando a conta está em dia.
create function pg_temp.lida(em timestamptz, de int default 9, ate int default 0) returns text language plpgsql as $$
begin
  update public.ad_accounts set last_sync_at = em where tenant_id = pg_temp.i(1) and platform = 'meta';
  return coalesce(pg_temp.redes(1, de, ate) #>> '{meta,conta}', 'nula');
end $$;
do $$
begin
  perform pg_temp.igual('ainda não foi lida', pg_temp.lida(null), 'false');
  perform pg_temp.igual('período até hoje, lida há menos de 2 dias', pg_temp.lida(now() - interval '47 hours'), 'true');
  perform pg_temp.igual('período até hoje, parada há mais de 2 dias', pg_temp.lida(now() - interval '49 hours'), 'false');
  perform pg_temp.igual('período que já acabou, lida depois dele', pg_temp.lida(pg_temp.dia(20), 30, 21), 'true');
  perform pg_temp.igual('período que já acabou, parada antes do fim', pg_temp.lida(pg_temp.dia(20) - interval '1 second', 30, 21), 'false');
  perform pg_temp.lida(now());
  update public.ad_accounts set included = false where tenant_id = pg_temp.i(1) and platform = 'meta';
  perform pg_temp.igual('fora da soma', pg_temp.redes(1) -> 'meta', pg_temp.rede(false, 0, 20.02, 2, 7));
  -- A conta que a loja trocou continua na tabela: a nova, em dia, basta.
  insert into public.ad_accounts (tenant_id, platform, account_id, currency, timezone, last_sync_at) values (pg_temp.i(1), 'meta', 'm9', 'BRL', 'America/Bahia', now());
  perform pg_temp.igual('trocou de conta', pg_temp.redes(1) #>> '{meta,conta}', 'true');
  update public.ad_accounts set currency = 'USD' where tenant_id = pg_temp.i(1) and account_id = 'm9';
  perform pg_temp.igual('conta em outra moeda', pg_temp.redes(1) #>> '{meta,conta}', 'false');
  perform pg_temp.igual('a do Google não muda junto', pg_temp.redes(1) #>> '{google,conta}', 'true');
end $$;

rollback;
select 'ok' as r;
