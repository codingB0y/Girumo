-- 2026-12-24 — Jornada, T1: o relatório (contrato em "Relatório (T1)" de
-- docs/superpowers/plans/2026-12-23-jornada-00-indice.md; ficha em 2026-12-23-jornada-entrega-1-funil.md).
--
-- Seis funções do contrato e as journey_rel_*, que elas repartem. Só leitura. Depende de
-- 20261224120000_jornada_rastro.sql e de 20261224200000_jornada_vendas.sql.
--
-- Idempotente. O gate de drift não vê ACL nem corpo de função: conferir com infra/tests/jornada-relatorio-check.sql.
--
-- O vendido parte de orders: valor e data saem de lá, com ou sem linha na Jornada. "Quem" é a pessoa ou, sem ela, o
-- navegador. Visita medida = a que a etiqueta ou o servidor viu; a retroativa só dá crédito. Período em dia de São Paulo.
-- jit = off e force_custom_plan nas três pesadas: compilar o plano custava dois terços do tempo, e da sexta chamada da
-- conexão em diante o plano genérico levava o triplo.

-- 1) Nome de campanha sem diferença de maiúscula e espaço.
create or replace function public.journey_campaign_key(p_campaign text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(lower(btrim(regexp_replace(p_campaign, '\s+', ' ', 'g'))), '');
$$;

-- journey_ad_match roda uma vez por campanha distinta das visitas, que vem da URL: sem o índice, cada uma relia todo o gasto.
create index if not exists ad_spend_campaign_key_idx
  on public.ad_spend (tenant_id, public.journey_campaign_key(utm_campaign), utm_campaign);

-- 2) O gasto. campaign é uma grafia só por campanha, a mesma que journey_ad_match devolve: é por ela que os dois se juntam.
create or replace function public.journey_spend(p_tenant uuid, p_de date, p_ate date)
returns table (platform text, campaign_id text, campaign text, adset_id text, adset text, ad_id text, ad text, cost numeric)
language sql
stable
security definer
set search_path = ''
as $$
  -- Lançamento de 30 dias num período que pega 7 deles entra como valor × 7/30, como em attribution_report.
  select 'manual'::text, null::text, min(g.nome), null::text, null::text, null::text, null::text,
         round(sum(g.amount * ((least(g.ends_on, p_ate) - greatest(g.starts_on, p_de) + 1)::numeric
                               / (g.ends_on - g.starts_on + 1))), 2)
    from (select s.*, public.journey_campaign_key(s.utm_campaign) as chave,
                 min(s.utm_campaign) over (partition by public.journey_campaign_key(s.utm_campaign)) as nome
            from public.ad_spend s where s.tenant_id = p_tenant) g
   where g.starts_on <= p_ate and g.ends_on >= p_de
   group by g.chave;
$$;
comment on function public.journey_spend(uuid, date, date) is
  'Jornada: a única fonte de gasto dos relatórios, por campanha no período. Hoje lê ad_spend. Só service_role.';

create or replace function public.journey_ad_match(p_tenant uuid, p_ad_id text, p_campaign text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  with alvo as materialized (select public.journey_campaign_key(p_campaign) as chave)
  select min(s.utm_campaign) from public.ad_spend s, alvo
   where s.tenant_id = p_tenant and public.journey_campaign_key(s.utm_campaign) = alvo.chave;
$$;
comment on function public.journey_ad_match(uuid, text, text) is
  'Jornada: o journey_spend.campaign a que uma visita ou um crédito pertence; nulo quando não há gasto lançado. Só service_role.';

-- 3) As páginas de cada funil. O dono da resposta é journey_pages.funnel; o funil próprio traz a lista dele em
--    journey_sites.custom_funnels: [{ chave: "f_…", nome, paginas: ["host/caminho", …] }].
create or replace function public.journey_rel_pages(p_tenant uuid)
returns table (funil text, pagina text)
language sql
stable
set search_path = ''
as $$
  select g.funnel, g.host || g.path from public.journey_pages g
   where g.tenant_id = p_tenant and g.funnel <> 'todos' and not g.ignored
  union
  select f.x ->> 'chave', p.pagina
    from public.journey_sites s
    cross join lateral jsonb_array_elements(s.custom_funnels) as f(x)
    cross join lateral jsonb_array_elements_text(
      case when jsonb_typeof(f.x -> 'paginas') = 'array' then f.x -> 'paginas' else '[]'::jsonb end) as p(pagina)
   where s.tenant_id = p_tenant and f.x ->> 'chave' ~ '^f_[a-z0-9_-]{1,40}$'
     and not exists (select 1 from public.journey_pages g where g.tenant_id = p_tenant and g.ignored and g.host || g.path = p.pagina);
$$;

-- 4) Confere os parâmetros e devolve o período em instantes e as páginas do funil (nulo = a loja toda).
create or replace function public.journey_rel_open(
  p_tenant uuid, p_de date, p_ate date, p_funil text, p_faixas text[], p_credito text, p_compras text)
returns table (ini timestamptz, fim timestamptz, paginas text[])
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_tenant is null or p_de is null or p_ate is null or p_de > p_ate then
    raise exception 'periodo invalido' using errcode = '22023';
  end if;
  if p_ate - p_de > 400 then
    raise exception 'periodo invalido: mais de 400 dias' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_tenant) then
    raise exception 'loja inexistente' using errcode = '22023';
  end if;
  if (p_credito in ('ultimo', 'primeiro')) is not true then
    raise exception 'credito invalido' using errcode = '22023';
  end if;
  if (p_compras in ('todas', 'primeira', 'recompra')) is not true then
    raise exception 'compras invalido' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_faixas), 0) not between 1 and 10 or array_position(p_faixas, null) is not null
     or not p_faixas <@ array['visita', 'interesse', 'clique', 'produto', 'sacola', 'checkout', 'form', 'chat', 'whatsapp',
                              'conversa', 'grupo', 'contato', 'grupo_entrada', 'pedido', 'pago'] then
    raise exception 'faixa invalida' using errcode = '22023';
  end if;
  if (p_funil in ('todos', 'vip', 'x1', 'loja', 'catalogo', 'quiz', 'bio')) is not true and not exists (
       select 1 from public.journey_sites s, jsonb_array_elements(s.custom_funnels) as f(x)
        where s.tenant_id = p_tenant and f.x ->> 'chave' = p_funil and p_funil ~ '^f_[a-z0-9_-]{1,40}$') then
    raise exception 'funil invalido' using errcode = '22023';
  end if;
  ini := p_de::timestamp at time zone 'America/Sao_Paulo';
  fim := (p_ate + 1)::timestamp at time zone 'America/Sao_Paulo';
  if p_funil <> 'todos' then
    paginas := array(select g.pagina from public.journey_rel_pages(p_tenant) g where g.funil = p_funil);
  end if;
  return next;
