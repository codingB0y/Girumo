-- Conferência do G1a da Jornada (migração 20261225030000_jornada_gasto.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-gasto-check.sql
--
-- Existe porque o gate de drift não vê RLS, policy, ACL, CHECK nem corpo de função. Tudo o que escreve fica entre
-- begin e rollback, em duas lojas falsas (ids 91a70000-…). Cada bloco levanta 'FALHOU: …' e o script para ali.
-- Dado inventado. Sem erro, a última linha traz `r` = 'ok'.

begin;

-- 1) Gasto é dado de caixa: RLS ligado, NENHUMA policy, nada para anon e authenticated.
do $$
declare
  v_t text;
  v_ruins text;
begin
  foreach v_t in array array['ad_accounts', 'ad_entities', 'ad_spend_daily', 'ad_keywords_daily', 'google_click_keywords',
                             'search_terms_daily', 'organic_queries_daily'] loop
    v_t := 'public.' || v_t;
    if to_regclass(v_t) is null then raise exception 'FALHOU: tabela % ausente', v_t; end if;
    if (select c.relrowsecurity from pg_class c where c.oid = to_regclass(v_t)) is not true then
      raise exception 'FALHOU: RLS desligado em %', v_t;
    end if;
    if exists (select 1 from pg_policy p where p.polrelid = to_regclass(v_t)) then
      raise exception 'FALHOU: % tem policy (contrato: nenhuma)', v_t;
    end if;
    if has_table_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_table_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,REFERENCES')
       or has_any_column_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: anon ou authenticated com privilégio em %', v_t;
    end if;
    if (has_table_privilege('service_role', v_t, 'SELECT') and has_table_privilege('service_role', v_t, 'INSERT')
            and has_table_privilege('service_role', v_t, 'UPDATE') and has_table_privilege('service_role', v_t, 'DELETE')) is not true then
      raise exception 'FALHOU: service_role sem SELECT/INSERT/UPDATE/DELETE em %', v_t;
    end if;
    if not exists (select 1 from pg_constraint c where c.conrelid = to_regclass(v_t) and c.contype = 'f' and c.confdeltype = 'c'
                      and c.confrelid = 'public.organizations'::regclass) then
      raise exception 'FALHOU: % sem FK de tenant_id para organizations com cascade', v_t;
    end if;
  end loop;

  select string_agg(x.f, ', ') into v_ruins from unnest(array[
    'journey_spend(uuid, date, date)', 'journey_ad_match(uuid, text, text)', 'journey_spend_campaigns(uuid)',
    'journey_spend_save(uuid, text, text, date, date, jsonb)', 'journey_spend_label(uuid, text, text, text)',
    'journey_name_keys(text[], text, text)', 'journey_spend_pick(uuid, text, text, text)']) as x(f)
   where to_regprocedure('public.' || x.f) is null;
  if v_ruins is not null then raise exception 'FALHOU: funções ausentes: %', v_ruins; end if;
  select string_agg(p.oid::regprocedure::text, ', ') into v_ruins from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('journey_spend', 'journey_ad_match', 'journey_spend_campaigns', 'journey_spend_save', 'journey_spend_label',
                       'journey_name_keys', 'journey_spend_pick')
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
          or not has_function_privilege('service_role', p.oid, 'execute')
          or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)
          or (p.proconfig @> array['search_path=""']) is not true);
  if v_ruins is not null then raise exception 'FALHOU: privilégio ou search_path em %', v_ruins; end if;
end $$;

-- 2) Cenário.
insert into public.organizations (id, tenant_id, name, slug) values
  ('91a70000-0000-4000-8000-00000000000a', '91a70000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-jornada-91a7-ta'),
  ('91a70000-0000-4000-8000-00000000000b', '91a70000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-jornada-91a7-tb');
create function pg_temp.ta() returns uuid language sql immutable as $$ select '91a70000-0000-4000-8000-00000000000a'::uuid $$;
create function pg_temp.tb() returns uuid language sql immutable as $$ select '91a70000-0000-4000-8000-00000000000b'::uuid $$;
create function pg_temp.igual(o_que text, veio anyelement, esperado anyelement) returns void language plpgsql as $$
begin
  if veio is distinct from esperado then raise exception 'FALHOU: %: veio %, esperado %', o_que, veio, esperado; end if;
