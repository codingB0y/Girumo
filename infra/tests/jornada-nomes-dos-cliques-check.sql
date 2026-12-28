-- Conferência dos nomes que os cliques do Google provam (migração 20261228160000_jornada_nomes_dos_cliques.sql), nos DOIS bancos,
-- depois de aplicar. Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-nomes-dos-cliques-check.sql
--
-- Existe porque o gate de drift não vê corpo de função nem permissão. Tudo o que escreve fica entre begin e rollback, em duas lojas
-- falsas (ids c1a70000-…). Cada bloco levanta 'FALHOU: …' e o script para ali. Dado inventado. Sem erro, a última linha traz `r` = 'ok'.

begin;

do $$
declare
  v_ruins text;
begin
  select string_agg(x.f, ', ') into v_ruins from unnest(array['journey_click_names(uuid)', 'journey_spend_pick(uuid, text, text, text)', 'journey_rel_visit_cost(uuid, date, date)']) as x(f)
   where to_regprocedure('public.' || x.f) is null;
  if v_ruins is not null then raise exception 'FALHOU: funções ausentes: %', v_ruins; end if;
  select string_agg(p.oid::regprocedure::text, ', ') into v_ruins from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname in ('journey_click_names', 'journey_spend_pick', 'journey_rel_visit_cost')
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
          or not has_function_privilege('service_role', p.oid, 'execute')
          or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)
          or (p.proconfig @> array['search_path=""']) is not true or p.prosecdef is distinct from (p.proname <> 'journey_rel_visit_cost'));
  if v_ruins is not null then raise exception 'FALHOU: privilégio, search_path ou security definer em %', v_ruins; end if;
  -- Espera a leitura do gasto e a escolha à mão, que mexem nas mesmas linhas.
  perform public.journey_click_names('c1a70000-0000-4000-8000-00000000000a');
  if not exists (
       select 1 from pg_locks l where l.pid = pg_backend_pid() and l.locktype = 'advisory' and l.granted
          and ((l.classid::bigint << 32) | l.objid::bigint) = hashtextextended('journey_spend:c1a70000-0000-4000-8000-00000000000a:google', 0)) then
    raise exception 'FALHOU: journey_click_names sem a trava do gasto do Google';
  end if;
end $$;

-- 1) Cenário. A loja A tem quatro campanhas no Google e duas na Meta, uma com o número da primeira do Google; a B, uma no Google com
-- esse mesmo número.
insert into public.organizations (id, tenant_id, name, slug) values
  ('c1a70000-0000-4000-8000-00000000000a', 'c1a70000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-jornada-c1a7-ta'),
  ('c1a70000-0000-4000-8000-00000000000b', 'c1a70000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-jornada-c1a7-tb');
create function pg_temp.ta() returns uuid language sql immutable as $$ select 'c1a70000-0000-4000-8000-00000000000a'::uuid $$;
create function pg_temp.tb() returns uuid language sql immutable as $$ select 'c1a70000-0000-4000-8000-00000000000b'::uuid $$;
create function pg_temp.hoje() returns date language sql stable as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;
create function pg_temp.igual(o_que text, veio anyelement, esperado anyelement) returns void language plpgsql as $$
begin
  if veio is distinct from esperado then raise exception 'FALHOU: %: veio %, esperado %', o_que, veio, esperado; end if;
end $$;
create function pg_temp.l(camp text, nome text, custo numeric) returns jsonb language sql as $$
  select jsonb_build_object('dia', pg_temp.hoje() - 1, 'custo', custo, 'impressoes', 10, 'cliques', 1, 'campanha', jsonb_build_object('id', camp, 'nome', nome)) $$;
insert into public.ad_accounts (tenant_id, platform, account_id, account_name, currency, timezone, last_sync_at) values
  (pg_temp.ta(), 'google', '1000000001', 'Conta Exemplo', 'BRL', 'America/Sao_Paulo', now()),
  (pg_temp.ta(), 'meta', '2000000001', 'Conta da Meta', 'BRL', 'America/Sao_Paulo', now()),
  (pg_temp.tb(), 'google', '1000000001', 'Conta da B', 'BRL', 'America/Sao_Paulo', now());
select public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', pg_temp.hoje() - 1, pg_temp.hoje() - 1, jsonb_build_array(
  pg_temp.l('11', 'Oferta · Pesquisa', 60), pg_temp.l('12', 'Vitrine', 40), pg_temp.l('13', 'Promo', 5), pg_temp.l('14', 'Marca', 1)));