end;
$$;

-- 5) Os pedidos do período. Tudo o que está em orders é venda paga. Do que só a Jornada conhece, a cancelada e a linha
--    sem id nenhum ficam fora; a paga na Yampi soma em loja sem Bling e, com ele, espera em aberto a venda chegar.
create or replace function public.journey_rel_sales(p_tenant uuid, p_ini timestamptz, p_fim timestamptz, p_credito text, p_compras text)
returns table (venda uuid, pedido uuid, em timestamptz, valor numeric, paga boolean, quem uuid, conhecida boolean, itens jsonb,
               certeza text, tipo text, canal text, campanha text, anuncio_id text, palavra text)
language sql
stable
rows 2000
set search_path = ''
as $$
  with t as (
    select o.id as pedido, o.created_at as em, o.value as valor, true as paga, s.id as sale
      from public.orders o
      left join public.journey_sales s on s.order_id = o.id and s.tenant_id = p_tenant
     where o.tenant_id = p_tenant and o.created_at >= p_ini and o.created_at < p_fim
    union all
    select null, s.sold_at, s.value,
           s.status = 'paga' and s.bling_order_id is null and not exists (
             select 1 from public.bling_connections b where b.tenant_id = p_tenant and b.status = 'ativa'),
           s.id
      from public.journey_sales s
     where s.tenant_id = p_tenant and s.sold_at >= p_ini and s.sold_at < p_fim and s.order_id is null
       and num_nonnulls(s.bling_order_id, s.yampi_order_id) > 0 and s.status <> 'cancelada'
  )
  select coalesce(t.sale, t.pedido), t.pedido, t.em, t.valor, t.paga,
         coalesce(s.person_id, g.person_id, s.visitor_id), num_nonnulls(s.person_id, g.person_id) > 0, s.items,
         coalesce(c.certainty, 'nenhuma'), coalesce(c.kind, 'sem'), c.channel, c.campaign, c.ad_id, c.keyword
    from t
    left join public.journey_sales s on s.id = t.sale and s.tenant_id = p_tenant
    left join public.journey_visitors g on g.id = s.visitor_id and g.tenant_id = p_tenant
    left join public.journey_sale_credits c on c.sale_id = t.sale and c.model = p_credito and c.tenant_id = p_tenant
   where case p_compras when 'primeira' then s.first_purchase is true when 'recompra' then s.first_purchase is false else true end;
$$;

-- 6) As visitas medidas que vêm antes de cada pedido do período: até o fim do dia dele e dentro da janela da loja, o
--    mesmo corte do crédito. Pedido que não aparece aqui não tem visita medida antes.
create or replace function public.journey_rel_sale_visits(p_tenant uuid, p_ini timestamptz, p_fim timestamptz, p_compras text)
returns table (venda uuid, paga boolean, valor numeric, quem uuid, visita uuid, conhecida boolean, em timestamptz, did text[], pages text[])
language sql
stable
rows 10000
set search_path = ''
as $$
  with v as materialized (
    select x.venda, x.paga, x.valor, x.quem,
           date_trunc('day', x.em at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo' as dia,
           coalesce((select s.window_days from public.journey_sites s where s.tenant_id = p_tenant), 90) * interval '1 day' as janela
      from public.journey_rel_sales(p_tenant, p_ini, p_fim, 'ultimo', p_compras) x
     where x.quem is not null
  )
  select v.venda, v.paga, v.valor, v.quem, w.id, w.person_id is not null, w.started_at, w.did, w.pages
    from v
    cross join lateral (
      select a.id, a.person_id, a.started_at, a.did, a.pages from public.journey_visits a
       where a.tenant_id = p_tenant and a.person_id = v.quem and a.origin <> 'retroativo'
         and a.started_at >= v.dia - v.janela and a.started_at < v.dia + interval '1 day'
      union all
      select a.id, a.person_id, a.started_at, a.did, a.pages from public.journey_visits a
       where a.tenant_id = p_tenant and a.visitor_id = v.quem and a.person_id is null and a.origin <> 'retroativo'
         and a.started_at >= v.dia - v.janela and a.started_at < v.dia + interval '1 day') w;
$$;

-- 7) O cone: quem está nele e até que faixa chegou (a última de p_faixas que cumpre; quem chegou numa passou nas de cima).
create or replace function public.journey_rel_cone(
  p_tenant uuid, p_ini timestamptz, p_fim timestamptz, p_paginas text[], p_faixas text[], p_compras text)
