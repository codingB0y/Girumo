-- Conferência da tela Palavras (migração 20261225210000_jornada_palavras.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-palavras-check.sql
--
-- Existe porque o gate de drift não vê ACL nem corpo de função. Tudo o que escreve fica entre begin e rollback, em duas
-- lojas falsas (ids c0a40000-…). Cada bloco levanta 'FALHOU: …' e o script para ali. Dado inventado. Sem erro, a última
-- linha traz `r` = 'ok'.

begin;

create function pg_temp.ta() returns uuid language sql immutable as $$ select 'c0a40000-0000-4000-8000-00000000000a'::uuid $$;
create function pg_temp.tb() returns uuid language sql immutable as $$ select 'c0a40000-0000-4000-8000-00000000000b'::uuid $$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$ select ('c0a40000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.igual(o_que text, veio anyelement, esperado anyelement) returns void language plpgsql as $$
begin
  if veio is distinct from esperado then raise exception 'FALHOU: %: veio %, esperado %', o_que, veio, esperado; end if;
end $$;
create function pg_temp.palavras(p_tenant uuid, p_limite int default 500) returns jsonb language sql as $$
  select public.journey_words(p_tenant, '2026-12-01', '2026-12-23', 'ultimo', 'todas', p_limite) $$;

-- 1) Privilégio e a chave da palavra (o mesmo resultado de `chaveDaPalavra`).
do $$
declare
  f text;
  papel text;
begin
  foreach f in array array['public.journey_word_key(text)', 'public.journey_words(uuid, date, date, text, text, integer)'] loop
    foreach papel in array array['anon', 'authenticated'] loop
      perform pg_temp.igual(f || ' para ' || papel, has_function_privilege(papel, f, 'execute'), false);
    end loop;
    perform pg_temp.igual(f || ' para service_role', has_function_privilege('service_role', f, 'execute'), true);
  end loop;
  perform pg_temp.igual('acento, +, aspas e colchetes', public.journey_word_key(E'  +CALÇA   "[Jeans]" “Ção”\u00a0x\u2007y\u202fz\ufeff'), 'calca jeans cao x y z');
  perform pg_temp.igual('só sinal', public.journey_word_key(' + "" [] '), null::text);
  perform pg_temp.igual('nulo', public.journey_word_key(null), null::text);
end $$;

-- 2) Cenário. Loja A: conta em reais com 10% de imposto (campanha 1, e a 2 sem palavra), conta em dólar (campanha 8) e
--    conta que a loja desligou (campanha 9). Loja B: a mesma palavra, para provar que nada atravessa.
insert into public.organizations (id, tenant_id, name, slug) values
  (pg_temp.ta(), pg_temp.ta(), 'Loja Exemplo A', 'check-jornada-c0a4-ta'),
  (pg_temp.tb(), pg_temp.tb(), 'Loja Exemplo B', 'check-jornada-c0a4-tb');
insert into public.ad_accounts (tenant_id, platform, account_id, account_name, currency, timezone, tax_pct, included, last_sync_at) values
  (pg_temp.ta(), 'google', '1', 'Conta Exemplo', 'BRL', 'America/Sao_Paulo', 10, true, '2026-12-23 12:00-03'),
  (pg_temp.ta(), 'google', '2', 'Conta em dólar', 'USD', 'America/Sao_Paulo', null, true, '2026-12-23 12:00-03'),
  (pg_temp.ta(), 'google', '3', 'Conta desligada', 'BRL', 'America/Sao_Paulo', null, false, '2026-12-23 12:00-03'),
  (pg_temp.tb(), 'google', '1', 'Outra loja', 'BRL', 'America/Sao_Paulo', null, true, '2026-12-23 12:00-03');
insert into public.ad_entities (tenant_id, platform, kind, external_id, account_id, name) values
  (pg_temp.ta(), 'google', 'campanha', '101', '1', 'Campanha Um'), (pg_temp.ta(), 'google', 'campanha', '102', '1', 'Campanha Dois'),
  (pg_temp.ta(), 'google', 'campanha', '108', '2', 'Dólar'), (pg_temp.ta(), 'google', 'campanha', '109', '3', 'Desligada'),
  (pg_temp.tb(), 'google', 'campanha', '101', '1', 'Campanha da B');
-- A campanha 1 perde 40% das buscas no dia de 100 impressões e 10% no de 300: a média ponderada é 17,5.
insert into public.ad_spend_daily (tenant_id, platform, day, campaign_id, account_id, cost, impressions, lost_budget) values
  (pg_temp.ta(), 'google', '2026-12-09', '101', '1', 60, 100, 40), (pg_temp.ta(), 'google', '2026-12-10', '101', '1', 40, 300, 10),
  (pg_temp.ta(), 'google', '2026-12-10', '102', '1', 50, 10, null), (pg_temp.ta(), 'google', '2026-12-10', '108', '2', 999, 10, null),
  (pg_temp.ta(), 'google', '2026-12-10', '109', '3', 999, 10, null), (pg_temp.tb(), 'google', '2026-12-10', '101', '1', 7, 10, null);