select public.journey_spend_save(pg_temp.ta(), 'meta', '2000000001', pg_temp.hoje() - 1, pg_temp.hoje() - 1, jsonb_build_array(
  pg_temp.l('61', 'Campanha da Meta', 30), pg_temp.l('11', 'Outra da Meta', 2)));
select public.journey_spend_save(pg_temp.tb(), 'google', '1000000001', pg_temp.hoje() - 1, pg_temp.hoje() - 1, jsonb_build_array(pg_temp.l('11', 'Campanha da B', 9)));
insert into public.journey_visitors (id, tenant_id, visitor_key) values
  ('c1a70000-0000-4000-8000-000000000201', pg_temp.ta(), '7k3f2000000000000000000201'),
  ('c1a70000-0000-4000-8000-000000000202', pg_temp.tb(), '7k3f2000000000000000000202');
create temp sequence n_visita;

-- `quantos` visitas com o texto, `ha` dias atrás, cada uma com o gclid do clique que tiver o mesmo prefixo e número.
create function pg_temp.visitas(p_loja uuid, p_texto text, p_ha int, p_quantos int, p_prefixo text default null, p_canal text default 'Google', p_hora text default '12:00')
returns void language sql as $$
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, started_at, last_at, surface, landing_host, landing_path, kind, channel, campaign, gclid, did, pages, origin)
  select p_loja, case when p_loja = pg_temp.ta() then 'c1a70000-0000-4000-8000-000000000201' else 'c1a70000-0000-4000-8000-000000000202' end::uuid,
         lpad(nextval('n_visita')::text, 26, '0'), q.em, q.em, 'site', 'loja-exemplo.com.br', '/', 'pago', p_canal, p_texto, p_prefixo || n, '{pagina}', '{loja-exemplo.com.br/}', 'etiqueta'
    from generate_series(1, p_quantos) as n
    cross join lateral (select ((pg_temp.hoje() - p_ha) || ' ' || p_hora || '-03')::timestamptz as em) q $$;
create function pg_temp.cliques(p_loja uuid, p_campanha text, p_ha int, p_quantos int, p_prefixo text) returns void language sql as $$
  insert into public.google_click_keywords (tenant_id, gclid, day, campaign_id)
  select p_loja, p_prefixo || n, pg_temp.hoje() - p_ha, p_campanha from generate_series(1, p_quantos) as n $$;
-- O clique e a visita dele, no mesmo dia.
create function pg_temp.chegou(p_campanha text, p_texto text, p_ha int, p_quantos int, p_prefixo text) returns void language sql as $$
  select pg_temp.cliques(pg_temp.ta(), p_campanha, p_ha, p_quantos, p_prefixo), pg_temp.visitas(pg_temp.ta(), p_texto, p_ha, p_quantos, p_prefixo) $$;
-- As campanhas do Google da loja A em que o nome está, com um * quando veio dos cliques.
create function pg_temp.onde(p_texto text) returns text language sql as $$
  select string_agg(e.external_id || case when e.click_names @> array[p_texto] then '*' else '' end, ',' order by e.platform, e.external_id)
    from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.kind = 'campanha' and e.picks @> array[p_texto] $$;

-- 2) O texto dos cliques passa a ser da campanha, e o relatório junta o gasto com a visita e a venda dela.
select pg_temp.chegou('11', ' Oferta-Kits ', 2, 3, 'a');
insert into public.orders (id, tenant_id, phone, value, created_at, source) values ('c1a70000-0000-4000-8000-000000000401', pg_temp.ta(), '', 180, now() - interval '1 hour', 'bling');
insert into public.journey_sales (id, tenant_id, order_id, bling_order_id, status, sold_at, value)
values ('c1a70000-0000-4000-8000-000000000501', pg_temp.ta(), 'c1a70000-0000-4000-8000-000000000401', 1, 'paga', now() - interval '1 hour', 180);
insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty, kind, channel, campaign)
values (pg_temp.ta(), 'c1a70000-0000-4000-8000-000000000501', 'ultimo', 'visita', 'telefone', 'pago', 'Google', 'oferta-kits');
insert into public.ad_spend (tenant_id, utm_campaign, starts_on, ends_on, amount) values (pg_temp.ta(), 'oferta-kits', pg_temp.hoje() - 1, pg_temp.hoje() - 1, 60);
create function pg_temp.corte() returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_array(l -> 'nome', l -> 'visitas', l -> 'pedidos', l -> 'gasto', l -> 'retorno') order by (l ->> 'visitas')::int)
    from jsonb_array_elements(public.journey_breakdown(pg_temp.ta(), pg_temp.hoje() - 6, pg_temp.hoje(), 'campanha', 'todos', 'ultimo', 'todas') -> 'linhas') l
   where l ->> 'chave' like 'oferta%' $$;