end $$;
-- Uma linha de journey_spend_save.
create function pg_temp.l(dia date, camp text, nome text, custo numeric, conj text default null, anun text default null, perdido numeric default null)
returns jsonb language sql as $$
  select jsonb_build_object('dia', dia, 'custo', custo, 'impressoes', 10, 'cliques', 1, 'perdido', perdido,
    'campanha', jsonb_build_object('id', camp, 'nome', nome, 'situacao', 'ENABLED'),
    'conjunto', case when conj is not null then jsonb_build_object('id', conj, 'nome', 'Conjunto ' || conj) end,
    'anuncio', case when anun is not null then jsonb_build_object('id', anun, 'nome', 'Anúncio') end) $$;
create function pg_temp.soma(t uuid, de date default '2026-12-01', ate date default '2026-12-31', plataforma text default null) returns numeric language sql as
  $$ select coalesce(sum(s.cost), 0) from public.journey_spend(t, de, ate) s where plataforma is null or s.platform = plataforma $$;

insert into public.ad_accounts (tenant_id, platform, account_id, account_name, currency, timezone) values
  (pg_temp.ta(), 'google', '1000000001', 'Conta Exemplo', 'BRL', 'America/Sao_Paulo'),
  (pg_temp.ta(), 'google', '1000000002', 'Conta em dólar', 'USD', 'America/Sao_Paulo'),
  (pg_temp.ta(), 'google', '1000000003', 'Conta em outro fuso', 'BRL', 'America/New_York'),
  (pg_temp.tb(), 'google', '1000000009', 'Conta B', 'BRL', 'America/Sao_Paulo');

-- 3) Loja sem conexão: lançado à mão continua igual ao que a aba Anúncios mostra.
insert into public.ad_spend (tenant_id, utm_campaign, starts_on, ends_on, amount) values
  (pg_temp.tb(), 'Natal', '2026-12-01', '2026-12-30', 300), (pg_temp.tb(), ' natal ', '2026-11-20', '2026-12-09', 77.77),
  (pg_temp.tb(), 'Verão', '2026-12-25', '2027-01-03', 100);
do $$
begin
  perform pg_temp.igual('sem conexão = attribution_report', pg_temp.soma(pg_temp.tb()),
    (public.attribution_report(pg_temp.tb(), '2026-12-01', '2026-12-31') #>> '{total,gasto}')::numeric);
  perform pg_temp.igual('sem conexão, plataforma', (select string_agg(distinct s.platform, ',') from public.journey_spend(pg_temp.tb(), '2026-12-01', '2026-12-31') s), 'manual');
  perform pg_temp.igual('sem conexão, casa pelo nome', public.journey_ad_match(pg_temp.tb(), '', 'NATAL') is not null, true);
  perform pg_temp.igual('sem gasto não casa', public.journey_ad_match(pg_temp.tb(), null, 'Agosto'), null::text);
end $$;

-- 4) O gasto do Google: soma dos anúncios mais a linha sem anúncio = total. Gravar de novo troca, não soma.
do $$
declare
  v_linhas jsonb := jsonb_build_array(
    pg_temp.l('2026-12-10', '11', 'Natal', 40.10, '21', '31'), pg_temp.l('2026-12-10', '11', 'Natal', 30.20, '21', '32'),
    pg_temp.l('2026-12-10', '11', 'Natal', 9.70, perdido => 25.5), pg_temp.l('2026-12-11', '12', 'Vitrine', 50));
begin
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', '2026-12-10', '2026-12-16', v_linhas);
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', '2026-12-10', '2026-12-16', v_linhas);
  perform pg_temp.igual('total', pg_temp.soma(pg_temp.ta()), 130.00);
  perform pg_temp.igual('total da campanha', (select sum(s.cost) from public.journey_spend(pg_temp.ta(), '2026-12-01', '2026-12-31') s where s.campaign = 'Natal'), 80.00);
  perform pg_temp.igual('linha sem anúncio', (select s.cost from public.journey_spend(pg_temp.ta(), '2026-12-01', '2026-12-31') s where s.campaign_id = '11' and s.ad_id is null), 9.70);
  perform pg_temp.igual('nome do conjunto', (select s.adset from public.journey_spend(pg_temp.ta(), '2026-12-01', '2026-12-31') s where s.ad_id = '31'), 'Conjunto 21');
  perform pg_temp.igual('perdido por verba', (select d.lost_budget from public.ad_spend_daily d where d.tenant_id = pg_temp.ta() and d.lost_budget is not null), 25.50);
  -- O Google corrigiu para trás: o que sumiu da resposta sai; o que está fora da janela fica.
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', '2026-12-11', '2026-12-11', '[]'::jsonb);
  perform pg_temp.igual('correção tira o dia', pg_temp.soma(pg_temp.ta()), 80.00);
  -- Sem janela: só grava por cima do que veio.
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', null, null, jsonb_build_array(pg_temp.l('2026-12-11', '12', 'Vitrine', 50)));
  perform pg_temp.igual('sem janela não apaga', pg_temp.soma(pg_temp.ta()), 130.00);
  perform pg_temp.igual('outra loja não vê', pg_temp.soma(pg_temp.tb(), plataforma => 'google'), 0.00);
  begin
    perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', '2026-12-12', '2026-12-12', v_linhas);
    raise exception 'FALHOU: aceitou linha fora da janela';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.journey_spend_save(pg_temp.tb(), 'google', '1000000001', '2026-12-10', '2026-12-16', v_linhas);
    raise exception 'FALHOU: gravou gasto em conta que não é da loja';
  exception when foreign_key_violation then null; end;
end $$;

-- 5) Moeda ou fuso diferentes: guarda e não soma.
do $$
begin
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000002', '2026-12-10', '2026-12-10', jsonb_build_array(pg_temp.l('2026-12-10', '18', 'Dólar', 999)));
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000003', '2026-12-10', '2026-12-10', jsonb_build_array(pg_temp.l('2026-12-10', '19', 'Fuso', 999)));
  perform pg_temp.igual('moeda e fuso não somam', pg_temp.soma(pg_temp.ta()), 130.00);
  perform pg_temp.igual('moeda e fuso não casam', public.journey_ad_match(pg_temp.ta(), null, 'Dólar'), null::text);