insert into public.ad_keywords_daily (tenant_id, day, campaign_id, adset_id, keyword, match_type, cost, clicks) values
  (pg_temp.ta(), '2026-12-09', '101', 'g1', 'calça jeans', 'BROAD', 60, 6), (pg_temp.ta(), '2026-12-10', '101', 'g1', 'Calca Jeans', 'EXACT', 30, 3),
  (pg_temp.ta(), '2026-12-10', '101', 'g1', '"saia"', 'PHRASE', 10, 1), (pg_temp.ta(), '2026-12-10', '108', 'g8', 'calça jeans', 'BROAD', 999, 9),
  (pg_temp.ta(), '2026-12-10', '109', 'g9', 'calça jeans', 'BROAD', 999, 9), (pg_temp.tb(), '2026-12-10', '101', 'g1', 'calça jeans', 'BROAD', 7, 7);

insert into public.journey_visitors (id, tenant_id, visitor_key) values
  (pg_temp.i(201), pg_temp.ta(), '7k3f4000000000000000000201'), (pg_temp.i(202), pg_temp.ta(), '7k3f4000000000000000000202');
insert into public.journey_people (id, tenant_id) values (pg_temp.i(211), pg_temp.ta()), (pg_temp.i(212), pg_temp.ta());
insert into public.journey_keys (tenant_id, person_id, kind, value, source) values
  (pg_temp.ta(), pg_temp.i(211), 'email', repeat('a', 64), 'formulario'), (pg_temp.ta(), pg_temp.i(212), 'email', repeat('b', 64), 'formulario');
insert into public.journey_visits (id, tenant_id, visitor_id, person_id, visit_key, started_at, surface, landing_host, landing_path, kind, channel, keyword, origin)
values
  (pg_temp.i(301), pg_temp.ta(), pg_temp.i(201), pg_temp.i(211), lpad('1', 26, '0'), '2026-12-10 12:00-03', 'site', 'www.loja-exemplo.com.br', '/comprar', 'pago', 'Google', 'CALÇA JEANS', 'etiqueta'),
  (pg_temp.i(302), pg_temp.ta(), pg_temp.i(202), pg_temp.i(212), lpad('2', 26, '0'), '2026-12-11 12:00-03', 'site', 'www.loja-exemplo.com.br', '/calcas', 'organico', 'Google', null, 'etiqueta');

insert into public.orders (id, tenant_id, phone, value, created_at, source)
select pg_temp.i(400 + v), pg_temp.ta(), '', 100 * v, '2026-12-11 15:00-03', 'bling' from generate_series(1, 3) as v;
insert into public.journey_sales (id, tenant_id, order_id, bling_order_id, status, sold_at, value)
select pg_temp.i(500 + v), pg_temp.ta(), pg_temp.i(400 + v), v, 'paga', '2026-12-11 15:00-03', 100 * v from generate_series(1, 3) as v;
insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty, kind, channel, keyword, landing) values
  (pg_temp.ta(), pg_temp.i(501), 'ultimo', 'visita', 'telefone', 'pago', 'Google', 'calca  jeans', 'www.loja-exemplo.com.br/comprar'),
  (pg_temp.ta(), pg_temp.i(502), 'ultimo', 'visita', 'telefone', 'pago', 'Google', null, null),
  (pg_temp.ta(), pg_temp.i(503), 'ultimo', 'visita', 'telefone', 'organico', 'Google', null, 'www.loja-exemplo.com.br/calcas');

-- A busca de graça: dentro dos 28 dias antes da venda (13/11 a 10/12), no próprio dia e antes da janela (não contam).
insert into public.organic_queries_daily (tenant_id, day, page, query, impressions, clicks, position) values
  (pg_temp.ta(), '2026-11-13', 'loja-exemplo.com.br/calcas', 'calça jeans', 10, 2, 2), (pg_temp.ta(), '2026-11-12', 'loja-exemplo.com.br/calcas', 'velha', 10, 99, 1),
  (pg_temp.ta(), '2026-12-10', 'loja-exemplo.com.br/calcas', 'Calca jeans', 30, 1, 4), (pg_temp.ta(), '2026-12-10', 'loja-exemplo.com.br/calcas', '', 5, 1, null),
  (pg_temp.ta(), '2026-12-11', 'loja-exemplo.com.br/calcas', 'no dia', 1, 50, 1), (pg_temp.tb(), '2026-12-10', 'loja-exemplo.com.br/calcas', 'da outra', 10, 10, 1);