returns table (quem uuid, conhecida boolean, faixa int, visitas int, primeira timestamptz, ultima timestamptz)
language sql
stable
rows 20000
set search_path = ''
as $$
  with
  das_vendas as materialized (
    select x.* from public.journey_rel_sale_visits(p_tenant, p_ini, p_fim, p_compras) x
     where p_paginas is null or x.pages && p_paginas
  ),
  contadas as materialized (
    select coalesce(v.person_id, v.visitor_id) as quem, v.person_id is not null as conhecida, v.started_at as em, v.did, true as no_periodo
      from public.journey_visits v
     where v.tenant_id = p_tenant and v.started_at >= p_ini and v.started_at < p_fim and v.origin <> 'retroativo'
       and (p_paginas is null or v.pages && p_paginas)
    union all
    -- Um pedido da mesma pessoa por visita basta; a repetida não muda nenhum máximo.
    select x.quem, x.conhecida, x.em, x.did, false from das_vendas x where x.em < p_ini
  ),
  -- Uma vez por combinação de did (são poucas dezenas), e não por visita.
  do_did as (
    select d.did, coalesce(max(f.n), 0)::int as n
      from (select distinct c.did from contadas c) d
      left join unnest(p_faixas) with ordinality as f(quando, n)
        on case f.quando
             when 'visita' then true
             when 'interesse' then d.did && array['produto', 'video', 'chat', 'sacola', 'frete', 'checkout', 'whatsapp', 'conversa']
             when 'contato' then false when 'grupo_entrada' then false when 'pedido' then false when 'pago' then false
             else f.quando = any (d.did) end
     group by d.did
  ),
  por_visita as (
    select c.quem, bool_or(c.conhecida) as conhecida, max(d.n) as n, count(*) filter (where c.no_periodo)::int as visitas,
           min(c.em) as primeira, max(c.em) as ultima
      from contadas c join do_did d on d.did = c.did group by c.quem
  ),
  por_pedido as (
    select x.quem, max(case when x.paga then coalesce(array_position(p_faixas, 'pago'), array_position(p_faixas, 'pedido'))
                            else array_position(p_faixas, 'pedido') end) as n
      from das_vendas x group by x.quem
  ),
  contatos as (
    select distinct k.person_id as quem from public.journey_keys k
     where k.tenant_id = p_tenant and k.kind in ('telefone', 'email') and 'contato' = any (p_faixas)
  ),
  entradas as materialized (
    select k.person_id as quem, l.entered_at as em
      from public.leads l
      join public.journey_keys k on k.tenant_id = p_tenant and k.kind = 'telefone' and not k.shared and k.value = public.phone_key(l.phone)
     where l.tenant_id = p_tenant and 'grupo_entrada' = any (p_faixas)
  ),
  no_grupo as (
    select distinct c.quem from contadas c
      join entradas e on e.quem = c.quem and e.em >= c.em and e.em <= c.em + interval '7 days'
     where c.conhecida
  )
  select v.quem, v.conhecida,
         greatest(v.n, p.n, case when c.quem is not null then array_position(p_faixas, 'contato') end,
                  case when g.quem is not null then array_position(p_faixas, 'grupo_entrada') end)::int,
         v.visitas, v.primeira, v.ultima
    from por_visita v
    left join por_pedido p on p.quem = v.quem
    left join contatos c on c.quem = v.quem
    left join no_grupo g on g.quem = v.quem;
$$;

-- 8) A campanha de cada visita medida do período, uma linha por combinação de anúncio e campanha, com o gasto que cabe a
--    cada visita: o da campanha dividido pelas visitas dela. É assim que ele se reparte por funil, página e origem sem
--    passar do total. custo é nulo quando não há gasto lançado. ad_id e campanha vêm '' no lugar de nulo, para a junção.
create or replace function public.journey_rel_visit_cost(p_tenant uuid, p_de date, p_ate date)
returns table (ad_id text, campanha text, chave text, nome text, custo numeric)
language sql
stable
rows 200
set search_path = ''
as $$
  with v as materialized (
    select coalesce(w.ad_id, '') as ad_id, coalesce(w.campaign, '') as campaign, count(*) as n
      from public.journey_visits w
     where w.tenant_id = p_tenant and w.origin <> 'retroativo' and num_nonnulls(w.ad_id, w.campaign) > 0
       and w.started_at >= p_de::timestamp at time zone 'America/Sao_Paulo'
       and w.started_at < (p_ate + 1)::timestamp at time zone 'America/Sao_Paulo'
     group by 1, 2
  ),
  m as materialized (select v.*, public.journey_ad_match(p_tenant, v.ad_id, v.campaign) as casada from v),
  g as (select s.campaign, sum(s.cost) as cost from public.journey_spend(p_tenant, p_de, p_ate) s group by s.campaign)
  select m.ad_id, m.campaign, public.journey_campaign_key(coalesce(m.casada, m.campaign)), btrim(coalesce(m.casada, m.campaign)),
         g.cost / sum(m.n) over (partition by m.casada)
    from m left join g on g.campaign = m.casada;
$$;

-- 9) O relatório.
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
  v_do_funil  numeric;
  v_faixas    jsonb;
  v_resultado jsonb;
begin
  select * into a from public.journey_rel_open(p_tenant, p_de, p_ate, p_funil, p_faixas, p_credito, p_compras);
  v_ini_antes := (p_de - (p_ate - p_de + 1))::timestamp at time zone 'America/Sao_Paulo';

  select coalesce(sum(s.cost), 0) into v_gasto from public.journey_spend(p_tenant, p_de, p_ate) s;
  if p_funil = 'todos' then
    v_do_funil := v_gasto;
  else
    select coalesce(round(sum(c.custo), 2), 0) into v_do_funil
      from public.journey_visits v
      join public.journey_rel_visit_cost(p_tenant, p_de, p_ate) c
        on c.ad_id = coalesce(v.ad_id, '') and c.campanha = coalesce(v.campaign, '')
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
    'fora', case when p_funil = 'todos' then jsonb_build_object('pedidos', t.pedidos - d.pedidos, 'valor', t.vendido - d.vendido) end)
    into v_resultado
    from total t, do_funil d;
  return v_resultado;
end;
$$;
comment on function public.journey_report(uuid, date, date, text, text[], text, text) is
  'Jornada: o vendido, as origens e o cone de um funil no período. As faixas saem como números, na ordem de p_faixas. Só service_role; a rota passa a loja da sessão.';

-- 10) Os cortes. Visita é a medida que começou no período; pedido segue o crédito (origem, campanha, palavra), as visitas
--     de antes dele (pagina, funil) ou os itens (produto). No corte funil vale a loja toda, como em funis do relatório.
create or replace function public.journey_breakdown(
  p_tenant uuid, p_de date, p_ate date, p_por text, p_funil text, p_credito text, p_compras text)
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
  v_resultado jsonb;
