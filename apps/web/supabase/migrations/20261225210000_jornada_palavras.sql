-- Jornada, G4: a tela Palavras. Só leitura, duas funções e nenhuma tabela. O contrato está em
-- apps/web/system/jornada/G4.md; a regra pura de cada lado em lib/jornada/palavra.ts e lib/jornada/palavras.ts.

-- 1) A mesma palavra nos três lados (custo do Google, visita e busca de graça): minúscula, sem acento, um espaço só, sem +,
--    aspas e colchetes. Espelho de `chaveDaPalavra`. Com `set search_path` o banco não a embute na consulta, e o advisor exige:
--    por isso ela é chamada sobre textos já agrupados.
create or replace function public.journey_word_key(p_texto text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(
    regexp_replace(normalize(lower(p_texto), NFD), '[\u0300-\u036f]', '', 'g'),
    '[\s\u00a0\u2007\u202f\ufeff+"\[\]\u201c\u201d]+', ' ', 'g')), '');
$$;
comment on function public.journey_word_key(text) is
  'Jornada: a chave que casa a palavra comprada, a da visita e a da busca de graça. Só service_role.';

-- 2) Tudo o que a tela lê, somado no banco. A repartição da busca de graça entre as palavras é do app
--    (`dividirPorPalavra`): aqui saem, por página e dia de venda, os cliques dos 28 dias anteriores.
--    Gasto: o custo por palavra com o imposto da conta, só de conta que soma, mais o total do Google de journey_spend.
create or replace function public.journey_words(
  p_tenant uuid, p_de date, p_ate date, p_credito text, p_compras text, p_limite integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set jit = off
set plan_cache_mode = force_custom_plan
-- As somas intermediárias não têm estatística (o banco as estima em uma linha) e a junção por laço aninhado as relê milhares
-- de vezes: o mesmo remédio do funil (20261225060000).
set enable_nestloop = off
as $$
declare
  a           record;
  v_resultado jsonb;
  v_limite    integer := least(greatest(coalesce(p_limite, 500), 1), 1000);
begin
  select * into a from public.journey_rel_open(p_tenant, p_de, p_ate, 'todos', array['visita'], p_credito, p_compras);

  with
  campanhas as materialized (
    select c.campaign_id, coalesce(c.tax_pct, 0) as imposto, c.lido_ate
      from public.journey_spend_campaigns(p_tenant) c where c.platform = 'google'
  ),
  -- Primeiro pelo texto como veio, depois pela chave: são poucos textos para muitas linhas.
  custo_cru as materialized (
    select k.keyword, k.campaign_id, sum(k.cost) as custo, sum(k.clicks) as cliques
      from public.ad_keywords_daily k
     where k.tenant_id = p_tenant and k.day between p_de and p_ate and k.campaign_id in (select c.campaign_id from campanhas c)
     group by k.keyword, k.campaign_id
  ),
  custo as materialized (
    select public.journey_word_key(k.keyword) as chave, k.keyword, k.campaign_id,
           k.custo * (1 + c.imposto / 100) as custo, k.cliques
      from custo_cru k join campanhas c using (campaign_id)
  ),
  custo_palavra as materialized (
    select chave, sum(custo) as custo, sum(cliques) as cliques,
           (array_agg(keyword order by cliques desc, custo desc, keyword))[1] as nome,
           (array_agg(campaign_id order by custo desc, campaign_id))[1] as campanha
      from custo where chave is not null group by chave
  ),
  -- A parte das buscas que a campanha perdeu por falta de verba: média dos dias, ponderada pelas impressões dela.
  dias_da_campanha as (
    select d.campaign_id, d.day, sum(d.impressions) as impressoes,
           max(d.lost_budget) filter (where d.adset_id = '' and d.ad_id = '') as perdido
      from public.ad_spend_daily d
     where d.tenant_id = p_tenant and d.platform = 'google' and d.day between p_de and p_ate
       and d.campaign_id in (select c.campaign_id from campanhas c)
     group by d.campaign_id, d.day
  ),
  perda as materialized (
    select campaign_id, sum(perdido * impressoes) / nullif(sum(impressoes), 0) as perdido
      from dias_da_campanha where perdido is not null group by campaign_id
  ),
  contatos as materialized (
    select distinct k.person_id from public.journey_keys k where k.tenant_id = p_tenant and k.kind in ('telefone', 'email')
  ),
  visitas as materialized (
    select v.keyword, v.person_id, v.kind, v.landing_host, v.landing_path,
           (v.started_at at time zone 'America/Sao_Paulo')::date as dia, v.started_at
      from public.journey_visits v
     where v.tenant_id = p_tenant and v.origin <> 'retroativo' and v.started_at >= a.ini and v.started_at < a.fim
       and v.channel = 'Google' and v.kind in ('pago', 'organico')
  ),
  visitas_pagas as materialized (
    select public.journey_word_key(v.keyword) as chave, v.keyword, v.person_id, v.landing_path
      from visitas v where v.kind = 'pago' and v.keyword is not null
  ),
  vendas as materialized (
    select v.venda, v.em, v.valor, v.paga, v.tipo, public.journey_word_key(v.palavra) as chave, v.palavra
      from public.journey_rel_sales(p_tenant, a.ini, a.fim, p_credito, p_compras) v
     where v.canal = 'Google' and v.tipo in ('pago', 'organico')
  ),
  vendas_pagas as materialized (
    select chave, count(*) as pedidos, count(*) filter (where paga) as pagos,
           coalesce(sum(valor) filter (where paga), 0) as vendido, min(btrim(palavra)) as nome
      from vendas where tipo = 'pago' and chave is not null group by chave
  ),
  contatos_pagos as materialized (
    select v.chave, count(distinct v.person_id) filter (where c.person_id is not null) as contatos, min(btrim(v.keyword)) as nome
      from visitas_pagas v left join contatos c on c.person_id = v.person_id
     where v.chave is not null group by v.chave
  ),
  entrada_paga as materialized (
    select distinct on (chave) chave, landing_path as pagina
      from (select chave, landing_path, count(*) as n from visitas_pagas where chave is not null and landing_path is not null
             group by chave, landing_path) x
     order by chave, n desc, landing_path
  ),
  -- A busca de graça do período, somada por palavra escrita e página.
  busca as materialized (
    select q.query, q.page, sum(q.clicks) as cliques, sum(q.impressions) as impressoes,
           sum(q.position * q.impressions) filter (where q.position is not null) as peso,
           sum(q.impressions) filter (where q.position is not null) as impressoes_com_posicao
      from public.organic_queries_daily q
     where q.tenant_id = p_tenant and q.day between p_de and p_ate
     group by q.query, q.page
  ),
  chaves_da_busca as materialized (
    select x.query, coalesce(public.journey_word_key(x.query), '') as chave from (select distinct b.query from busca b) x
  ),
  busca_palavra as materialized (
    select c.chave, sum(b.cliques) as cliques, sum(b.peso) / nullif(sum(b.impressoes_com_posicao), 0) as posicao,
           (array_agg(b.query order by b.cliques desc, b.impressoes desc, b.query))[1] as nome,
           (array_agg(b.page order by b.cliques desc, b.impressoes desc, b.page))[1] as pagina
      from busca b join chaves_da_busca c on c.query = b.query
     group by c.chave
  ),
  -- A venda e o contato da busca de graça, por página de entrada e dia.
  venda_de_graca as (
    -- Sem página de entrada (visita antiga, só com o site de onde veio) a venda não some: cai em "não informada".
    select coalesce(regexp_replace(cr.landing, '^www\.', ''), '') as pagina, (v.em at time zone 'America/Sao_Paulo')::date as dia,
           coalesce(sum(v.valor) filter (where v.paga), 0) as vendido, count(*) as pedidos,
           count(*) filter (where v.paga) as pagos
      from vendas v
      join public.journey_sale_credits cr on cr.tenant_id = p_tenant and cr.sale_id = v.venda and cr.model = p_credito
     where v.tipo = 'organico'
     group by 1, 2
  ),
  -- Uma pessoa conta na primeira visita de graça dela no período.
  contato_de_graca as (
    select pagina, dia, count(*) as contatos from (
      select distinct on (v.person_id) coalesce(regexp_replace(v.landing_host, '^www\.', '') || v.landing_path, '') as pagina, v.dia
        from visitas v join contatos c on c.person_id = v.person_id
       where v.kind = 'organico'
       order by v.person_id, v.started_at) p
     group by 1, 2
  ),
  grupos as materialized (
    select pagina, dia, coalesce(v.vendido, 0) as vendido, coalesce(v.pedidos, 0) as pedidos, coalesce(v.pagos, 0) as pagos,
           coalesce(c.contatos, 0) as contatos
      from venda_de_graca v full join contato_de_graca c using (pagina, dia)
  ),
  -- Os cliques dos 28 dias antes de cada grupo, também os de antes do período.
  janela as materialized (
    select q.day, q.page, q.query, q.clicks
      from public.organic_queries_daily q
     where q.tenant_id = p_tenant and q.clicks > 0 and q.day >= (select min(g.dia) - 28 from grupos g) and q.day < p_ate
       -- Um vetor, e não `in (select …)`: com a junção, o banco relê o período inteiro do índice a cada página.
       and q.page = any (array(select g.pagina from grupos g))
  ),
  chaves_da_janela as materialized (
    select x.query, coalesce(public.journey_word_key(x.query), '') as chave, x.query as nome
      from (select distinct j.query from janela j) x
  ),
  consultas as materialized (
    select g.pagina, g.dia, k.chave, sum(j.clicks) as cliques, min(k.nome) as nome
      from grupos g
      join janela j on j.page = g.pagina and j.day >= g.dia - 28 and j.day < g.dia
      join chaves_da_janela k on k.query = j.query
     group by g.pagina, g.dia, k.chave
  ),
  -- Juntadas de uma vez: uma subconsulta por grupo relia `consultas` inteira milhares de vezes.
  consultas_do_grupo as materialized (
    select c.pagina, c.dia,
           jsonb_agg(jsonb_build_object('consulta', c.chave, 'nome', c.nome, 'cliques', c.cliques) order by c.cliques desc, c.chave) as lista
      from consultas c group by c.pagina, c.dia
  ),
  pagas as materialized (
    select chave, coalesce(k.nome, c.nome, v.nome) as nome, k.custo, k.cliques, coalesce(c.contatos, 0) as contatos,
           coalesce(v.pedidos, 0) as pedidos, coalesce(v.pagos, 0) as pagos, coalesce(v.vendido, 0) as vendido, k.campanha
      from custo_palavra k
      full join contatos_pagos c using (chave)
      full join vendas_pagas v using (chave)
  ),
  em_ordem as materialized (
    select p.*, row_number() over (order by p.vendido desc, p.custo desc nulls last, p.cliques desc nulls last, p.chave) as ordem
      from pagas p
  ),
  -- Das de graça vão as que mais deram clique e as que podem receber venda ou contato.
  graca_em_ordem as (
    select b.*, row_number() over (order by b.cliques desc, b.chave) as ordem from busca_palavra b
  ),
  graca as (
    select b.chave, b.nome, b.cliques, b.posicao, b.pagina from graca_em_ordem b
     where b.ordem <= v_limite or b.chave in (select c.chave from consultas c)
  )
  select jsonb_build_object(
    'gastoGoogle', (select coalesce(sum(s.cost), 0) from public.journey_spend(p_tenant, p_de, p_ate) s where s.platform = 'google'),
    'googleLidoAte', (select max(c.lido_ate) from campanhas c),
    'custoPalavras', (select coalesce(sum(c.custo), 0) from custo c),
    'totalPagas', (select count(*) from em_ordem),
    'pagas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'chave', p.chave, 'nome', p.nome, 'custo', p.custo, 'cliques', p.cliques, 'contatos', p.contatos,
               'pedidos', p.pedidos, 'pagos', p.pagos, 'vendido', p.vendido, 'pagina', e.pagina,
               'perdido', pe.perdido, 'posicaoDeGraca', g.posicao) order by p.ordem)
        from em_ordem p
        left join entrada_paga e on e.chave = p.chave
        left join perda pe on pe.campaign_id = p.campanha
        left join busca_palavra g on g.chave = p.chave
       where p.ordem <= v_limite), '[]'::jsonb),
    'demais', (
      select case when count(*) > 0 then jsonb_build_object(
               'palavras', count(*), 'custo', sum(custo), 'cliques', sum(cliques),
               'contatos', sum(contatos), 'pedidos', sum(pedidos), 'vendido', sum(vendido)) end
        from em_ordem where ordem > v_limite),
    'resumoPago', (
      select jsonb_build_object('pedidos', count(*), 'pagos', count(*) filter (where v.paga),
               'vendido', coalesce(sum(v.valor) filter (where v.paga), 0), 'semPalavra', count(*) filter (where v.chave is null))
        from vendas v where v.tipo = 'pago'),
    'resumoGraca', (
      select jsonb_build_object('pedidos', count(*), 'pagos', count(*) filter (where v.paga),
               'vendido', coalesce(sum(v.valor) filter (where v.paga), 0))
        from vendas v where v.tipo = 'organico'),
    'totalGraca', (select count(*) from busca_palavra where cliques > 0),
    'graca', coalesce((select jsonb_agg(to_jsonb(g) order by g.cliques desc, g.chave) from graca g), '[]'::jsonb),
    'grupos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'pagina', g.pagina, 'dia', g.dia, 'vendido', g.vendido, 'pedidos', g.pedidos, 'pagos', g.pagos,
               'contatos', g.contatos, 'consultas', coalesce(c.lista, '[]'::jsonb))
             order by g.dia, g.pagina)
        from grupos g left join consultas_do_grupo c using (pagina, dia)), '[]'::jsonb),
    'posicao', jsonb_build_object(
      'agora', (select sum(b.peso) / nullif(sum(b.impressoes_com_posicao), 0) from busca b),
      'antes', (select sum(q.position * q.impressions) / nullif(sum(q.impressions), 0) from public.organic_queries_daily q
                 where q.tenant_id = p_tenant and q.position is not null and q.day between p_de - 30 and p_ate - 30)),
    'buscaNoPeriodo', exists (select 1 from busca),
    'buscaLidaAte', (select max(q.day) from public.organic_queries_daily q where q.tenant_id = p_tenant))
    into v_resultado;
  return v_resultado;
end;
$$;
comment on function public.journey_words(uuid, date, date, text, text, integer) is
  'Jornada: as palavras compradas e as da busca de graça de uma loja no período, somadas no banco. Só service_role.';

revoke all on function public.journey_word_key(text) from public, anon, authenticated;
grant execute on function public.journey_word_key(text) to service_role;
revoke all on function public.journey_words(uuid, date, date, text, text, integer) from public, anon, authenticated;
grant execute on function public.journey_words(uuid, date, date, text, text, integer) to service_role;