end $$;

-- 6) Como a visita acha o gasto: pelo anúncio; sem ele, por todo nome já visto; repetido não é escolhido.
do $$
begin
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', '2026-12-12', '2026-12-12', jsonb_build_array(pg_temp.l('2026-12-12', '11', 'Natal 2026', 5, '21', '31')));
  perform pg_temp.igual('nome novo', public.journey_ad_match(pg_temp.ta(), null, 'natal  2026'), 'Natal 2026');
  perform pg_temp.igual('renomeada continua ligada', public.journey_ad_match(pg_temp.ta(), null, ' NATAL '), 'Natal 2026');
  perform pg_temp.igual('pelo id da campanha no link', public.journey_ad_match(pg_temp.ta(), '', '11'), 'Natal 2026');
  perform pg_temp.igual('o anúncio ganha do texto', public.journey_ad_match(pg_temp.ta(), '31', 'Vitrine'), 'Natal 2026');
  perform pg_temp.igual('anúncio desconhecido cai no texto', public.journey_ad_match(pg_temp.ta(), '999', 'Vitrine'), 'Vitrine');
  perform pg_temp.igual('anúncio de outra loja não casa', public.journey_ad_match(pg_temp.tb(), '31', null), null::text);

  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', '2026-12-13', '2026-12-13', jsonb_build_array(
    pg_temp.l('2026-12-13', '13', 'Kit', 7, '23', '33'), pg_temp.l('2026-12-13', '14', 'KIT ', 8, '24', '34')));
  perform pg_temp.igual('nome repetido não é escolhido', public.journey_ad_match(pg_temp.ta(), null, 'kit'), null::text);
  perform pg_temp.igual('nome repetido, com o anúncio', (select sum(s.cost) from public.journey_spend(pg_temp.ta(), '2026-12-01', '2026-12-31') s
     where s.campaign = public.journey_ad_match(pg_temp.ta(), '34', 'kit')), 8.00);
  perform pg_temp.igual('campanhas do gasto têm nome único', (select count(*) from (select s.campaign from public.journey_spend(pg_temp.ta(), '2026-12-01', '2026-12-31') s
     group by s.campaign having count(distinct s.campaign_id) > 1) x), 0::bigint);
end $$;

-- 7) Automático e à mão, no mesmo dia e campanha, não somam. Em 10 a 12/12 há gasto lido da campanha 11 nos dias 10 e 12.
do $$
declare
  v_antes numeric := pg_temp.soma(pg_temp.ta());