begin
  if (p_por in ('origem', 'campanha', 'pagina', 'funil', 'palavra', 'produto')) is not true then
    raise exception 'corte invalido' using errcode = '22023';
  end if;
  select * into a from public.journey_rel_open(p_tenant, p_de, p_ate, p_funil, array['visita'], p_credito, p_compras);
  if p_por = 'funil' then a.paginas := null; end if;

  with
  custos as materialized (select * from public.journey_rel_visit_cost(p_tenant, p_de, p_ate)),
  -- O custo só acompanha a visita que entrou por página do funil.
  visitas as materialized (
    select v.id, coalesce(v.person_id, v.visitor_id) as quem, v.person_id, coalesce(v.kind, 'indefinido') as tipo, v.channel as canal,
           c.chave as campanha, c.nome as campanha_nome, v.keyword as palavra, v.landing_host || v.landing_path as entrada, v.pages, v.products,
           'sacola' = any (v.did) as sacola,
           case when a.paginas is null or v.landing_host || v.landing_path = any (a.paginas) then c.custo end as custo
      from public.journey_visits v
      left join custos c on c.ad_id = coalesce(v.ad_id, '') and c.campanha = coalesce(v.campaign, '')
     where v.tenant_id = p_tenant and v.origin <> 'retroativo' and v.started_at >= a.ini and v.started_at < a.fim
       and (a.paginas is null or v.pages && a.paginas)
  ),
  vistas as materialized (
    select * from public.journey_rel_sale_visits(p_tenant, a.ini, a.fim, p_compras) x
     where (a.paginas is not null or p_por in ('pagina', 'funil')) and (a.paginas is null or x.pages && a.paginas)
  ),
  vendas as materialized (
    select v.* from public.journey_rel_sales(p_tenant, a.ini, a.fim, p_credito, p_compras) v
     where a.paginas is null or v.venda in (select x.venda from vistas x)
  ),
  funis as materialized (
    select g.funil, g.pagina, coalesce((
             select left(f.x ->> 'nome', 80) from public.journey_sites s cross join lateral jsonb_array_elements(s.custom_funnels) as f(x)
              where s.tenant_id = p_tenant and f.x ->> 'chave' = g.funil limit 1), g.funil) as nome
      from public.journey_rel_pages(p_tenant) g where p_por = 'funil'),
  ignoradas as materialized (
    select g.host || g.path as pagina from public.journey_pages g where g.tenant_id = p_tenant and g.ignored and p_por = 'pagina'),
  -- O que a etiqueta mandou como produto é o código ou o nome; o item da venda casa pelo código e, sem ele, pelo nome.
  vistos as materialized (
    select distinct lower(btrim(u.p)) as chave from visitas v cross join lateral unnest(v.products) as u(p) where p_por = 'produto'),
  itens_crus as materialized (
    select v.venda, v.paga, i.nome, i.sku, i.valor, lower(i.sku) as sku_chave
      from vendas v
      cross join lateral (
        select nullif(btrim(j.x ->> 'nome'), '') as nome, nullif(btrim(j.x ->> 'sku'), '') as sku,
               coalesce((j.x ->> 'quantidade')::numeric * (j.x ->> 'preco')::numeric, 0) as valor
          from jsonb_array_elements(v.itens) as j(x)
        union all
        select nullif(btrim(o.name), ''), null, o.quantity * o.unit_price from public.order_items o
         where o.tenant_id = p_tenant and o.order_id = v.pedido and coalesce(jsonb_array_length(v.itens), 0) = 0
        union all
        select null, null, v.valor
         where coalesce(jsonb_array_length(v.itens), 0) = 0
           and not exists (select 1 from public.order_items o where o.tenant_id = p_tenant and o.order_id = v.pedido)) i
     where p_por = 'produto'
  ),
  -- Fora do lateral: dentro dele, com muito nome de produto (vem da etiqueta, que é pública), a junção era refeita por venda.
  itens as materialized (
    select i.venda, i.paga, i.nome, i.sku, i.valor, coalesce(s.chave, lower(i.nome), i.sku_chave, 'itens_nao_lidos') as chave
      from itens_crus i left join vistos s on s.chave = i.sku_chave
  ),
  campanhas as materialized (
    select c.anuncio_id, c.campanha, public.journey_campaign_key(m.nome) as chave, btrim(m.nome) as nome
      from (select distinct coalesce(v.anuncio_id, '') as anuncio_id, coalesce(v.campanha, '') as campanha
              from vendas v where p_por = 'campanha') c
      cross join lateral (select coalesce(public.journey_ad_match(p_tenant, c.anuncio_id, c.campanha), c.campanha) as nome) m
  ),
  -- Uma linha por visita em cada chave do corte.
  lv as (
    select v.tipo || ':' || coalesce(lower(btrim(v.canal)), '') as chave, coalesce(v.canal, 'Não identificado') as nome, null::text as detalhe,
           v.tipo, v.quem, v.person_id, v.custo
      from visitas v where p_por = 'origem'
    union all
    select v.campanha, v.campanha_nome, v.canal, v.tipo, v.quem, v.person_id, v.custo
      from visitas v where p_por = 'campanha' and v.campanha is not null
    union all
    select u.p, u.p, null, null, v.quem, v.person_id, case when u.p = v.entrada then v.custo end
      from visitas v cross join lateral unnest(v.pages) as u(p)
     where p_por = 'pagina' and (a.paginas is null or u.p = any (a.paginas)) and u.p not in (select g.pagina from ignoradas g)
    union all
    select f.funil, min(f.nome), null, null, v.quem, v.person_id, case when bool_or(f.pagina = v.entrada) then min(v.custo) end
      from visitas v cross join lateral unnest(v.pages) as u(p) join funis f on f.pagina = u.p
     where p_por = 'funil' group by v.id, v.quem, v.person_id, f.funil
    union all
    select lower(btrim(v.palavra)), btrim(v.palavra), v.canal, v.tipo, v.quem, v.person_id, v.custo
      from visitas v where p_por = 'palavra' and btrim(v.palavra) <> ''
    union all
    select lower(btrim(u.p)), btrim(u.p), null, null, v.quem, v.person_id, null
      from visitas v cross join lateral unnest(v.products) as u(p) where p_por = 'produto' and btrim(u.p) <> ''
  ),
  -- E uma por venda.
  ln as (
    select case when v.tipo = 'sem' then 'sem' else v.tipo || ':' || coalesce(lower(btrim(v.canal)), '') end as chave,
           case when v.tipo = 'sem' then 'Sem origem' else coalesce(v.canal, 'Não identificado') end as nome, null::text as detalhe,
           v.tipo, v.venda, v.paga, v.valor
      from vendas v where p_por = 'origem'
    union all
    select x.chave, x.nome, v.canal, v.tipo, v.venda, v.paga, v.valor
      from vendas v
      join campanhas x on x.anuncio_id = coalesce(v.anuncio_id, '') and x.campanha = coalesce(v.campanha, '')
     where p_por = 'campanha' and x.chave is not null
    union all
    select distinct u.p, u.p, null, null, x.venda, x.paga, x.valor
      from vistas x cross join lateral unnest(x.pages) as u(p)
     where p_por = 'pagina' and (a.paginas is null or u.p = any (a.paginas)) and u.p not in (select g.pagina from ignoradas g)
    union all
    select distinct f.funil, f.nome, null, null, x.venda, x.paga, x.valor
      from vistas x cross join lateral unnest(x.pages) as u(p) join funis f on f.pagina = u.p
    union all
    select lower(btrim(v.palavra)), btrim(v.palavra), v.canal, v.tipo, v.venda, v.paga, v.valor
      from vendas v where p_por = 'palavra' and btrim(v.palavra) <> ''
    union all
    select i.chave, coalesce(i.nome, i.sku, 'Itens não lidos'), i.sku, null, i.venda, i.paga, i.valor from itens i
  ),
  contatos as materialized (
    select distinct k.person_id as quem from public.journey_keys k where k.tenant_id = p_tenant and k.kind in ('telefone', 'email')),
  por_visita as (
    select l.chave, min(l.nome) as nome, case when min(l.detalhe) = max(l.detalhe) then min(l.detalhe) end as detalhe,
           case when min(l.tipo) = max(l.tipo) then min(l.tipo) end as tipo, count(*) as visitas, sum(l.custo) as gasto,
           count(distinct c.quem) as contatos,
           case when p_por = 'produto' then count(distinct l.quem) end as viram
      from lv l left join contatos c on c.quem = l.person_id group by l.chave
  ),
  por_venda as (
    select l.chave, min(l.nome) as nome, case when min(l.detalhe) = max(l.detalhe) then min(l.detalhe) end as detalhe,
           case when min(l.tipo) = max(l.tipo) then min(l.tipo) end as tipo, count(distinct l.venda) as pedidos,
           coalesce(sum(l.valor) filter (where l.paga), 0) as vendido
      from ln l group by l.chave
  ),
  -- Na loja toda, o gasto da campanha é o lançado, com ou sem visita.
  lancado as (
    select public.journey_campaign_key(s.campaign) as chave, min(s.campaign) as nome, sum(s.cost) as gasto
      from public.journey_spend(p_tenant, p_de, p_ate) s
     where p_por = 'campanha' and a.paginas is null group by 1
  ),
  na_sacola as (
    select lower(btrim(e.product)) as chave, count(distinct v.quem) as n
      from visitas v join public.journey_events e on e.tenant_id = p_tenant and e.visit_id = v.id and e.kind = 'sacola'
     where p_por = 'produto' and v.sacola and btrim(e.product) <> '' group by 1
  ),
  junto as (
    select chave, coalesce(l.nome, n.nome, v.nome) as nome, coalesce(v.detalhe, n.detalhe) as detalhe, v.detalhe as detalhe_v, n.detalhe as detalhe_n,
           case when v.tipo is distinct from n.tipo and num_nonnulls(v.chave, n.chave) = 2 then null else coalesce(v.tipo, n.tipo) end as tipo,
           coalesce(v.visitas, 0) as visitas, coalesce(v.contatos, 0) as contatos, coalesce(n.pedidos, 0) as pedidos,
           coalesce(n.vendido, 0) as vendido, v.viram, round(coalesce(l.gasto, v.gasto), 2) as gasto
      from por_visita v full join por_venda n using (chave) full join lancado l using (chave)
  ),
  linhas as (
    select j.*, row_number() over (order by j.vendido desc, j.visitas desc, j.pedidos desc, j.chave) as ordem from junto j
  )
  select jsonb_build_object(
    'total', (select count(*) from linhas),
    'linhas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'chave', l.chave, 'nome', l.nome,
               'detalhe', case when p_por = 'pagina' then (select g.funnel from public.journey_pages g where g.tenant_id = p_tenant and g.host || g.path = l.chave)
                               when l.detalhe_v is distinct from l.detalhe_n and num_nonnulls(l.detalhe_v, l.detalhe_n) = 2 then null
                               else l.detalhe end,
               'tipo', l.tipo, 'estimado', false, 'visitas', l.visitas, 'contatos', l.contatos, 'pedidos', l.pedidos, 'vendido', l.vendido,
               'viram', case when p_por = 'produto' then coalesce(l.viram, 0) end,
               'naSacola', case when p_por = 'produto' then coalesce(s.n, 0) end,
               'gasto', l.gasto, 'retorno', round(l.vendido / nullif(l.gasto, 0), 2)) order by l.ordem)
        from linhas l left join na_sacola s on s.chave = l.chave
       where l.ordem <= 500), '[]'::jsonb))
    into v_resultado;
  return v_resultado;