do $$
begin
  perform pg_temp.igual('antes, duas linhas e o gasto em dobro', pg_temp.corte(), '[["Oferta · Pesquisa", 0, 0, 60, 0], ["oferta-kits", 3, 1, 60, 3]]'::jsonb);
  perform pg_temp.igual('uma campanha mudou', public.journey_click_names(pg_temp.ta()), 1);
  perform pg_temp.igual('o nome dos cliques', pg_temp.onde('oferta-kits'), '11*');
  perform pg_temp.igual('o link acha a campanha', public.journey_ad_match(pg_temp.ta(), null, 'OFERTA-KITS'), 'Oferta · Pesquisa');
  perform pg_temp.igual('depois, uma linha só', pg_temp.corte(), '[["Oferta · Pesquisa", 3, 1, 60, 3]]'::jsonb);
  perform pg_temp.igual('de novo não muda nada', public.journey_click_names(pg_temp.ta()), 0);
  perform pg_temp.igual('a outra loja não tem nada', public.journey_click_names(pg_temp.tb()), 0);
end $$;

-- Com o nome ligado, o gasto se reparte entre as visitas da campanha, em período que começa com a loja já medindo.
create function pg_temp.do_google(p_ha int) returns numeric language sql as $$
  select (l ->> 'gasto')::numeric
    from jsonb_array_elements(public.journey_breakdown(pg_temp.ta(), pg_temp.hoje() - p_ha, pg_temp.hoje(), 'origem', 'todos', 'ultimo', 'todas') -> 'linhas') l
   where l ->> 'nome' = 'Google' $$;
do $$
begin
  perform pg_temp.igual('do primeiro dia medido', pg_temp.do_google(2), 60::numeric);
  perform pg_temp.visitas(pg_temp.tb(), 'medida da outra loja', 30, 1), pg_temp.visitas(pg_temp.ta(), 'de antes de medir', 30, 1, p_hora => '13:00');
  update public.journey_visits set origin = 'retroativo' where tenant_id = pg_temp.ta() and campaign = 'de antes de medir';
  perform pg_temp.igual('da véspera do primeiro dia medido', pg_temp.do_google(3), null::numeric);
  perform pg_temp.igual('a campanha tem o gasto todo do mesmo jeito', pg_temp.corte(), '[["Oferta · Pesquisa", 3, 1, 60, 3]]'::jsonb);
  -- 23:30 do dia em que o período começa.
  perform pg_temp.visitas(pg_temp.ta(), null, 3, 1, null, null, '23:30');
  perform pg_temp.igual('a loja já media', pg_temp.do_google(3), 60::numeric);
  perform pg_temp.igual('e ainda não', pg_temp.do_google(4), null::numeric);
end $$;

-- 3) Quando os cliques não provam: divididos, poucos numa campanha só, de campanha que a loja não tem, sem texto, de outra loja.
do $$
begin
  perform pg_temp.chegou('11', 'dividido', 2, 5, 'b'), pg_temp.chegou('12', 'dividido', 2, 5, 'c');
  perform pg_temp.chegou('12', 'nove em dez', 2, 9, 'd'), pg_temp.chegou('11', 'nove em dez', 2, 1, 'e');
  perform pg_temp.chegou('12', 'oito em nove', 2, 8, 'f'), pg_temp.chegou('11', 'oito em nove', 2, 1, 'g');
  perform pg_temp.chegou('99', 'campanha desconhecida', 2, 3, 'h');
  perform pg_temp.chegou('11', null, 2, 3, 'i'), pg_temp.chegou('11', '  ', 2, 3, 'j'), pg_temp.chegou('11', repeat('x', 501), 2, 3, 'k');
  perform pg_temp.cliques(pg_temp.ta(), '11', 2, 3, 'l'), pg_temp.visitas(pg_temp.tb(), 'visita da outra loja', 2, 3, 'l');
  perform pg_temp.visitas(pg_temp.ta(), 'visita da outra loja', 2, 1), pg_temp.visitas(pg_temp.tb(), 'nove em dez', 2, 30, null, 'Meta');
  perform public.journey_spend_pick(pg_temp.tb(), 'google', '11', 'nove em dez');
  perform pg_temp.cliques(pg_temp.tb(), '11', 2, 3, 'm'), pg_temp.visitas(pg_temp.ta(), 'clique da outra loja', 2, 3, 'm');
  perform pg_temp.cliques(pg_temp.ta(), null, 2, 3, 'n'), pg_temp.visitas(pg_temp.ta(), 'clique sem campanha', 2, 3, 'n'), pg_temp.chegou('14', 'clique sem campanha', 2, 1, 'na');
  perform pg_temp.igual('duas campanhas ganharam nome', public.journey_click_names(pg_temp.ta()), 2);
  perform pg_temp.igual('dividido', pg_temp.onde('dividido'), null::text);
  perform pg_temp.igual('nove em dez', pg_temp.onde('nove em dez'), '12*');
  perform pg_temp.igual('o clique sem campanha não conta', pg_temp.onde('clique sem campanha'), '14*');
  perform pg_temp.igual('a 11 não ganhou mais nada', (select e.picks from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.platform = 'google' and e.external_id = '11'), '{oferta-kits}'::text[]);
  perform pg_temp.igual('a 12 só ganhou esse', (select e.picks from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.external_id = '12'), '{"nove em dez"}'::text[]);