-- 3) O que a função devolve.
do $$
declare
  r jsonb := pg_temp.palavras(pg_temp.ta());
  p jsonb;
  g jsonb;
begin
  -- 150 da conta em reais, mais 10%: nem o dólar nem a desligada.
  perform pg_temp.igual('gasto do Google', (r ->> 'gastoGoogle')::numeric, 165.0000);
  perform pg_temp.igual('o mesmo do funil', (r ->> 'gastoGoogle')::numeric,
    (public.journey_report(pg_temp.ta(), '2026-12-01', '2026-12-23', 'todos', array['visita'], 'ultimo', 'todas') ->> 'gasto')::numeric);
  perform pg_temp.igual('custo das palavras', round((r ->> 'custoPalavras')::numeric, 4), 110.0000);
  perform pg_temp.igual('palavras compradas', jsonb_array_length(r -> 'pagas'), 2);
  p := r -> 'pagas' -> 0;
  perform pg_temp.igual('a mesma palavra nos três lados', array[p ->> 'chave', p ->> 'nome', round((p ->> 'custo')::numeric, 2)::text,
    p ->> 'cliques', p ->> 'contatos', p ->> 'pedidos', p ->> 'pagos', round((p ->> 'vendido')::numeric)::text, p ->> 'pagina'],
    array['calca jeans', 'calça jeans', '99.00', '9', '1', '1', '1', '100', '/comprar']);
  perform pg_temp.igual('perda por verba, ponderada', round((p ->> 'perdido')::numeric, 2), 17.50);
  -- Posição ponderada pelas impressões: (10*2 + 30*4) / 40.
  perform pg_temp.igual('posição de graça da palavra comprada', round((p ->> 'posicaoDeGraca')::numeric, 2), 4.00);
  perform pg_temp.igual('busca paga', array[r #>> '{resumoPago,pedidos}', r #>> '{resumoPago,semPalavra}', round((r #>> '{resumoPago,vendido}')::numeric)::text],
    array['2', '1', '300']);
  perform pg_temp.igual('busca de graça', array[r #>> '{resumoGraca,pedidos}', round((r #>> '{resumoGraca,vendido}')::numeric)::text], array['1', '300']);
  g := r -> 'grupos' -> 0;
  perform pg_temp.igual('um grupo', jsonb_array_length(r -> 'grupos'), 1);
  perform pg_temp.igual('página e dia da venda', array[g ->> 'pagina', g ->> 'dia', g ->> 'contatos'],
    array['loja-exemplo.com.br/calcas', '2026-12-11', '1']);
  perform pg_temp.igual('os 28 dias antes: sem o dia, sem o anterior à janela e sem a outra loja',
    (select string_agg((c ->> 'consulta') || '=' || (c ->> 'cliques'), ',' order by c ->> 'consulta')
       from jsonb_array_elements(g -> 'consultas') c), '=1,calca jeans=3');
  perform pg_temp.igual('lida até', r ->> 'buscaLidaAte', '2026-12-11');
  perform pg_temp.igual('há 30 dias: os dias 12 e 13/11', round((r #>> '{posicao,antes}')::numeric, 2), 1.50);

  perform pg_temp.igual('teto: as demais', array[jsonb_array_length(pg_temp.palavras(pg_temp.ta(), 1) -> 'pagas')::text,
    pg_temp.palavras(pg_temp.ta(), 1) #>> '{demais,palavras}', round((pg_temp.palavras(pg_temp.ta(), 1) #>> '{demais,custo}')::numeric, 2)::text],
    array['1', '1', '11.00']);

  -- Venda de graça sem página de entrada guardada não some.
  update public.journey_sale_credits set landing = null where sale_id = pg_temp.i(503);
  r := pg_temp.palavras(pg_temp.ta());
  perform pg_temp.igual('sem página: o grupo sem consultas', (select round((x ->> 'vendido')::numeric)::text || ':' || jsonb_array_length(x -> 'consultas')
    from jsonb_array_elements(r -> 'grupos') x where x ->> 'pagina' = '' and (x ->> 'pedidos')::int = 1), '300:0');

  r := pg_temp.palavras(pg_temp.tb());
  perform pg_temp.igual('a outra loja só vê o dela', array[round((r ->> 'gastoGoogle')::numeric, 4)::text, r #>> '{resumoPago,pedidos}', jsonb_array_length(r -> 'grupos')::text,
    r -> 'pagas' -> 0 ->> 'contatos'], array['7.0000', '0', '0', '0']);
end $$;

-- 4) Parâmetro errado não passa.
do $$
begin
  begin
    perform public.journey_words(pg_temp.ta(), '2025-01-01', '2026-12-31', 'ultimo', 'todas', 500);
    raise exception 'FALHOU: período de mais de 400 dias passou';
  exception when sqlstate '22023' then null;
  end;
end $$;

rollback;
select 'ok' as r;