begin
  insert into public.ad_spend (tenant_id, utm_campaign, starts_on, ends_on, amount) values (pg_temp.ta(), 'natal', '2026-12-09', '2026-12-12', 40);
  perform pg_temp.igual('à mão só nos dias sem leitura', pg_temp.soma(pg_temp.ta(), plataforma => 'manual'), 20.00);
  perform pg_temp.igual('automático não muda', pg_temp.soma(pg_temp.ta()) - 20, v_antes);
  perform pg_temp.igual('no dia lido, um só', pg_temp.soma(pg_temp.ta(), '2026-12-10', '2026-12-10'), 80.00);
  perform pg_temp.igual('os dois na mesma linha de campanha', (select count(distinct s.campaign) from public.journey_spend(pg_temp.ta(), '2026-12-09', '2026-12-10') s), 1::bigint);
  -- Nome repetido: não dá para saber de qual das duas é, então o dia lido de qualquer uma já troca o lançamento.
  insert into public.ad_spend (tenant_id, utm_campaign, starts_on, ends_on, amount) values (pg_temp.ta(), 'Kit', '2026-12-13', '2026-12-13', 40);
  perform pg_temp.igual('à mão com nome repetido', pg_temp.soma(pg_temp.ta(), '2026-12-13', '2026-12-13'), 15.00);
  -- Plataforma sem conexão continua à mão.
  insert into public.ad_spend (tenant_id, utm_campaign, starts_on, ends_on, amount) values (pg_temp.ta(), 'TikTok', '2026-12-13', '2026-12-13', 3);
  perform pg_temp.igual('sem conexão continua à mão', pg_temp.soma(pg_temp.ta(), '2026-12-13', '2026-12-13'), 18.00);
  -- O dia 11 a conta leu e a campanha não gastou: o Google não manda linha zerada, e o lançamento não entra no lugar.
  update public.ad_accounts set last_sync_at = '2026-12-11 12:00-03' where tenant_id = pg_temp.ta() and account_id = '1000000001';
  perform pg_temp.igual('dia lido com gasto zero', pg_temp.soma(pg_temp.ta(), '2026-12-09', '2026-12-12', 'manual'), 10.00);
  update public.ad_accounts set last_sync_at = null where tenant_id = pg_temp.ta();
  -- A aba Anúncios de hoje não lê as tabelas novas.
  perform pg_temp.igual('attribution_report só soma o lançado à mão',
    (public.attribution_report(pg_temp.ta(), '2026-12-01', '2026-12-31') #>> '{total,gasto}')::numeric, 83.00);
end $$;

-- 7b) Campanha nova que reaproveita o nome de uma renomeada não herda as visitas dela, nem no relatório.
do $$
declare
  v_corte jsonb;
begin
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', '2026-12-14', '2026-12-14', jsonb_build_array(pg_temp.l('2026-12-14', '16', 'Promo', 100, '26', '36')));
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', '2026-12-15', '2026-12-15', jsonb_build_array(
    pg_temp.l('2026-12-15', '16', 'Promo antiga', 1, '26', '36'), pg_temp.l('2026-12-15', '17', 'Promo', 40, '27', '37')));
  perform pg_temp.igual('nome reaproveitado não é escolhido', public.journey_ad_match(pg_temp.ta(), null, 'promo'), null::text);
  perform pg_temp.igual('a nova, pelo anúncio', public.journey_ad_match(pg_temp.ta(), '37', 'promo'), 'Promo (17)');
  insert into public.journey_visitors (id, tenant_id, visitor_key) values ('91a70000-0000-4000-8000-000000000201', pg_temp.ta(), repeat('a', 26));
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, started_at, last_at, origin, surface, kind, channel, campaign, landing_host, landing_path)
  values (pg_temp.ta(), '91a70000-0000-4000-8000-000000000201', repeat('b', 26), '2026-12-15 12:00-03', '2026-12-15 12:00-03', 'etiqueta', 'site', 'pago', 'Google', 'promo', 'loja-exemplo.com.br', '/');
  v_corte := public.journey_breakdown(pg_temp.ta(), '2026-12-14', '2026-12-15', 'campanha', 'todos', 'ultimo', 'todas');
  perform pg_temp.igual('no corte, a visita sem dono não leva gasto',
    (select count(*) from jsonb_array_elements(v_corte -> 'linhas') x where (x ->> 'visitas')::int > 0 and coalesce((x ->> 'gasto')::numeric, 0) > 0), 0::bigint);
  -- Planilha de dias mais velhos não troca o nome de hoje; o Google manda o nome de hoje em qualquer dia.
  insert into public.ad_accounts (tenant_id, platform, account_id, currency, timezone) values (pg_temp.ta(), 'meta', '2000000001', 'BRL', 'America/Sao_Paulo');
  perform public.journey_spend_save(pg_temp.ta(), 'meta', '2000000001', '2026-11-02', '2026-11-02', jsonb_build_array(pg_temp.l('2026-11-02', '61', 'Coleção', 0)));
  perform public.journey_spend_save(pg_temp.ta(), 'meta', '2000000001', '2026-11-01', '2026-11-01', jsonb_build_array(pg_temp.l('2026-11-01', '61', 'Coleção velha', 0)));
  perform pg_temp.igual('nome de hoje fica', public.journey_ad_match(pg_temp.ta(), null, 'coleção velha'), 'Coleção');
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', '2026-11-01', '2026-11-01', jsonb_build_array(pg_temp.l('2026-11-01', '12', 'Vitrine nova', 1)));
  perform pg_temp.igual('no Google, o nome que chegou é o de hoje', public.journey_ad_match(pg_temp.ta(), null, 'vitrine'), 'Vitrine nova');
