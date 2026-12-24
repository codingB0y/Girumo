-- Conferência das conversas da Meta (migração 20261225220000_conversas_da_meta.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-conversas-check.sql
--
-- Existe porque o gate de drift não vê ACL, search_path nem corpo de função. Tudo o que escreve fica entre begin e
-- rollback, em duas lojas falsas (ids 91c70000-…). Cada bloco levanta 'FALHOU: …' e o script para ali.
-- Dado inventado. Sem erro, a última linha traz `r` = 'ok'.

begin;

-- 1) A coluna, e as funções só de service_role, com search_path vazio.
do $$
declare
  v_ruins text;
begin
  if not exists (select 1 from information_schema.columns c
                  where c.table_schema = 'public' and c.table_name = 'ad_spend_daily' and c.column_name = 'conversations'
                    and c.data_type = 'integer' and c.is_nullable = 'YES' and c.column_default is null) then
    raise exception 'FALHOU: ad_spend_daily.conversations ausente ou diferente de integer anulável sem default';
  end if;

  select string_agg(x.f, ', ') into v_ruins from unnest(array[
    'journey_spend_save(uuid, text, text, date, date, jsonb)', 'journey_spend_conversations(uuid, date, date)']) as x(f)
   where to_regprocedure('public.' || x.f) is null;
  if v_ruins is not null then raise exception 'FALHOU: funções ausentes: %', v_ruins; end if;
  select string_agg(p.oid::regprocedure::text, ', ') into v_ruins from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('journey_spend_save', 'journey_spend_conversations')
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
          or not has_function_privilege('service_role', p.oid, 'execute')
          or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)
          or not p.prosecdef
          or (p.proconfig @> array['search_path=""']) is not true);
  if v_ruins is not null then raise exception 'FALHOU: privilégio, security definer ou search_path em %', v_ruins; end if;
end $$;

-- 2) Cenário.
insert into public.organizations (id, tenant_id, name, slug) values
  ('91c70000-0000-4000-8000-00000000000a', '91c70000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-jornada-91c7-ta'),
  ('91c70000-0000-4000-8000-00000000000b', '91c70000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-jornada-91c7-tb');
create function pg_temp.ta() returns uuid language sql immutable as $$ select '91c70000-0000-4000-8000-00000000000a'::uuid $$;
create function pg_temp.tb() returns uuid language sql immutable as $$ select '91c70000-0000-4000-8000-00000000000b'::uuid $$;
create function pg_temp.igual(o_que text, veio anyelement, esperado anyelement) returns void language plpgsql as $$
begin
  if veio is distinct from esperado then raise exception 'FALHOU: %: veio %, esperado %', o_que, veio, esperado; end if;
end $$;
-- Uma linha de journey_spend_save. Sem p_conversas a chave não vai, como no app anterior.
create function pg_temp.l(dia date, camp text, custo numeric, p_conversas integer default null, anun text default null)
returns jsonb language sql as $$
  select jsonb_build_object('dia', dia, 'custo', custo, 'impressoes', 10, 'cliques', 1,
    'campanha', jsonb_build_object('id', camp, 'nome', 'Campanha ' || camp, 'situacao', 'ACTIVE'),
    'conjunto', case when anun is not null then jsonb_build_object('id', 'c' || camp, 'nome', 'Conjunto') end,
    'anuncio', case when anun is not null then jsonb_build_object('id', anun, 'nome', 'Anúncio') end)
    || case when p_conversas is null then '{}'::jsonb else jsonb_build_object('conversas', p_conversas) end $$;
create function pg_temp.soma(t uuid, camp text default null, de date default '2026-12-01', ate date default '2026-12-31') returns bigint language sql as
  $$ select coalesce(sum(s.conversations), 0)::bigint from public.journey_spend_conversations(t, de, ate) s
      where camp is null or s.campaign_id = camp $$;

insert into public.ad_accounts (tenant_id, platform, account_id, account_name, currency, timezone) values
  (pg_temp.ta(), 'meta', '3000000001', 'Conta Exemplo', 'BRL', 'America/Sao_Paulo'),
  (pg_temp.ta(), 'meta', '3000000002', 'Conta em dólar', 'USD', 'America/Sao_Paulo'),
  (pg_temp.tb(), 'meta', '3000000009', 'Conta B', 'BRL', 'America/Sao_Paulo');

-- 3) Anúncios mais a linha da campanha (que leva a diferença e pode ser negativa) = total que a Meta informa.
do $$
declare
  v_linhas jsonb := jsonb_build_array(
    pg_temp.l('2026-12-10', '11', 40, 7, '31'), pg_temp.l('2026-12-10', '11', 30, 5, '32'), pg_temp.l('2026-12-10', '11', 2, -2),
    pg_temp.l('2026-12-11', '11', 40, 3, '31'), pg_temp.l('2026-12-11', '11', 1, -1));
