-- Conferência de quantas pessoas viram um produto (20261225280000_jornada_quem_viu.sql), nos DOIS bancos, depois de
-- aplicar. Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-quem-viu-check.sql
--
-- O gate de drift não vê ACL. Tudo o que escreve fica entre begin e rollback, em duas lojas falsas. Dado inventado.

begin;

do $$
declare
  c_f constant text := 'public.journey_product_viewers(uuid, text[], timestamptz)';
begin
  if to_regprocedure(c_f) is null then
    raise exception 'FALHOU: função ausente';
  end if;
  if has_function_privilege('anon', c_f, 'EXECUTE') or has_function_privilege('authenticated', c_f, 'EXECUTE') then
    raise exception 'FALHOU: anon ou authenticated executa';
  end if;
  if not has_function_privilege('service_role', c_f, 'EXECUTE') then
    raise exception 'FALHOU: service_role não executa';
  end if;
  if (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = to_regprocedure(c_f)) is not true then
    raise exception 'FALHOU: sem security definer com search_path vazio';
  end if;
end $$;

insert into public.organizations (id, tenant_id, name, slug) values
  ('5a7e0000-0000-4000-8000-0000000000b1', '5a7e0000-0000-4000-8000-0000000000b1', 'Loja Exemplo', 'check-vistos-b1'),
  ('5a7e0000-0000-4000-8000-0000000000b2', '5a7e0000-0000-4000-8000-0000000000b2', 'Loja Modelo', 'check-vistos-b2');

-- Um visitante por número, com uma visita dele.
create temp table q (loja uuid, n int, visitante uuid default gen_random_uuid(), visita uuid default gen_random_uuid()) on commit drop;
insert into q (loja, n) select '5a7e0000-0000-4000-8000-0000000000b1', g from generate_series(1, 20) g;
insert into q (loja, n) select '5a7e0000-0000-4000-8000-0000000000b2', g from generate_series(1, 20) g;
insert into public.journey_visitors (id, tenant_id, visitor_key) select visitante, loja, lpad(n::text, 26, '0') from q;
insert into public.journey_visits (id, tenant_id, visit_key, visitor_id, started_at, landing_host, landing_path, surface, kind, consent, origin)
select visita, loja, lpad(n::text, 26, '0'), visitante, '2026-03-10 00:00:00-03', 'loja-exemplo.com.br', '/', 'site', 'direto', 'pode', 'etiqueta'
  from q;

create function pg_temp.viu(p_loja uuid, p_n int, p_produto text, p_quando timestamptz, p_tipo text default 'produto') returns void
language sql as $$
  insert into public.journey_events (tenant_id, visit_id, event_key, kind, at, host, path, product)
  select q.loja, q.visita, gen_random_uuid()::text, p_tipo, p_quando, 'loja-exemplo.com.br', '/produto/kit', p_produto
    from pg_temp.q q where q.loja = p_loja and q.n = p_n;
$$;

do $$
declare
  c_loja constant uuid := '5a7e0000-0000-4000-8000-0000000000b1';
  c_outra constant uuid := '5a7e0000-0000-4000-8000-0000000000b2';
  -- 00:10 em Brasília (03:10 UTC): a meia hora atravessa a virada do dia.
  c_agora constant timestamptz := '2026-03-10 03:10:00+00';
  r jsonb;
begin
  -- Hoje, na meia hora: 1 (duas vezes, por SKU e por nome) e 2.
  perform pg_temp.viu(c_loja, 1, '101', '2026-03-10 00:05:00-03');
  perform pg_temp.viu(c_loja, 1, 'Kit Exemplo', '2026-03-10 00:06:00-03');
  perform pg_temp.viu(c_loja, 2, '102', '2026-03-10 00:00:00-03');
  -- Ontem, mas na meia hora: conta em `agora`, não em `hoje`.
  perform pg_temp.viu(c_loja, 3, '101', '2026-03-09 23:50:00-03');
  -- Fora: antes da meia hora e de ontem; outro produto; outro tipo; depois de agora; outra loja.
  perform pg_temp.viu(c_loja, 4, '101', '2026-03-09 23:39:00-03');
  perform pg_temp.viu(c_loja, 5, '999', '2026-03-10 00:05:00-03');
  perform pg_temp.viu(c_loja, 6, '101', '2026-03-10 00:05:00-03', 'sacola');
  perform pg_temp.viu(c_loja, 7, '101', '2026-03-10 00:11:00-03');
  perform pg_temp.viu(c_outra, 8, '101', '2026-03-10 00:05:00-03');

  r := public.journey_product_viewers(c_loja, array['101', '102', 'Kit Exemplo'], c_agora);
  if r is distinct from '{"agora":3,"hoje":2}'::jsonb then
    raise exception 'FALHOU: virada do dia %', r;
  end if;

  -- Mais tarde: a meia hora esvazia, o dia continua.
  r := public.journey_product_viewers(c_loja, array['101', '102', 'Kit Exemplo'], c_agora + interval '2 hours');
  if r is distinct from '{"agora":0,"hoje":3}'::jsonb then
    raise exception 'FALHOU: depois %', r;
  end if;

  r := public.journey_product_viewers(c_loja, array[]::text[], c_agora);
  if r is distinct from '{"agora":0,"hoje":0}'::jsonb then
    raise exception 'FALHOU: sem produto %', r;
  end if;
end $$;

-- Com volume, a leitura vai pelo índice de (tenant_id, product, at).
insert into public.journey_events (tenant_id, visit_id, event_key, kind, at, host, path, product)
select q.loja, q.visita, 'v' || g || '-' || q.n, 'produto', timestamptz '2026-03-10 03:00:00+00' - make_interval(mins => g),
       'loja-exemplo.com.br', '/produto/kit', (200 + g % 500)::text
  from q, generate_series(1, 1500) g
 where q.loja = '5a7e0000-0000-4000-8000-0000000000b1';
analyze public.journey_events;

do $$
declare
  v_antes bigint := pg_stat_get_xact_numscans('public.journey_events_product_idx'::regclass);
begin
  perform public.journey_product_viewers('5a7e0000-0000-4000-8000-0000000000b1', array['201'], '2026-03-10 03:10:00+00');
  if (pg_stat_get_xact_numscans('public.journey_events_product_idx'::regclass) <= v_antes) is not false then
    raise exception 'FALHOU: a contagem não usou journey_events_product_idx';
  end if;
end $$;

rollback;

select 'ok' as r;