end $$;

-- 4) Um clique conta uma vez, com o texto da visita mais velha: link copiado, e link com o texto trocado depois, não decidem.
do $$
begin
  perform pg_temp.chegou('11', 'copiado', 3, 1, 'o'), pg_temp.visitas(pg_temp.ta(), 'copiado', 2, 20, null);
  update public.journey_visits set gclid = 'o1' where tenant_id = pg_temp.ta() and campaign = 'copiado';
  perform pg_temp.chegou('12', 'copiado', 3, 1, 'p');
  perform pg_temp.chegou('13', 'de verdade', 3, 1, 'q'), pg_temp.visitas(pg_temp.ta(), 'trocado', 3, 1, 'q', p_hora => '12:01');
  perform public.journey_click_names(pg_temp.ta());
  perform pg_temp.igual('copiado vinte vezes', pg_temp.onde('copiado'), null::text);
  perform pg_temp.igual('o da visita mais velha', pg_temp.onde('de verdade'), '13*');
  perform pg_temp.igual('o trocado', pg_temp.onde('trocado'), null::text);
end $$;

-- 5) Vale o mês até o último clique do texto, inteiro mesmo quando o último já tem 89 dias; último clique de 90 dias não prova nada.
do $$
begin
  perform pg_temp.chegou('11', 'passou para a outra', 40, 20, 'r'), pg_temp.chegou('12', 'passou para a outra', 10, 2, 's');
  perform pg_temp.chegou('11', 'no limite do mês', 33, 1, 't'), pg_temp.chegou('12', 'no limite do mês', 3, 1, 'u');
  perform pg_temp.chegou('11', 'dentro do mês', 32, 1, 'v'), pg_temp.chegou('12', 'dentro do mês', 3, 1, 'w');
  perform pg_temp.chegou('11', 'clique de 90 dias', 90, 3, 'x'), pg_temp.chegou('11', 'clique de 89 dias', 89, 3, 'y');
  perform pg_temp.chegou('11', 'mês inteiro', 118, 9, 'xa'), pg_temp.chegou('12', 'mês inteiro', 89, 1, 'xb');
  perform public.journey_click_names(pg_temp.ta());
  perform pg_temp.igual('passou para a outra', pg_temp.onde('passou para a outra'), '12*');
  perform pg_temp.igual('no limite do mês', pg_temp.onde('no limite do mês'), '12*');
  perform pg_temp.igual('dentro do mês', pg_temp.onde('dentro do mês'), null::text);
  perform pg_temp.igual('90 dias', pg_temp.onde('clique de 90 dias'), null::text);
  perform pg_temp.igual('89 dias', pg_temp.onde('clique de 89 dias'), '11*');
  perform pg_temp.igual('o clique trocado no fim não leva o nome', pg_temp.onde('mês inteiro'), '11*');
end $$;

