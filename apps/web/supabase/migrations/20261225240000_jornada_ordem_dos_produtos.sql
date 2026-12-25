-- 2026-12-25: Jornada, tela Produtos: a ordem e os textos da vitrine são gravados separados. Antes, cada gravação
-- trocava o showcase inteiro pelo que a aba tinha, e uma aba apagava o que a outra acabara de salvar. Contrato em
-- apps/web/system/jornada/A1-ordem-dos-produtos.md. Cada função é um UPDATE só: a troca é atômica na linha.
--
-- Só funções, idempotente. ACL e corpo: infra/tests/jornada-ordem-dos-produtos-check.sql.

-- 1) Só a chave `ordem`, em vários SKUs de uma vez. p_ordens = [{"sku": "101", "ordem": 10}, ...], sem SKU repetido.
--    Devolve os SKUs gravados (um array, para o teto de linhas do PostgREST não cortar).
create or replace function public.journey_product_order(p_tenant uuid, p_ordens jsonb)
returns text[]
language sql
security definer
set search_path = ''
as $$
  with gravados as (
    update public.store_products p
       set showcase = p.showcase || pg_catalog.jsonb_build_object('ordem', x.ordem)
      from pg_catalog.jsonb_to_recordset(p_ordens) as x(sku bigint, ordem integer)
     where p.tenant_id = p_tenant and p.sku_id = x.sku
    returning p.sku_id
  )
  select coalesce(pg_catalog.array_agg(g.sku_id::text), '{}') from gravados g;
$$;

-- 2) A vitrine sem a ordem: a `ordem` que está no banco fica. Devolve a vitrine que ficou; null = a loja não tem o SKU.
create or replace function public.journey_product_showcase(p_tenant uuid, p_sku bigint, p_vitrine jsonb)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  update public.store_products p
     set showcase = p_vitrine || pg_catalog.jsonb_build_object('ordem', p.showcase -> 'ordem')
   where p.tenant_id = p_tenant and p.sku_id = p_sku
  returning p.showcase;
$$;

revoke all on function public.journey_product_order(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.journey_product_order(uuid, jsonb) to service_role;
revoke all on function public.journey_product_showcase(uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.journey_product_showcase(uuid, bigint, jsonb) to service_role;
