-- Jornada V8: a visita feita depois da compra não conta como caminho até ela.
--
-- O relatório ligava ao pedido toda visita do mesmo dia, antes ou depois dele. Quem comprava de manhã e à tarde abria a
-- página do grupo entrava como venda do funil do grupo. Agora conta a visita que começou até a hora em que o pedido com
-- certeza já existia: a dele ou a do pagamento, a que vier antes, mais os 5 minutos que o relógio do navegador pode estar
-- adiantado. O pedido que só tem o dia (12:00 em ponto de São Paulo, lib/bling/classificar.ts) vale até o fim dele.
--
-- É a conta de pedidoFeitoAte(), em lib/jornada/credito.ts, que dá o crédito da venda: as duas mudam juntas. Só o corpo de
-- uma função; o último era o de 20261224230000_jornada_relatorio.sql. Conferência: infra/tests/jornada-relatorio-check.sql.
create or replace function public.journey_rel_sale_visits(p_tenant uuid, p_ini timestamptz, p_fim timestamptz, p_compras text)
returns table (venda uuid, paga boolean, valor numeric, quem uuid, visita uuid, conhecida boolean, em timestamptz, did text[], pages text[])
language sql
stable
rows 10000
set search_path = ''
as $$
  with v as materialized (
    select x.venda, x.paga, x.valor, x.quem,
           d.dia - coalesce((select j.window_days from public.journey_sites j where j.tenant_id = p_tenant), 90) * interval '1 day' as de,
           -- Sem a hora do pagamento (só a Yampi diz), o `least` fica com a do pedido.
           least(case when x.em = d.dia + interval '12 hours' then d.dia + interval '1 day' - interval '1 millisecond' else x.em end,
                 s.paid_at) + interval '5 minutes' as ate
      from public.journey_rel_sales(p_tenant, p_ini, p_fim, 'ultimo', p_compras) x
      cross join lateral (select date_trunc('day', x.em at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo' as dia) d
      -- Venda com pessoa ou navegador sempre tem linha na Jornada: nenhuma se perde aqui.
      join public.journey_sales s on s.tenant_id = p_tenant and s.id = x.venda
     where x.quem is not null
  )
  select v.venda, v.paga, v.valor, v.quem, w.id, w.person_id is not null, w.started_at, w.did, w.pages
    from v
    cross join lateral (
      select a.id, a.person_id, a.started_at, a.did, a.pages from public.journey_visits a
       where a.tenant_id = p_tenant and a.person_id = v.quem and a.origin <> 'retroativo'
         and a.started_at >= v.de and a.started_at <= v.ate
      union all
      select a.id, a.person_id, a.started_at, a.did, a.pages from public.journey_visits a
       where a.tenant_id = p_tenant and a.visitor_id = v.quem and a.person_id is null and a.origin <> 'retroativo'
         and a.started_at >= v.de and a.started_at <= v.ate) w;
$$;

revoke all on function public.journey_rel_sale_visits(uuid, timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.journey_rel_sale_visits(uuid, timestamptz, timestamptz, text) to service_role;