-- 6) O mesmo texto nos anúncios da Meta, ou num link de graça, não fica com a campanha do Google. Um em dez de folga, no mesmo mês.
do $$
begin
  perform pg_temp.chegou('12', 'natal', 2, 5, 'aa'), pg_temp.visitas(pg_temp.ta(), 'Natal', 2, 1, null, 'Meta');
  perform pg_temp.chegou('12', 'páscoa', 2, 9, 'ab'), pg_temp.visitas(pg_temp.ta(), 'páscoa', 2, 1, null, 'Instagram');
  perform pg_temp.chegou('12', 'inverno', 2, 5, 'ac'), pg_temp.visitas(pg_temp.ta(), 'inverno', 2, 3, null, null);
  perform pg_temp.chegou('12', 'verão', 2, 5, 'ad'), pg_temp.visitas(pg_temp.ta(), 'verão', 33, 30, null, 'Meta');
  perform pg_temp.chegou('12', 'o mais velho', 88, 2, 'af'), pg_temp.visitas(pg_temp.ta(), 'o mais velho', 100, 2, null, 'Meta');
  perform pg_temp.chegou('12', 'vídeo', 2, 2, 'ae');
  update public.journey_visits set channel = 'YouTube' where tenant_id = pg_temp.ta() and campaign = 'vídeo';
  perform public.journey_click_names(pg_temp.ta());
  perform pg_temp.igual('também na Meta', pg_temp.onde('natal'), null::text);
  perform pg_temp.igual('uma em dez no Instagram', pg_temp.onde('páscoa'), '12*');
  perform pg_temp.igual('também sem canal', pg_temp.onde('inverno'), null::text);
  perform pg_temp.igual('na Meta só no mês passado', pg_temp.onde('verão'), '12*');
  perform pg_temp.igual('na Meta no mês do texto mais velho', pg_temp.onde('o mais velho'), null::text);
  perform pg_temp.igual('YouTube é do Google', pg_temp.onde('vídeo'), '12*');
end $$;

-- 7) O que a loja apontou à mão ganha dos cliques, na mesma campanha ou em outra, e o desfeito volta a ser dos cliques.
do $$
declare
  v_antes text[] := (select e.click_names from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.external_id = '12');
begin
  perform pg_temp.chegou('11', 'da loja', 2, 5, 'ba'), pg_temp.chegou('11', 'da loja na meta', 2, 5, 'bb');
  perform public.journey_spend_pick(pg_temp.ta(), 'google', '12', 'da loja'), public.journey_spend_pick(pg_temp.ta(), 'meta', '61', 'da loja na meta');
  perform public.journey_spend_pick(pg_temp.ta(), 'meta', '11', 'só da meta');
  perform pg_temp.igual('os dos cliques ficam ao lado do da loja', (select e.click_names from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.external_id = '12'), v_antes);
  perform public.journey_click_names(pg_temp.ta());
  perform pg_temp.igual('apontado antes', pg_temp.onde('da loja'), '12');
  perform pg_temp.igual('apontado na Meta', pg_temp.onde('da loja na meta'), '61');
  perform pg_temp.igual('o número igual na Meta não mistura', (select array_agg(e.platform) from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.picks @> '{"só da meta"}'), '{meta}'::text[]);
  perform public.journey_spend_pick(pg_temp.ta(), 'google', '14', 'oferta-kits');
  perform pg_temp.igual('apontado depois', pg_temp.onde('oferta-kits'), '14');
  perform pg_temp.igual('nem a marca ficou', (select e.click_names @> '{oferta-kits}' from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.platform = 'google' and e.external_id = '11'), false);
  perform public.journey_click_names(pg_temp.ta());
  perform pg_temp.igual('os cliques não tiram', pg_temp.onde('oferta-kits'), '14');
  perform public.journey_spend_pick(pg_temp.ta(), 'google', '13', 'de verdade');
  perform pg_temp.igual('confirmado à mão', pg_temp.onde('de verdade'), '13');
  delete from public.google_click_keywords where tenant_id = pg_temp.ta() and gclid = 'q1';
  perform pg_temp.chegou('11', 'de verdade', 1, 5, 'bc');
  perform public.journey_click_names(pg_temp.ta());
  perform pg_temp.igual('o confirmado não muda com os cliques', pg_temp.onde('de verdade'), '13');
  perform public.journey_spend_pick(pg_temp.ta(), null, null, 'oferta-kits');
  perform pg_temp.igual('desfeito', pg_temp.onde('oferta-kits'), null::text);
  perform public.journey_click_names(pg_temp.ta());
  perform pg_temp.igual('desfeito volta a ser dos cliques', pg_temp.onde('oferta-kits'), '11*');
end $$;