end $$;

-- 7c) Nome repetido, ligado à mão: vale a escolha, no texto do link e no lançamento à mão, e um nome é de uma campanha só.
do $$
begin
  perform public.journey_spend_pick(pg_temp.ta(), 'google', '14', ' KIT ');
  perform pg_temp.igual('apontado', public.journey_ad_match(pg_temp.ta(), null, 'Kit'), 'KIT (14)');
  perform pg_temp.igual('o anúncio ganha do apontado', public.journey_ad_match(pg_temp.ta(), '33', 'Kit'), 'Kit (13)');
  insert into public.ad_spend (tenant_id, utm_campaign, starts_on, ends_on, amount) values (pg_temp.ta(), 'kit', '2026-11-13', '2026-11-13', 6);
  perform pg_temp.igual('lançamento segue o apontado', (select s.campaign from public.journey_spend(pg_temp.ta(), '2026-11-13', '2026-11-13') s), 'KIT (14)');
  perform public.journey_spend_pick(pg_temp.ta(), 'google', '13', 'kit');
  perform public.journey_spend_pick(pg_temp.ta(), 'google', '13', 'kit');
  perform pg_temp.igual('mudou de campanha', public.journey_ad_match(pg_temp.ta(), null, 'Kit'), 'Kit (13)');
  perform pg_temp.igual('um nome, uma campanha', (select count(*) from public.ad_entities e, unnest(e.picks) p where e.tenant_id = pg_temp.ta() and p = 'kit'), 1::bigint);
  -- Texto que nenhuma campanha teve também pode ser ligado; a leitura seguinte não apaga a escolha.
  perform public.journey_spend_pick(pg_temp.ta(), 'google', '13', 'link antigo');
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', '2026-12-13', '2026-12-13', jsonb_build_array(
    pg_temp.l('2026-12-13', '13', 'Kit', 7, '23', '33'), pg_temp.l('2026-12-13', '14', 'KIT ', 8, '24', '34')));
  perform pg_temp.igual('a leitura mantém a escolha', public.journey_ad_match(pg_temp.ta(), null, 'Link  Antigo'), 'Kit (13)');
  begin
    perform public.journey_spend_pick(pg_temp.tb(), 'google', '13', 'kit');
    raise exception 'FALHOU: apontou para campanha de outra loja';
  exception when sqlstate '22023' then null; end;
  perform pg_temp.igual('a outra loja não mexeu', public.journey_ad_match(pg_temp.ta(), null, 'Kit'), 'Kit (13)');
  begin
    for i in 1..51 loop perform public.journey_spend_pick(pg_temp.ta(), 'google', '13', 'nome ' || i); end loop;
    raise exception 'FALHOU: passou do teto de nomes';
  exception when sqlstate '22023' then null; end;
  -- Lançamento com o nome que a tela mostra não soma com o gasto lido.
  insert into public.ad_spend (tenant_id, utm_campaign, starts_on, ends_on, amount) values (pg_temp.ta(), 'Kit (13)', '2026-12-13', '2026-12-13', 7);
  perform pg_temp.igual('lançado com o rótulo da tela', (select sum(s.cost) from public.journey_spend(pg_temp.ta(), '2026-12-13', '2026-12-13') s where s.campaign = 'Kit (13)'), 7.00);
  perform public.journey_spend_pick(pg_temp.ta(), null, null, 'kit');
  perform pg_temp.igual('desfeito volta a ser repetido', public.journey_ad_match(pg_temp.ta(), null, 'Kit'), null::text);
