-- Jornada — o gasto e a venda se encontram também pelo número do conjunto de anúncios.
--
-- A loja escreve o utm_campaign à mão, e ele raramente é o nome da campanha na Meta. O número do anúncio só vem quando ela o
-- põe no link. O do conjunto a Meta manda sozinha, no utm_term, e já é guardado em journey_visits.adset e
-- journey_sale_credits.adset. Aqui ele passa a valer onde falta o do anúncio, ou onde a plataforma não conhece o do anúncio
-- (anúncio criado hoje, código de produto no lugar do número).
--
-- O número tem de 10 a 25 dígitos; adset com texto (nome de conjunto, palavra do Google) continua sem valer. Sem número
-- conhecido, vale o texto do link, como antes. Uma função nova e cinco corpos; nenhuma tabela.

-- 1) A campanha de um anúncio ou de um conjunto. Último corpo: 20261225030000_jornada_gasto.sql.
create or replace function public.journey_ad_match(p_tenant uuid, p_ad_id text, p_campaign text)
returns text
language plpgsql
stable
security definer
set search_path = ''
set plan_cache_mode = force_generic_plan
as $$
declare
  v_chave text := public.journey_campaign_key(p_campaign);
  v_n     bigint := 0;
  v_plataforma text;
  v_id    text;
  v_nome  text;
  v_fora  boolean := false;
begin
  -- Buscas em sequência, cada uma num índice. O número é de um anúncio ou de um conjunto; com os dois num `case`, o banco lê
  -- todos os conjuntos da loja a cada chamada. E o plano fica guardado (o `set` lá em cima): sem isso, herda dos relatórios o
  -- force_custom_plan e planeja tudo de novo a cada chamada, o dobro do tempo.
  if p_ad_id <> '' then
    select count(*), min(c.platform), min(c.external_id), min(c.name) into v_n, v_plataforma, v_id, v_nome
      from (select x.platform, x.parent_id as conjunto from public.ad_entities x
             where x.tenant_id = p_tenant and x.kind = 'anuncio' and x.external_id = p_ad_id
            union all
            select x.platform, x.external_id from public.ad_entities x
             where x.tenant_id = p_tenant and x.kind = 'conjunto' and x.external_id = p_ad_id) n
      join public.ad_entities j on j.tenant_id = p_tenant and j.platform = n.platform and j.kind = 'conjunto' and j.external_id = n.conjunto
      join public.ad_entities c on c.tenant_id = p_tenant and c.platform = j.platform and c.kind = 'campanha' and c.external_id = j.parent_id
      join public.ad_accounts a on a.tenant_id = p_tenant and a.platform = c.platform and a.account_id = c.account_id
     where a.counts;
    v_fora := v_n = 0 and exists (
      select 1 from public.ad_entities n where n.tenant_id = p_tenant and n.external_id = p_ad_id and n.kind <> 'campanha');
  end if;
  if v_n <> 1 then
    if v_chave is null then return null; end if;
    select count(*), min(c.platform), min(c.external_id), min(c.name) into v_n, v_plataforma, v_id, v_nome
      from public.ad_entities c
      join public.ad_accounts a on a.tenant_id = p_tenant and a.platform = c.platform and a.account_id = c.account_id
     where c.tenant_id = p_tenant and c.kind = 'campanha' and c.picks @> array[v_chave]
       and a.counts;
  end if;
  if v_n <> 1 then
    select count(*), min(c.platform), min(c.external_id), min(c.name) into v_n, v_plataforma, v_id, v_nome
      from public.ad_entities c
      join public.ad_accounts a on a.tenant_id = p_tenant and a.platform = c.platform and a.account_id = c.account_id
     where c.tenant_id = p_tenant and c.kind = 'campanha' and c.keys @> array[v_chave]
       and a.counts;
  end if;
  -- O número é conhecido e a conta dele não soma: o texto não pode dá-lo a uma campanha de outra conta.
  if v_n > 0 and v_fora then return null; end if;
  if v_n = 1 then return public.journey_spend_label(p_tenant, v_plataforma, v_id, v_nome); end if;
  if v_n > 1 then return null; end if;
  return (select min(s.utm_campaign) from public.ad_spend s
           where s.tenant_id = p_tenant and public.journey_campaign_key(s.utm_campaign) = v_chave);
end;
$$;

-- 2) A campanha de muitos pares (números, texto) de uma vez. `numeros` é "anúncio|conjunto", com um, os dois ou nenhum; decide o
-- primeiro que a plataforma conhece, devolvido em `numero`. Uma procura por número e uma por texto, e não uma por par: são centenas
-- de conjuntos, cada um com vários textos.
create or replace function public.journey_rel_match(p_tenant uuid, p_numeros text[], p_textos text[])
returns table (numeros text, texto text, numero text, campanha text)
language sql
stable
rows 500
set search_path = ''
as $$
  with pares as materialized (
    select distinct p.numeros, p.texto from unnest(p_numeros, p_textos) as p(numeros, texto)
  ),
  conhecidos as materialized (
    select x.numeros, k.numero
      from (select distinct p.numeros from pares p) x
      cross join lateral (
        select u.numero from unnest(string_to_array(x.numeros, '|')) with ordinality as u(numero, ordem)
         where exists (select 1 from public.ad_entities e
                        where e.tenant_id = p_tenant and e.external_id = u.numero and e.kind <> 'campanha')
         order by u.ordem limit 1) k
  ),
  por_numero as materialized (
    select x.numero, public.journey_ad_match(p_tenant, x.numero, null) as campanha from (select distinct c.numero from conhecidos c) x
  ),
  lidos as materialized (
    select p.numeros, p.texto, coalesce(c.numero, '') as numero, n.campanha
      from pares p left join conhecidos c on c.numeros = p.numeros left join por_numero n on n.numero = c.numero
  ),
  -- O número conhecido que não decidiu (conta fora da soma) vai junto com o texto.
  por_texto as materialized (
    select x.numero, x.texto, public.journey_ad_match(p_tenant, x.numero, x.texto) as campanha
      from (select distinct l.numero, l.texto from lidos l where l.campanha is null and l.texto <> '') x
  )
  select l.numeros, l.texto, l.numero, coalesce(l.campanha, t.campanha)
    from lidos l left join por_texto t on t.numero = l.numero and t.texto = l.texto;
