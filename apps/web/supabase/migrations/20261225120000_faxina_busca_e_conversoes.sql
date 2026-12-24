-- 2026-12-25 — Jornada: a journey_clean do C2a (20261225080000, conversões) com a busca de graça do G3
-- (20261225100000). Os dois PRs partiram do corpo do V2d; sem este arquivo, um apagaria a faxina do outro.
-- Idempotente. O gate de drift não vê corpo de função: conferir com infra/tests/jornada-busca-check.sql.

create or replace function public.journey_clean(p_dias_evento int, p_dias_visita int, p_limite int)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_loja       uuid;
  v_n          integer;
  v_eventos    integer := 0;
  v_visitas    integer := 0;
  v_visitantes integer := 0;
  v_vendas     integer := 0;
  v_paginas    integer := 0;
  v_termos     integer := 0;
  v_cliques    integer := 0;
  v_conversoes integer := 0;
  v_buscas     integer := 0;
  v_ate_pagina timestamptz;
  v_ate_evento timestamptz;
  v_ate_visita timestamptz;
  v_ate_dia    date;
begin
  if coalesce(p_dias_evento, 0) < 1 or coalesce(p_dias_visita, 0) < 1 or coalesce(p_limite, 0) < 1 then
    raise exception 'prazo_invalido';
  end if;
  -- Uma faxina por vez: duas se travariam (uma apaga o evento, a outra apaga a visita, que leva o evento junto).
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('journey_clean', 0)) then
    return jsonb_build_object('eventos', 0, 'visitas', 0, 'visitantes', 0, 'vendas', 0, 'paginas', 0,
                              'termos', 0, 'cliques', 0, 'conversoes', 0, 'buscas', 0);
  end if;
  v_ate_evento := now() - make_interval(days => p_dias_evento);
  v_ate_visita := now() - make_interval(days => p_dias_visita);
  v_ate_dia := (v_ate_visita at time zone 'America/Sao_Paulo')::date;

  -- Loja por loja para usar os índices, que começam por tenant_id.
  for v_loja in select o.id from public.organizations o order by o.id loop
    -- Apagar visitante solta a ligação na venda dele: sem esta trava, a faxina e uma junção se esperariam em círculo.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_sales:' || v_loja::text, 0));

    delete from public.journey_events e where e.id in (
      select j.id from public.journey_events j
       where j.tenant_id = v_loja and j.at < v_ate_evento
       order by j.at limit p_limite - v_eventos for update skip locked);
    get diagnostics v_n = row_count;
    v_eventos := v_eventos + v_n;

    delete from public.journey_visits v where v.id in (
      select w.id from public.journey_visits w
       where w.tenant_id = v_loja and w.started_at < v_ate_visita and w.last_at < v_ate_visita
       order by w.started_at limit p_limite - v_visitas for update skip locked);
    get diagnostics v_n = row_count;
    v_visitas := v_visitas + v_n;

    delete from public.journey_visitors g where g.id in (
      select h.id from public.journey_visitors h
       where h.tenant_id = v_loja and h.last_seen_at < v_ate_visita and h.consent <> 'so_medir'
         and not exists (select 1 from public.journey_visits v where v.tenant_id = v_loja and v.visitor_id = h.id)
       order by h.id limit p_limite - v_visitantes for update skip locked);
    get diagnostics v_n = row_count;
    v_visitantes := v_visitantes + v_n;

    -- Venda que perdeu os três ids (a lançada à mão que a loja apagou) não conta em lugar nenhum. Espera o crédito das
    -- outras compras da pessoa ser refeito, que é quando a segunda vira a primeira.
    with soltas as materialized (
      select t.id from public.journey_sales t
       where t.tenant_id = v_loja and t.order_id is null and t.bling_order_id is null and t.yampi_order_id is null
         and (t.person_id is null or t.credited_at is not null or t.updated_at < now() - interval '7 days')
       order by t.id limit p_limite - v_vendas for update skip locked)
    delete from public.journey_sales s using soltas where s.id = soltas.id;
    get diagnostics v_n = row_count;
    v_vendas := v_vendas + v_n;

    -- Página que a etiqueta achou sozinha, em que a loja nunca mexeu e que ninguém visita. Espera a vida da visita, para
    -- a visita guardada não sair do funil dela; perto do teto de 500 páginas, só a do evento, para liberar o lugar que
    -- endereço inventado ocupa.
    v_ate_pagina := case when (select count(*) from public.journey_pages g where g.tenant_id = v_loja) > 400
                         then v_ate_evento else v_ate_visita end;
    -- "materialized": lida de novo a cada linha, a subconsulta com limite apagaria além dele.
    with paradas as materialized (
      select h.host, h.path from public.journey_pages h
       where h.tenant_id = v_loja and h.source = 'auto' and not h.ignored and h.form in ('nenhum', 'achado')
         and h.last_seen_at < v_ate_pagina
       order by h.host, h.path limit p_limite - v_paginas for update skip locked)
    delete from public.journey_pages g using paradas
     where g.tenant_id = v_loja and g.host = paradas.host and g.path = paradas.path;
    get diagnostics v_n = row_count;
    v_paginas := v_paginas + v_n;

    -- O que a pessoa digitou no Google pode ter nome de gente, e o clique aponta a visita: vivem o mesmo que ela.
    with vencidos as materialized (
      select d.day, d.campaign_id, d.adset_id, d.term from public.search_terms_daily d
       where d.tenant_id = v_loja and d.day < v_ate_dia
       order by d.day limit p_limite - v_termos for update skip locked)
    delete from public.search_terms_daily t using vencidos x
     where t.tenant_id = v_loja and (t.day, t.campaign_id, t.adset_id, t.term) = (x.day, x.campaign_id, x.adset_id, x.term);
    get diagnostics v_n = row_count;
    v_termos := v_termos + v_n;

    with vencidos as materialized (
      select d.gclid from public.google_click_keywords d
       where d.tenant_id = v_loja and d.day < v_ate_dia
       order by d.day limit p_limite - v_cliques for update skip locked)
    delete from public.google_click_keywords k using vencidos where k.tenant_id = v_loja and k.gclid = vencidos.gclid;
    get diagnostics v_n = row_count;
    v_cliques := v_cliques + v_n;

    with vencidas as materialized (
      select q.id from public.conversion_outbox q
       where q.tenant_id = v_loja and q.occurred_at < v_ate_visita
       order by q.occurred_at limit p_limite - v_conversoes for update skip locked)
    delete from public.conversion_outbox o using vencidas where o.tenant_id = v_loja and o.id = vencidas.id;
    get diagnostics v_n = row_count;
    v_conversoes := v_conversoes + v_n;

    with vencidas as materialized (
      select d.day, d.page, d.query from public.organic_queries_daily d
       where d.tenant_id = v_loja and d.day < ((now() at time zone 'America/Sao_Paulo') - interval '16 months')::date
       order by d.day limit p_limite - v_buscas for update skip locked)
    delete from public.organic_queries_daily q using vencidas x
     where q.tenant_id = v_loja and (q.day, q.page, q.query) = (x.day, x.page, x.query);
    get diagnostics v_n = row_count;
    v_buscas := v_buscas + v_n;
  end loop;

  return jsonb_build_object('eventos', v_eventos, 'visitas', v_visitas, 'visitantes', v_visitantes,
                            'vendas', v_vendas, 'paginas', v_paginas, 'termos', v_termos, 'cliques', v_cliques,
                            'conversoes', v_conversoes, 'buscas', v_buscas);
end;
$$;
comment on function public.journey_clean(int, int, int) is
  'Jornada: apaga evento e visita vencidos e o visitante que ficou sem visita, menos o de quem respondeu "só medir"; a venda sem nenhum id e a página achada que ninguém visita; o termo e o clique do Google e a conversão tão velhos quanto a visita; a busca de graça com mais de 16 meses. Só service_role (cron).';
revoke all on function public.journey_clean(int, int, int) from public, anon, authenticated;
grant execute on function public.journey_clean(int, int, int) to service_role;