end $$;

-- 7d) Conta desligada pela loja sai da soma, e o lançado à mão volta a contar; ligada de novo, tudo volta. Fuso do Brasil em UTC-3 soma.
do $$
declare
  v_antes numeric := pg_temp.soma(pg_temp.ta());
begin
  update public.ad_accounts set included = false where tenant_id = pg_temp.ta() and account_id = '1000000001';
  perform pg_temp.igual('desligada não soma', pg_temp.soma(pg_temp.ta(), plataforma => 'google'), 0.00);
  perform pg_temp.igual('desligada não casa pelo anúncio', public.journey_ad_match(pg_temp.ta(), '37', null), null::text);
  perform pg_temp.igual('desligada devolve o lançado à mão', pg_temp.soma(pg_temp.ta(), plataforma => 'manual'),
    (public.attribution_report(pg_temp.ta(), '2026-12-01', '2026-12-31') #>> '{total,gasto}')::numeric);
  update public.ad_accounts set included = true where tenant_id = pg_temp.ta() and account_id = '1000000001';
  perform pg_temp.igual('ligada de novo', pg_temp.soma(pg_temp.ta()), v_antes);
  -- Anúncio de conta que não soma não vira de outra campanha só porque o nome é igual.
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000002', '2026-12-10', '2026-12-10', jsonb_build_array(pg_temp.l('2026-12-10', '18', 'Nome comum', 9, '28', '72')));
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', '2026-12-19', '2026-12-19', jsonb_build_array(pg_temp.l('2026-12-19', '41', 'Nome comum', 0)));
  perform pg_temp.igual('anúncio de conta fora da soma', public.journey_ad_match(pg_temp.ta(), '72', 'nome comum'), null::text);
  perform pg_temp.igual('o mesmo texto sem o anúncio', public.journey_ad_match(pg_temp.ta(), null, 'nome comum'), 'Nome comum');
  update public.ad_accounts set timezone = 'America/Bahia' where tenant_id = pg_temp.ta() and account_id = '1000000003';
  perform pg_temp.igual('fuso da Bahia soma', pg_temp.soma(pg_temp.ta()), v_antes + 999);
  update public.ad_accounts set timezone = 'America/Manaus' where tenant_id = pg_temp.ta() and account_id = '1000000003';
  perform pg_temp.igual('fuso de Manaus não soma', pg_temp.soma(pg_temp.ta()), v_antes);
  update public.ad_accounts set timezone = null where tenant_id = pg_temp.ta() and account_id = '1000000003';
  perform pg_temp.igual('sem fuso não soma', pg_temp.soma(pg_temp.ta()), v_antes);
end $$;

-- 8) known_names para em 20 e o nome atual está sempre lá; imposto por cima do gasto quando a loja informa.
do $$
begin
  for i in 1..25 loop
    perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', '2026-12-20', '2026-12-20', jsonb_build_array(pg_temp.l('2026-12-20', '15', 'Nome ' || i, 100)));
  end loop;
  perform pg_temp.igual('teto de nomes', (select cardinality(e.known_names) from public.ad_entities e where e.tenant_id = pg_temp.ta() and e.kind = 'campanha' and e.external_id = '15'), 20);
  perform pg_temp.igual('nome atual', public.journey_ad_match(pg_temp.ta(), null, 'nome 25'), 'Nome 25');
  update public.ad_accounts set tax_pct = 13.83 where tenant_id = pg_temp.ta() and account_id = '1000000001';
  perform public.journey_spend_save(pg_temp.ta(), 'google', '1000000001', '2026-12-21', '2026-12-21',
    (select jsonb_agg(pg_temp.l('2026-12-21', '15', 'Nome 25', 0.03, '25', (5000 + n)::text)) from generate_series(1, 300) n));
  perform pg_temp.igual('imposto não some em centavos', round(pg_temp.soma(pg_temp.ta(), '2026-12-21', '2026-12-21'), 2), 10.23);
  perform pg_temp.igual('com imposto', pg_temp.soma(pg_temp.ta(), '2026-12-20', '2026-12-20'), 113.83);
end $$;

rollback;
select 'ok' as r;