-- 8) O que se aprendeu some quando os cliques passam a discordar, muda de campanha com eles e fica quando a campanha para.
do $$
begin
  perform pg_temp.chegou('14', 'nove em dez', 1, 2, 'ca');
  perform public.journey_click_names(pg_temp.ta());
  perform pg_temp.igual('passou a discordar', pg_temp.onde('nove em dez'), null::text);
  update public.google_click_keywords set campaign_id = '14' where tenant_id = pg_temp.ta() and gclid ~ '^[de][0-9]';
  perform public.journey_click_names(pg_temp.ta());
  perform pg_temp.igual('mudou de campanha', pg_temp.onde('nove em dez'), '14*');
  update public.google_click_keywords set day = pg_temp.hoje() - 120 where tenant_id = pg_temp.ta() and gclid ~ '^(d|e|ca)[0-9]';
  perform public.journey_click_names(pg_temp.ta());
  perform pg_temp.igual('a campanha parou', pg_temp.onde('nove em dez'), '14*');
  perform pg_temp.igual('e nada mais muda', public.journey_click_names(pg_temp.ta()), 0);
end $$;

-- 9) O teto: 30 nomes dos cliques por campanha, os de mais cliques, e nunca mais de 50 com os da loja.
do $$
declare
  v_nomes text[];
begin
  for i in 1..34 loop perform pg_temp.chegou('13', 'texto ' || lpad(i::text, 2, '0'), 2, 1, 'da' || i || '_'); end loop;
  perform pg_temp.chegou('13', 'zz mais clicado', 2, 2, 'db');
  perform public.journey_click_names(pg_temp.ta());
  select e.click_names into v_nomes from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.external_id = '13';
  perform pg_temp.igual('trinta', cardinality(v_nomes), 30);
  perform pg_temp.igual('o mais clicado entrou', v_nomes @> '{"zz mais clicado"}', true);
  update public.ad_entities set picks = array(select 'à mão ' || n from generate_series(1, 48) n), click_names = '{}' where tenant_id = pg_temp.ta() and external_id = '13';
  perform public.journey_click_names(pg_temp.ta());
  perform pg_temp.igual('com 48 da loja, cabem dois', (select array[cardinality(e.picks), cardinality(e.click_names)] from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.external_id = '13'), array[50, 2]);
  perform pg_temp.igual('os da loja ficaram', (select count(*) from public.ad_entities e, unnest(e.picks) u where e.tenant_id = pg_temp.ta() and e.external_id = '13' and u like 'à mão %'), 48::bigint);
  perform public.journey_spend_pick(pg_temp.ta(), 'google', '13', 'à mão 1');
  perform pg_temp.igual('apontar de novo não tira nada', (select cardinality(e.click_names) from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.external_id = '13'), 2);
  perform public.journey_spend_pick(pg_temp.ta(), 'google', '13', 'à mão 49');
  perform pg_temp.igual('lista cheia, a loja ainda aponta', (select array[cardinality(e.picks), cardinality(e.click_names), (e.picks @> '{"à mão 49"}')::int] from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.external_id = '13'), array[50, 1, 1]);
  perform public.journey_click_names(pg_temp.ta());
  perform pg_temp.igual('e os cliques ficam com o que sobrou', (select array[cardinality(e.picks), cardinality(e.click_names)] from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.external_id = '13'), array[50, 1]);
  perform public.journey_spend_pick(pg_temp.ta(), 'google', '13', 'à mão 50');
  begin
    perform public.journey_spend_pick(pg_temp.ta(), 'google', '13', 'à mão 51');
    raise exception 'FALHOU: aceitou o nome 51';
  exception when sqlstate '22023' then null; end;
end $$;

-- 10) Um nome é de uma campanha só, o que veio dos cliques está em picks, e nem a Meta nem a outra loja ganharam nome dos cliques.
do $$
begin
  perform pg_temp.igual('nome em duas campanhas', (select count(*) from (select u from public.ad_entities e, unnest(e.picks) u where e.tenant_id = pg_temp.ta() group by u having count(*) > 1) x), 0::bigint);
  perform pg_temp.igual('marca sem nome', (select count(*) from public.ad_entities e where e.tenant_id = pg_temp.ta() and not e.click_names <@ e.picks), 0::bigint);
  perform pg_temp.igual('fora do Google', (select count(*) from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.platform <> 'google' and e.click_names <> '{}'), 0::bigint);
  perform pg_temp.igual('a outra loja', (select array_agg(e.picks::text || e.click_names::text) from public.ad_entities e where e.tenant_id = pg_temp.tb()), array['{"nove em dez"}{}']);
  begin
    perform public.journey_click_names(null);
    raise exception 'FALHOU: aceitou loja nula';
  exception when sqlstate '22023' then null; end;
end $$;

rollback;
select 'ok' as r;
