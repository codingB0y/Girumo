-- 2026-12-25: Jornada F6: quantas pessoas viram um produto, para a linha de cima da página dele. Contrato em
-- apps/web/system/jornada/F6-pessoas-vendo.md. Conta visitantes diferentes, só do evento `produto`: na última meia hora
-- e desde a meia-noite de Brasília.
--
-- `p_skus` é o que a etiqueta grava em `journey_events.product` para este produto: os SKUs e, com mais de um tamanho,
-- o nome. Vai pelo índice journey_events_product_idx (tenant_id, product, at).
--
-- Só a função, idempotente. ACL, corpo e plano: infra/tests/jornada-quem-viu-check.sql.

create or replace function public.journey_product_viewers(p_tenant uuid, p_skus text[], p_agora timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with limites as (
    select p_agora - interval '30 minutes' as meia_hora,
           pg_catalog.date_trunc('day', p_agora at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo' as hoje
  )
  select pg_catalog.jsonb_build_object(
           'agora', count(distinct v.visitor_id) filter (where e.at > l.meia_hora),
           'hoje', count(distinct v.visitor_id) filter (where e.at >= l.hoje))
    from limites l
    join public.journey_events e
      on e.tenant_id = p_tenant and e.product = any (p_skus)
     and e.at >= least(l.meia_hora, l.hoje) and e.at <= p_agora
     and e.kind = 'produto'
    join public.journey_visits v on v.tenant_id = e.tenant_id and v.id = e.visit_id;
$$;

revoke all on function public.journey_product_viewers(uuid, text[], timestamptz) from public, anon, authenticated;
grant execute on function public.journey_product_viewers(uuid, text[], timestamptz) to service_role;