$$;

-- 3) Os pedidos do período: `anuncio_id` sai como "anúncio|conjunto". Último corpo deste e dos três de baixo:
-- 20261224230000_jornada_relatorio.sql.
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
         coalesce(c.certainty, 'nenhuma'), coalesce(c.kind, 'sem'), c.channel, c.campaign,
         concat_ws('|', c.ad_id, case when c.adset ~ '^[0-9]{10,25}$' then c.adset end), c.keyword
    from t
    left join public.journey_sales s on s.id = t.sale and s.tenant_id = p_tenant
    left join public.journey_visitors g on g.id = s.visitor_id and g.tenant_id = p_tenant
    left join public.journey_sale_credits c on c.sale_id = t.sale and c.model = p_credito and c.tenant_id = p_tenant
   where case p_compras when 'primeira' then s.first_purchase is true when 'recompra' then s.first_purchase is false else true end;
$$;

-- 4) O gasto que cabe a cada visita: `ad_id` sai como "anúncio|conjunto".
create or replace function public.journey_rel_visit_cost(p_tenant uuid, p_de date, p_ate date)
returns table (ad_id text, campanha text, chave text, nome text, custo numeric)
language sql
stable
rows 200
set search_path = ''
as $$
  with v as materialized (
    select concat_ws('|', w.ad_id, case when w.adset ~ '^[0-9]{10,25}$' then w.adset end) as numeros,
           coalesce(w.campaign, '') as campaign, count(*) as n
      from public.journey_visits w
     where w.tenant_id = p_tenant and w.origin <> 'retroativo'
       and (num_nonnulls(w.ad_id, w.campaign) > 0 or w.adset ~ '^[0-9]{10,25}$')
       and w.started_at >= p_de::timestamp at time zone 'America/Sao_Paulo'
       and w.started_at < (p_ate + 1)::timestamp at time zone 'America/Sao_Paulo'
     group by 1, 2
  ),
  m as materialized (
    select v.numeros, v.campaign, v.n, x.campanha as casada
      from (select array_agg(v.numeros) as numeros, array_agg(v.campaign) as textos from v) l
      cross join lateral public.journey_rel_match(p_tenant, l.numeros, l.textos) x
      join v on v.numeros = x.numeros and v.campaign = x.texto
  ),
  g as (select s.campaign, sum(s.cost) as cost from public.journey_spend(p_tenant, p_de, p_ate) s group by s.campaign)
  select m.numeros, m.campaign, public.journey_campaign_key(coalesce(m.casada, m.campaign)), btrim(coalesce(m.casada, m.campaign)),
         g.cost / sum(m.n) over (partition by m.casada)
    from m left join g on g.campaign = m.casada;
$$;

-- 5) O relatório: o gasto do funil.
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

-- 6) Os cortes: o gasto de cada visita e a campanha de cada venda.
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
      left join custos c on c.ad_id = concat_ws('|', v.ad_id, case when v.adset ~ '^[0-9]{10,25}$' then v.adset end)
       and c.campanha = coalesce(v.campaign, '')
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
    select x.numeros as anuncio_id, x.texto as campanha, public.journey_campaign_key(coalesce(x.campanha, x.texto)) as chave,
           btrim(coalesce(x.campanha, x.texto)) as nome
      from (select array_agg(v.anuncio_id) as numeros, array_agg(coalesce(v.campanha, '')) as textos from vendas v where p_por = 'campanha') l
      cross join lateral public.journey_rel_match(p_tenant, l.numeros, l.textos) x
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
      join campanhas x on x.anuncio_id = v.anuncio_id and x.campanha = coalesce(v.campanha, '')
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

-- 7) `create or replace` mantém os privilégios das cinco; ficam ditos aqui, que é o que privilegio-definer.test.ts lê.
revoke all on function public.journey_ad_match(uuid, text, text) from public, anon, authenticated;
grant execute on function public.journey_ad_match(uuid, text, text) to service_role;
revoke all on function public.journey_rel_match(uuid, text[], text[]) from public, anon, authenticated;
grant execute on function public.journey_rel_match(uuid, text[], text[]) to service_role;
revoke all on function public.journey_rel_sales(uuid, timestamptz, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.journey_rel_sales(uuid, timestamptz, timestamptz, text, text) to service_role;
revoke all on function public.journey_rel_visit_cost(uuid, date, date) from public, anon, authenticated;
grant execute on function public.journey_rel_visit_cost(uuid, date, date) to service_role;
revoke all on function public.journey_report(uuid, date, date, text, text[], text, text) from public, anon, authenticated;
grant execute on function public.journey_report(uuid, date, date, text, text[], text, text) to service_role;
revoke all on function public.journey_breakdown(uuid, date, date, text, text, text, text) from public, anon, authenticated;
grant execute on function public.journey_breakdown(uuid, date, date, text, text, text, text) to service_role;