end;
$$;
comment on function public.journey_breakdown(uuid, date, date, text, text, text, text) is
  'Jornada: visitas, contatos, pedidos, vendido e gasto por origem, campanha, página, funil, palavra ou produto; até 500 linhas. Só service_role.';

-- 11) Nome e telefone de uma pessoa, das tabelas onde já moram. A Jornada só guarda a chave.
create or replace function public.journey_rel_contact(p_tenant uuid, p_pessoa uuid)
returns table (nome text, telefone text)
language sql
stable
rows 1
set search_path = ''
as $$
  with chaves as materialized (
    select k.value from public.journey_keys k
     where k.tenant_id = p_tenant and k.person_id = p_pessoa and k.kind = 'telefone' and not k.shared
     order by k.last_seen_at desc, k.value limit 5
  ),
  do_bling as (
    select case when k.value ~ '^[0-9]{1,18}$' then k.value::bigint end as id from public.journey_keys k
     where k.tenant_id = p_tenant and k.person_id = p_pessoa and k.kind = 'bling' and not k.shared
  ),
  fontes as (
    select 1 as ordem, l.name as nome, l.phone as telefone, l.entered_at as em from public.leads l
      join public.journey_people p on p.tenant_id = p_tenant and p.id = p_pessoa and p.lead_id = l.id where l.tenant_id = p_tenant
    union all
    select 2, l.name, l.phone, l.entered_at from chaves c join public.leads l on l.tenant_id = p_tenant and public.phone_key(l.phone) = c.value
    union all
    select 3, b.name, b.phone, b.fetched_at from chaves c join public.bling_contacts b on b.tenant_id = p_tenant and b.phone_key = c.value
    union all
    select 3, b.name, b.phone, b.fetched_at from do_bling d join public.bling_contacts b on b.tenant_id = p_tenant and b.bling_contact_id = d.id
    union all
    select 4, l.name, l.whatsapp, l.created_at from chaves c join public.lp_contacts l on l.tenant_id = p_tenant and public.phone_key(l.whatsapp) = c.value
    union all
    select 5, null, s.whatsapp, s.created_at from chaves c join public.site_captures s on s.tenant_id = p_tenant and s.phone_key = c.value
  )
  select (select btrim(f.nome) from fontes f where btrim(f.nome) <> '' order by f.ordem, f.em desc limit 1),
         (select btrim(f.telefone) from fontes f where btrim(f.telefone) <> '' order by f.ordem, f.em desc limit 1);