begin
  perform public.journey_spend_save(pg_temp.ta(), 'meta', '3000000001', '2026-12-10', '2026-12-16', v_linhas);
  perform public.journey_spend_save(pg_temp.ta(), 'meta', '3000000001', '2026-12-10', '2026-12-16', v_linhas);
  perform pg_temp.igual('total da campanha', pg_temp.soma(pg_temp.ta(), '11'), 12::bigint);
  perform pg_temp.igual('por anúncio', (select s.conversations from public.journey_spend_conversations(pg_temp.ta(), '2026-12-01', '2026-12-31') s where s.ad_id = '31'), 10::bigint);
  perform pg_temp.igual('linha da campanha negativa', (select s.conversations from public.journey_spend_conversations(pg_temp.ta(), '2026-12-01', '2026-12-31') s where s.ad_id is null), -3::bigint);
  perform pg_temp.igual('mesmo nome de journey_spend',
    (select string_agg(distinct s.platform || '/' || s.campaign, ',') from public.journey_spend_conversations(pg_temp.ta(), '2026-12-01', '2026-12-31') s),
    (select string_agg(distinct s.platform || '/' || s.campaign, ',') from public.journey_spend(pg_temp.ta(), '2026-12-01', '2026-12-31') s));
  perform pg_temp.igual('período', pg_temp.soma(pg_temp.ta(), de => '2026-12-11', ate => '2026-12-11'), 2::bigint);
  perform pg_temp.igual('fora do período', pg_temp.soma(pg_temp.ta(), de => '2026-12-12', ate => '2026-12-31'), 0::bigint);
end $$;

-- 4) App anterior, sem a chave: grava, e fica nulo (desconhecido), que a soma ignora. Zero também não vira linha.
do $$
begin
  perform pg_temp.igual('linhas gravadas sem a chave', public.journey_spend_save(pg_temp.ta(), 'meta', '3000000001', '2026-12-17', '2026-12-17',
    jsonb_build_array(pg_temp.l('2026-12-17', '12', 20, anun => '41'), pg_temp.l('2026-12-17', '12', 1))), 2);
  perform pg_temp.igual('sem a chave = nulo', (select count(*) from public.ad_spend_daily d
    where d.tenant_id = pg_temp.ta() and d.campaign_id = '12' and d.conversations is null), 2::bigint);
  perform pg_temp.igual('campanha só com nulo não sai', (select count(*) from public.journey_spend_conversations(pg_temp.ta(), '2026-12-01', '2026-12-31') s where s.campaign_id = '12'), 0::bigint);
  -- Um dia lido e um desconhecido no mesmo anúncio: sai o que se sabe.
  perform public.journey_spend_save(pg_temp.ta(), 'meta', '3000000001', '2026-12-18', '2026-12-18',
    jsonb_build_array(pg_temp.l('2026-12-18', '12', 20, 4, '41'), pg_temp.l('2026-12-18', '12', 20, 0, '42')));
  perform pg_temp.igual('nulo ignorado na soma', pg_temp.soma(pg_temp.ta(), '12'), 4::bigint);
  perform pg_temp.igual('zero não vira linha', (select string_agg(s.ad_id, ',') from public.journey_spend_conversations(pg_temp.ta(), '2026-12-01', '2026-12-31') s where s.campaign_id = '12'), '41');
  -- Regravar por cima sem a chave (app anterior) volta a desconhecido.
  perform public.journey_spend_save(pg_temp.ta(), 'meta', '3000000001', null, null, jsonb_build_array(pg_temp.l('2026-12-18', '12', 20, anun => '41')));
  perform pg_temp.igual('regravado sem a chave', pg_temp.soma(pg_temp.ta(), '12'), 0::bigint);
  perform pg_temp.igual('o gasto não muda', (select sum(s.cost) from public.journey_spend(pg_temp.ta(), '2026-12-17', '2026-12-18') s), 61.00);
end $$;

-- 5) Conta que não soma fica de fora; a outra loja não vê.
do $$
begin
  perform public.journey_spend_save(pg_temp.ta(), 'meta', '3000000002', '2026-12-10', '2026-12-10', jsonb_build_array(pg_temp.l('2026-12-10', '18', 9, 99, '81')));
  perform pg_temp.igual('conta fora da soma', pg_temp.soma(pg_temp.ta()), 12::bigint);
  perform pg_temp.igual('outra loja não vê', pg_temp.soma(pg_temp.tb()), 0::bigint);
  perform public.journey_spend_save(pg_temp.tb(), 'meta', '3000000009', '2026-12-10', '2026-12-10', jsonb_build_array(pg_temp.l('2026-12-10', '11', 9, 50, '31')));
  perform pg_temp.igual('cada loja com o seu (B)', pg_temp.soma(pg_temp.tb()), 50::bigint);
  perform pg_temp.igual('cada loja com o seu (A)', pg_temp.soma(pg_temp.ta()), 12::bigint);
end $$;

rollback;
select 'ok' as r;
