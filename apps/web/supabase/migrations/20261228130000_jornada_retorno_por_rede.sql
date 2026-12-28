-- 2026-12-28 — Jornada, T6: o gasto e a venda de cada rede de anúncio no relatório, para o retorno só contar a rede que tem
-- o gasto lido. Só a chave `anuncios` é nova: o resto do corpo é o de 20261225200000_jornada_conversa.sql.
--
-- Idempotente. O gate de drift não vê corpo de função: conferir com infra/tests/jornada-retorno-check.sql.
create or replace function public.journey_report(
  p_tenant uuid, p_de date, p_ate date, p_funil text, p_faixas text[], p_credito text, p_compras text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set jit = off
set plan_cache_mode = force_custom_plan
as $$
declare
  a           record;
  v_ini_antes timestamptz;
  v_gasto     numeric;
  v_google    numeric;
  v_meta      numeric;
  v_do_funil  numeric;
  v_faixas    jsonb;
  v_resultado jsonb;
begin
  select * into a from public.journey_rel_open(p_tenant, p_de, p_ate, p_funil, p_faixas, p_credito, p_compras);
  -- "Chamaram no WhatsApp" é a do funil WhatsApp 1 a 1; no Catálogo a faixa é mesmo o toque.
  if p_funil = 'x1' then p_faixas := array_replace(p_faixas, 'whatsapp', 'chamou'); end if;
  v_ini_antes := (p_de - (p_ate - p_de + 1))::timestamp at time zone 'America/Sao_Paulo';

  select coalesce(sum(s.cost), 0), coalesce(sum(s.cost) filter (where s.platform = 'google'), 0),
         coalesce(sum(s.cost) filter (where s.platform = 'meta'), 0)
    into v_gasto, v_google, v_meta
    from public.journey_spend(p_tenant, p_de, p_ate) s;
  if p_funil = 'todos' then
    v_do_funil := v_gasto;
  else
    select coalesce(round(sum(c.custo), 2), 0) into v_do_funil
      from public.journey_visits v
      join public.journey_rel_visit_cost(p_tenant, p_de, p_ate) c
        on c.ad_id = concat_ws('|', v.ad_id, case when v.adset ~ '^[0-9]{10,25}$' then v.adset end)
       and c.campanha = coalesce(v.campaign, '')
     where v.tenant_id = p_tenant and v.origin <> 'retroativo' and v.started_at >= a.ini and v.started_at < a.fim
       and v.landing_host || v.landing_path = any (a.paginas);
  end if;

  select jsonb_agg((select count(*) from unnest(c.f) as x(n) where x.n >= i.n) order by i.n) into v_faixas
    from (select coalesce(array_agg(k.faixa), '{}') as f
            from public.journey_rel_cone(p_tenant, a.ini, a.fim, a.paginas, p_faixas, p_compras) k) c,
         generate_series(1, cardinality(p_faixas)) as i(n);

  with
  vendas as materialized (select * from public.journey_rel_sales(p_tenant, a.ini, a.fim, p_credito, p_compras)),
  vistas as materialized (select * from public.journey_rel_sale_visits(p_tenant, a.ini, a.fim, p_compras)),
  -- Cada venda uma vez em cada funil por onde a pessoa passou antes dela.
  no_funil as materialized (
    select distinct 'todos'::text as funil, x.venda from vistas x
    union
    select g.funil, x.venda from vistas x cross join lateral unnest(x.pages) as u(pagina)
      join public.journey_rel_pages(p_tenant) g on g.pagina = u.pagina
  ),
  funis as (
    select f.chave, null::text as nome, f.ordem
      from unnest(array['todos', 'vip', 'x1', 'loja', 'catalogo', 'quiz', 'bio']) with ordinality as f(chave, ordem)
    union all
    select f.x ->> 'chave', left(f.x ->> 'nome', 80), 100 + f.ordem
      from public.journey_sites s cross join lateral jsonb_array_elements(s.custom_funnels) with ordinality as f(x, ordem)
     where s.tenant_id = p_tenant and f.x ->> 'chave' ~ '^f_[a-z0-9_-]{1,40}$'
  ),
  do_funil as (
    select count(*) as pedidos, coalesce(sum(v.valor) filter (where v.paga), 0) as vendido
      from vendas v join no_funil n on n.venda = v.venda and n.funil = p_funil
  ),
  total as (
    select count(*) as pedidos, count(*) filter (where v.paga) as pagos, coalesce(sum(v.valor) filter (where v.paga), 0) as vendido
      from vendas v
  ),
  -- Venda e visita paga por rede de anúncio. Os nomes de canal são os de lib/origem/classificar.ts: anúncio no WhatsApp é da
  -- Meta, e o resto (TikTok, fonte escrita pela loja) é 'outra'.
  de_anuncio as (
    select case when x.canal in ('Google', 'YouTube') then 'google'
                when x.canal in ('Meta', 'Instagram', 'Facebook', 'Threads', 'WhatsApp') then 'meta' else 'outra' end as rede,
           sum(x.vendido) as vendido, sum(x.pedidos) as pedidos, sum(x.visitas) as visitas
      from (select v.canal, case when v.paga then v.valor else 0 end as vendido, 1 as pedidos, 0 as visitas from vendas v where v.tipo = 'pago'
            union all
            select w.channel, 0, 0, 1 from public.journey_visits w
             where w.tenant_id = p_tenant and w.kind = 'pago' and w.origin <> 'retroativo'
               and w.started_at >= a.ini and w.started_at < a.fim) x
     group by 1
  )
  select jsonb_build_object(
    'vendido', t.vendido, 'pagos', t.pagos, 'abertos', t.pedidos - t.pagos, 'gasto', v_gasto,
    'anterior', (select jsonb_build_object('vendido', coalesce(sum(x.valor), 0), 'pagos', count(*))
                   from public.journey_rel_sales(p_tenant, v_ini_antes, a.ini, p_credito, p_compras) x where x.paga),
    'certeza', (select jsonb_object_agg(c.nome, coalesce((select sum(v.valor) from vendas v where v.paga and v.certeza = c.nome), 0))
                  from unnest(array['confirmada', 'telefone', 'declarada', 'nenhuma']) as c(nome)),
    'tipos', coalesce((
      select jsonb_agg(jsonb_build_object('tipo', x.tipo, 'valor', x.valor, 'pedidos', x.pedidos)
                       order by array_position(array['pago', 'organico', 'grupo', 'direto', 'indefinido', 'sem'], x.tipo))
        from (select v.tipo, coalesce(sum(v.valor) filter (where v.paga), 0) as valor, count(*) as pedidos from vendas v group by v.tipo) x
    ), '[]'::jsonb),
    'dias', coalesce((
      select jsonb_agg(jsonb_build_object('dia', x.dia, 'tipo', x.tipo, 'valor', x.valor) order by x.dia,
                       array_position(array['pago', 'organico', 'grupo', 'direto', 'indefinido', 'sem'], x.tipo))
        from (select (v.em at time zone 'America/Sao_Paulo')::date as dia, v.tipo, sum(v.valor) as valor
                from vendas v where v.paga group by 1, 2) x
    ), '[]'::jsonb),
    'funis', (
      select jsonb_agg(jsonb_build_object('chave', f.chave, 'nome', f.nome, 'vendido', coalesce((
                 select sum(v.valor) from vendas v join no_funil n on n.venda = v.venda and n.funil = f.chave where v.paga), 0)) order by f.ordem)
        from funis f),
    'doFunil', jsonb_build_object('vendido', d.vendido, 'pedidos', d.pedidos, 'gasto', v_do_funil),
    'faixas', v_faixas,
    -- `conta`: nula sem conta conectada; falsa quando o gasto dela não soma ou não foi lido até o fim do período (com os 2
    -- dias de folga de lib/jornada/fontes.ts). Basta uma conta em dia por rede: a que a loja trocou continua na tabela. O
    -- gasto lançado à mão só está no `gasto` de cima: não se sabe de que rede ele é.
    'anuncios', (
      select jsonb_object_agg(r.rede, jsonb_build_object('conta', c.em_dia, 'gasto', r.gasto, 'vendido', coalesce(n.vendido, 0),
                                                         'pedidos', coalesce(n.pedidos, 0), 'visitas', coalesce(n.visitas, 0)))
        from (values ('google', v_google), ('meta', v_meta), ('outra', 0)) as r(rede, gasto)
        left join (select k.platform, coalesce(bool_or(k.counts and k.last_sync_at >= least(a.fim, now() - interval '2 days')), false) as em_dia
                     from public.ad_accounts k where k.tenant_id = p_tenant group by k.platform) c on c.platform = r.rede
        left join de_anuncio n on n.rede = r.rede),
    'fora', case when p_funil = 'todos' then jsonb_build_object('pedidos', t.pedidos - d.pedidos, 'valor', t.vendido - d.vendido) end)
    into v_resultado
    from total t, do_funil d;
  return v_resultado || jsonb_strip_nulls(jsonb_build_object('conversas', public.journey_rel_talks(p_tenant, a.ini, a.fim)));
end;
$$;
revoke all on function public.journey_report(uuid, date, date, text, text[], text, text) from public, anon, authenticated;
grant execute on function public.journey_report(uuid, date, date, text, text[], text, text) to service_role;