$$;

-- 12) A lista de pessoas: quem está no cone e, na loja toda, também quem só tem pedido. Com busca e sem filtro, a loja
--     inteira, de qualquer data. p_depois é o `proxima` da página anterior.
create or replace function public.journey_people_page(
  p_tenant uuid, p_de date, p_ate date, p_funil text, p_faixas text[], p_filtro text, p_busca text, p_depois text, p_limite int)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set jit = off
set plan_cache_mode = force_custom_plan
as $$
declare
  c_fuso      constant text := 'America/Sao_Paulo';
  a           record;
  v_busca     constant text := nullif(lower(btrim(p_busca)), '');
  v_codigo    text;
  v_telefone  text;
  v_achadas   uuid[];
  v_micros    bigint;
  v_id        uuid;
  v_limite    constant int := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_resultado jsonb;
begin
  if (p_filtro in ('todos', 'sem_origem', 'comprou', 'voltou') or p_filtro ~ '^parou_[1-5]$') is not true then
    raise exception 'filtro invalido' using errcode = '22023';
  end if;
  if p_depois is not null then
    if p_depois !~ '^[0-9]{1,17}_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
      raise exception 'pagina invalida' using errcode = '22023';
    end if;
    v_micros := split_part(p_depois, '_', 1)::bigint;
    v_id := split_part(p_depois, '_', 2)::uuid;
  end if;
  select * into a from public.journey_rel_open(p_tenant, p_de, p_ate, p_funil, p_faixas, 'ultimo', 'todas');

  if v_busca is not null then
    -- O código como codigo.ts lê: O vale 0, I e L valem 1.
    v_codigo := translate(upper(regexp_replace(v_busca, '[\s()·]', '', 'g')), 'OIL', '011');
    if v_codigo !~ '^[0-9A-HJKMNP-TV-Z]{5}$' then v_codigo := null; end if;
    if v_busca !~ '[[:alpha:]]' then v_telefone := public.phone_key(v_busca); end if;
    v_achadas := array(
      select coalesce(g.person_id, g.id) from public.journey_visitors g where g.tenant_id = p_tenant and g.code = v_codigo
      union
      select k.person_id from public.journey_keys k
       where k.tenant_id = p_tenant and k.kind = 'telefone' and not k.shared
         and k.value in (
           select v_telefone
           union all
           select public.phone_key(l.phone) from public.leads l where l.tenant_id = p_tenant and strpos(lower(l.name), v_busca) > 0
           union all
           select b.phone_key from public.bling_contacts b where b.tenant_id = p_tenant and strpos(lower(b.name), v_busca) > 0
           union all
           select public.phone_key(l.whatsapp) from public.lp_contacts l where l.tenant_id = p_tenant and strpos(lower(l.name), v_busca) > 0)
      union
      select k.person_id from public.bling_contacts b
        join public.journey_keys k on k.tenant_id = p_tenant and k.kind = 'bling' and not k.shared and k.value = b.bling_contact_id::text
       where b.tenant_id = p_tenant and strpos(lower(b.name), v_busca) > 0
      union
      select p.id from public.journey_people p join public.leads l on l.id = p.lead_id and l.tenant_id = p_tenant
       where p.tenant_id = p_tenant and strpos(lower(l.name), v_busca) > 0);
  end if;

  with
  cone as materialized (
    select * from public.journey_rel_cone(p_tenant, a.ini, a.fim, a.paginas, p_faixas, 'todas')),
  vendas as materialized (
    select v.quem, bool_or(v.conhecida) as conhecida, count(*) as pedidos, coalesce(sum(v.valor) filter (where v.paga), 0) as vendido,
           bool_or(v.paga) as comprou, bool_or(v.tipo = 'sem') as sem_origem, max(v.em) as ultima
      from public.journey_rel_sales(p_tenant, a.ini, a.fim, 'ultimo', 'todas') v where v.quem is not null group by v.quem
  ),
  achadas as (
    -- Quem a busca achou e não tem nada no período.
    select u.id as quem, p.id is not null as conhecida, coalesce(v.ultima, p.first_seen_at, g.last_seen_at) as ultima, v.primeira
      from unnest(v_achadas) as u(id)
      left join public.journey_people p on p.tenant_id = p_tenant and p.id = u.id
      left join public.journey_visitors g on g.tenant_id = p_tenant and g.id = u.id
      cross join lateral (
        select max(w.started_at) as ultima, min(w.started_at) as primeira from public.journey_visits w
         where w.tenant_id = p_tenant and w.origin <> 'retroativo'
           and (w.person_id = u.id or (w.visitor_id = u.id and w.person_id is null))) v
     where p_filtro = 'todos' and u.id not in (select c.quem from cone c) and u.id not in (select v.quem from vendas v)
  ),
  todas as (
    select quem, coalesce(c.conhecida, v.conhecida) as conhecida, c.faixa, coalesce(c.visitas, 0) as visitas, c.primeira,
           greatest(c.ultima, v.ultima) as ultima, c.ultima as ultima_visita, coalesce(v.pedidos, 0) as pedidos,
           coalesce(v.vendido, 0) as vendido, coalesce(v.comprou, false) as comprou, coalesce(v.sem_origem, false) as sem_origem
      from cone c full join vendas v using (quem)
     where c.quem is not null or p_funil = 'todos' or (p_filtro = 'todos' and quem = any (v_achadas))
    union all
    select x.quem, x.conhecida, null, 0, x.primeira, x.ultima, null, 0, 0, false, false from achadas x
  ),
  escolhidas as (
    select t.*, (extract(epoch from t.ultima) * 1000000)::bigint as micros
      from todas t
     where (v_busca is null or t.quem = any (v_achadas))
       and case
             when p_filtro = 'sem_origem' then t.sem_origem
             when p_filtro = 'comprou' then t.comprou
             when p_filtro = 'voltou' then t.visitas > 0 and exists (
               select 1 from public.journey_visits w
                where w.tenant_id = p_tenant and w.origin <> 'retroativo'
                  and (w.person_id = t.quem or (w.visitor_id = t.quem and w.person_id is null))
                  and w.started_at < date_trunc('day', t.ultima_visita at time zone c_fuso) at time zone c_fuso)
             when p_filtro like 'parou%' then t.faixa = right(p_filtro, 1)::int
             else true end
  ),
  pagina as materialized (
    select e.*, row_number() over (order by e.micros desc, e.quem desc) as n
      from escolhidas e where v_micros is null or (e.micros, e.quem) < (v_micros, v_id)
     order by e.micros desc, e.quem desc limit v_limite + 1
  )
  select jsonb_build_object(
    'pessoas', coalesce(jsonb_agg(jsonb_build_object(
        'id', p.quem, 'anonima', not p.conhecida, 'nome', c.nome, 'telefone', c.telefone, 'codigo', g.code,
        'tipo', o.kind, 'canal', o.channel, 'campanha', o.campaign, 'via', o.person_via, 'faixa', p.faixa, 'visitas', p.visitas,
        'primeira', p.primeira, 'ultima', p.ultima, 'pedidos', p.pedidos, 'vendido', p.vendido) order by p.n)
      filter (where p.n <= v_limite), '[]'::jsonb),
    'proxima', max(p.micros || '_' || p.quem) filter (where p.n = v_limite and exists (select 1 from pagina q where q.n > v_limite)))
    into v_resultado
    from pagina p
    left join lateral public.journey_rel_contact(p_tenant, p.quem) c on p.conhecida
    left join lateral (
      select h.code from public.journey_visitors h
       where h.tenant_id = p_tenant and (h.person_id = p.quem or h.id = p.quem) order by h.last_seen_at desc, h.id desc limit 1) g on true
    left join lateral (
      select w.kind, w.channel, w.campaign, w.person_via from public.journey_visits w
       where w.tenant_id = p_tenant and w.origin <> 'retroativo' and w.started_at < a.fim
         and (w.person_id = p.quem or (w.visitor_id = p.quem and w.person_id is null))
       order by (w.kind is not distinct from 'direto'), w.started_at desc, w.id limit 1) o on true;
  return v_resultado;
end;
$$;
comment on function public.journey_people_page(uuid, date, date, text, text[], text, text, text, int) is
  'Jornada: as pessoas do cone, com filtro, busca e cursor. Leva nome e telefone: só service_role, e a rota confere o papel.';

-- 13) A ficha. Aceita também o id de um visitante sem pessoa. Quem foi unida abre a que ficou. Nulo quando não é desta loja.
create or replace function public.journey_person(p_tenant uuid, p_pessoa uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c_credito   constant text := 'ultimo';
  v_id        uuid := p_pessoa;
  v_prox      uuid;
  v_conhecida boolean;
  v_desde     timestamptz;
  v_bling     boolean;
begin
  loop
    select p.merged_into, p.first_seen_at into v_prox, v_desde from public.journey_people p where p.tenant_id = p_tenant and p.id = v_id;
    v_conhecida := found;
    exit when not v_conhecida or v_prox is null;
    v_id := v_prox;
  end loop;
  if not v_conhecida then
    -- Visitante que já tem pessoa abre a pessoa.
    select g.person_id, g.first_seen_at into v_prox, v_desde from public.journey_visitors g where g.tenant_id = p_tenant and g.id = v_id;
    if not found then return null; end if;
    if v_prox is not null then return public.journey_person(p_tenant, v_prox); end if;
  end if;
  v_bling := exists (select 1 from public.bling_connections b where b.tenant_id = p_tenant and b.status = 'ativa');

  return (
    with
    visitas as (
      select w.* from public.journey_visits w
       where w.tenant_id = p_tenant and (w.person_id = v_id or (w.visitor_id = v_id and w.person_id is null))
       order by w.started_at desc, w.id desc limit 200
    ),
    navegadores as (
      select g.code, g.device, g.last_seen_at, g.id from public.journey_visitors g
       where g.tenant_id = p_tenant and (g.person_id = v_id or g.id = v_id)
    ),
    pedidos as (
      select s.id, o.id as pedido, coalesce(o.created_at, s.sold_at) as em, coalesce(o.value, s.value) as valor,
             case when o.id is not null then 'paga'
                  when s.status = 'paga' and (v_bling or s.bling_order_id is not null) then 'aberta' else s.status end as situacao,
             case when s.bling_order_id is not null or o.source = 'bling' then 'bling' when s.yampi_order_id is not null then 'yampi' else 'manual' end as origem,
             s.first_purchase, s.declared,
             coalesce(case when jsonb_array_length(s.items) > 0 then s.items end, (
               select jsonb_agg(jsonb_build_object('nome', i.name, 'sku', null, 'quantidade', i.quantity, 'preco', i.unit_price) order by i.position, i.id)
                 from public.order_items i where i.tenant_id = p_tenant and i.order_id = o.id)) as itens
        from public.journey_sales s
        left join public.orders o on o.id = s.order_id and o.tenant_id = p_tenant
       where s.tenant_id = p_tenant and (s.person_id = v_id or (s.person_id is null and s.visitor_id in (select n.id from navegadores n)))
         and num_nonnulls(s.order_id, s.bling_order_id, s.yampi_order_id) > 0
       order by 3 desc, s.id desc limit 200
    ),
    creditos as (
      select c.sale_id, c.model, jsonb_build_object('via', c.via, 'certeza', c.certainty, 'visitaId', c.visit_id, 'tipo', c.kind, 'canal', c.channel,
               'campanha', c.campaign, 'conjunto', c.adset, 'anuncio', c.ad, 'palavra', c.keyword, 'pagina', c.landing) as x
        from public.journey_sale_credits c where c.tenant_id = p_tenant and c.sale_id in (select p.id from pedidos p)
    )
    select jsonb_build_object(
      'id', v_id, 'anonima', not v_conhecida, 'nome', c.nome, 'telefone', c.telefone, 'desde', v_desde,
      'temEmail', exists (select 1 from public.journey_keys k where k.tenant_id = p_tenant and k.person_id = v_id and k.kind = 'email'),
      'codigos', coalesce((select jsonb_agg(n.code order by n.last_seen_at desc, n.id) from navegadores n), '[]'::jsonb),
      'aparelhos', coalesce((select jsonb_agg(distinct n.device) filter (where n.device is not null) from navegadores n), '[]'::jsonb),
      'visitas', coalesce((
        select jsonb_agg(jsonb_build_object('id', w.id, 'em', w.started_at, 'ate', w.last_at, 'medida', w.origin <> 'retroativo',
                 'superficie', w.surface, 'entrada', w.landing_host || w.landing_path, 'tipo', w.kind, 'canal', w.channel, 'campanha', w.campaign,
                 'conjunto', w.adset, 'anuncio', w.ad, 'palavra', w.keyword, 'via', w.person_via, 'fez', to_jsonb(w.did),
                 'paginas', to_jsonb(w.pages), 'produtos', to_jsonb(w.products), 'contato', w.contact_at, 'whatsapp', w.whatsapp_at,
                 'sacola', w.cart_at, 'pagamento', w.checkout_at, 'cidade', w.city, 'estado', w.region) order by w.started_at desc, w.id desc)
          from visitas w), '[]'::jsonb),
      'grupos', coalesce((
        select jsonb_agg(jsonb_build_object('em', l.entered_at, 'grupo', l.source_group_name) order by l.entered_at desc, l.id)
          from public.leads l
         where l.tenant_id = p_tenant and public.phone_key(l.phone) in (
           select k.value from public.journey_keys k
            where k.tenant_id = p_tenant and k.person_id = v_id and k.kind = 'telefone' and not k.shared)), '[]'::jsonb),
      'pedidos', coalesce((
        select jsonb_agg(jsonb_build_object('id', p.id, 'pedidoId', p.pedido, 'em', p.em, 'valor', p.valor, 'situacao', p.situacao,
                 'origem', p.origem, 'primeira', p.first_purchase, 'contada', p.declared, 'itens', p.itens,
                 'ultimo', (select k.x from creditos k where k.sale_id = p.id and k.model = c_credito),
                 'primeiro', (select k.x from creditos k where k.sale_id = p.id and k.model <> c_credito)) order by p.em desc, p.id desc)
          from pedidos p), '[]'::jsonb))
      from (select 1) um left join lateral public.journey_rel_contact(p_tenant, v_id) c on v_conhecida);
end;
$$;
comment on function public.journey_person(uuid, uuid) is
  'Jornada: a ficha de uma pessoa ou de um visitante sem pessoa. Leva nome e telefone: só service_role, e a rota confere o papel.';

-- 14) Privilégios: função nova nasce executável por authenticated (default privilege do Supabase). Uma por uma, escritas:
--     é o que apps/web/src/lib/supabase/privilegio-definer.test.ts lê.
revoke all on function public.journey_campaign_key(text) from public, anon, authenticated;
grant execute on function public.journey_campaign_key(text) to service_role;
revoke all on function public.journey_spend(uuid, date, date) from public, anon, authenticated;
grant execute on function public.journey_spend(uuid, date, date) to service_role;
revoke all on function public.journey_ad_match(uuid, text, text) from public, anon, authenticated;
grant execute on function public.journey_ad_match(uuid, text, text) to service_role;
revoke all on function public.journey_rel_pages(uuid) from public, anon, authenticated;
grant execute on function public.journey_rel_pages(uuid) to service_role;
revoke all on function public.journey_rel_open(uuid, date, date, text, text[], text, text) from public, anon, authenticated;
grant execute on function public.journey_rel_open(uuid, date, date, text, text[], text, text) to service_role;
revoke all on function public.journey_rel_sales(uuid, timestamptz, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.journey_rel_sales(uuid, timestamptz, timestamptz, text, text) to service_role;
revoke all on function public.journey_rel_sale_visits(uuid, timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.journey_rel_sale_visits(uuid, timestamptz, timestamptz, text) to service_role;
revoke all on function public.journey_rel_cone(uuid, timestamptz, timestamptz, text[], text[], text) from public, anon, authenticated;
grant execute on function public.journey_rel_cone(uuid, timestamptz, timestamptz, text[], text[], text) to service_role;
revoke all on function public.journey_rel_visit_cost(uuid, date, date) from public, anon, authenticated;
grant execute on function public.journey_rel_visit_cost(uuid, date, date) to service_role;
revoke all on function public.journey_report(uuid, date, date, text, text[], text, text) from public, anon, authenticated;
grant execute on function public.journey_report(uuid, date, date, text, text[], text, text) to service_role;
revoke all on function public.journey_breakdown(uuid, date, date, text, text, text, text) from public, anon, authenticated;
grant execute on function public.journey_breakdown(uuid, date, date, text, text, text, text) to service_role;
revoke all on function public.journey_rel_contact(uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_rel_contact(uuid, uuid) to service_role;
revoke all on function public.journey_people_page(uuid, date, date, text, text[], text, text, text, int) from public, anon, authenticated;
grant execute on function public.journey_people_page(uuid, date, date, text, text[], text, text, text, int) to service_role;
revoke all on function public.journey_person(uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_person(uuid, uuid) to service_role;
