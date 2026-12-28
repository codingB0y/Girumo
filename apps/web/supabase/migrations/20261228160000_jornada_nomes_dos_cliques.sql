-- Jornada — a campanha do Google aprende o nome que a loja põe no link.
--
-- A loja escreve o utm_campaign à mão, e ele raramente é o nome da campanha no Google. Sem ligar os dois, os relatórios mostram a
-- mesma campanha em duas linhas: uma com o gasto e sem venda, outra com a venda e sem gasto. O Google diz de qual campanha veio
-- cada clique (google_click_keywords, pelo gclid), e a visita com o mesmo gclid diz o texto do link. Quando os cliques de um texto
-- caem numa campanha só, o texto é dela.
--
-- O nome entra em ad_entities.picks, que journey_ad_match e journey_spend já leem. A coluna nova diz quais vieram dos cliques: o que
-- a loja apontou à mão ganha deles e não é mexido. Uma coluna, uma função nova e o corpo de duas: journey_spend_pick e
-- journey_rel_visit_cost.

-- 1) A coluna.
alter table public.ad_entities add column if not exists click_names text[] not null default '{}';
comment on column public.ad_entities.click_names is
  'Os nomes de picks que vieram dos cliques do Google. Só journey_click_names põe; journey_spend_pick tira o que a loja aponta à mão.';
comment on column public.ad_entities.picks is
  'Nomes de link desta campanha, já como journey_campaign_key: os que a loja apontou à mão (journey_spend_pick) e os que os cliques do Google provaram (journey_click_names, repetidos em click_names). Um nome aponta para uma campanha só na loja.';

-- 2) A loja aponta um nome para uma campanha, e ele sai das outras. p_id nulo = desfaz. Último corpo:
--    20261225030000_jornada_gasto.sql. Muda o que a loja aponta ganhar do que os cliques provaram: o nome deixa de ser deles, e tem lugar.
create or replace function public.journey_spend_pick(p_tenant uuid, p_platform text, p_id text, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_chave text := public.journey_campaign_key(p_name);
begin
  if p_tenant is null or v_chave is null or char_length(v_chave) > 500 or (p_platform is null) <> (p_id is null) then
    raise exception 'nome invalido' using errcode = '22023';
  end if;
  -- As mesmas travas de journey_spend_save, sempre nesta ordem: as duas mexem nas mesmas linhas.
  perform pg_advisory_xact_lock(hashtextextended('journey_spend:' || p_tenant::text || ':google', 0));
  perform pg_advisory_xact_lock(hashtextextended('journey_spend:' || p_tenant::text || ':meta', 0));
  if p_id is not null and not exists (
       select 1 from public.ad_entities e
        where e.tenant_id = p_tenant and e.platform = p_platform and e.kind = 'campanha' and e.external_id = p_id) then
    raise exception 'campanha inexistente' using errcode = '22023';
  end if;
  update public.ad_entities e set click_names = array_remove(e.click_names, v_chave)
   where e.tenant_id = p_tenant and e.kind = 'campanha' and e.click_names @> array[v_chave];
  update public.ad_entities e set picks = array_remove(e.picks, v_chave)
   where e.tenant_id = p_tenant and e.kind = 'campanha' and e.picks @> array[v_chave]
     and (e.platform, e.external_id) is distinct from (p_platform, p_id);
  -- Lista cheia: o nome que a loja aponta entra no lugar de um dos cliques.
  update public.ad_entities e set picks = array_remove(e.picks, e.click_names[1]), click_names = array_remove(e.click_names, e.click_names[1])
   where e.tenant_id = p_tenant and e.platform = p_platform and e.kind = 'campanha' and e.external_id = p_id
     and cardinality(e.picks) >= 50 and cardinality(e.click_names) > 0 and not e.picks @> array[v_chave];
  update public.ad_entities e set picks = e.picks || v_chave
   where e.tenant_id = p_tenant and e.platform = p_platform and e.kind = 'campanha' and e.external_id = p_id
     and not e.picks @> array[v_chave] and cardinality(e.picks) < 50;
  if p_id is not null and not found and not exists (
       select 1 from public.ad_entities e
        where e.tenant_id = p_tenant and e.platform = p_platform and e.kind = 'campanha' and e.external_id = p_id
          and e.picks @> array[v_chave]) then
    raise exception 'nomes demais nesta campanha' using errcode = '22023';
  end if;
end;
$$;

-- 3) Os nomes que os cliques provam. Devolve quantas campanhas mudaram; rodar de novo sem clique novo não muda nada.
create or replace function public.journey_click_names(p_tenant uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_n integer;
begin
  if p_tenant is null then raise exception 'loja invalida' using errcode = '22023'; end if;
  -- A trava do Google em journey_spend_save, que journey_spend_pick também pega primeiro: os três mexem nas mesmas linhas.
  perform pg_advisory_xact_lock(hashtextextended('journey_spend:' || p_tenant::text || ':google', 0));

  with
  -- O texto de cada clique é o da visita mais velha com o gclid dele: link copiado ou forjado não conta de novo.
  cliques as materialized (
    select distinct on (k.gclid) k.campaign_id, k.day, public.journey_campaign_key(v.campaign) as chave
      from public.google_click_keywords k
      join public.journey_visits v on v.tenant_id = p_tenant and v.gclid = k.gclid
     where k.tenant_id = p_tenant and k.campaign_id is not null and k.day > v_hoje - 120
     order by k.gclid, v.started_at, v.id
  ),
  -- Vale o mês até o último clique de cada texto: o nome que passou para outra campanha, ou voltou no ano seguinte, é da de agora.
  -- São 90 dias para o último clique mais os 30 dele: o mês é sempre lido inteiro, e o resultado não muda só porque o tempo passou.
  datados as materialized (
    select c.chave, c.campaign_id, c.day, max(c.day) over (partition by c.chave) as ultimo
      from cliques c where char_length(c.chave) <= 500
  ),
  contados as materialized (
    select d.chave, d.campaign_id, d.ultimo, count(*) as n, sum(count(*)) over (partition by d.chave) as todos
      from datados d where d.ultimo > v_hoje - 90 and d.day > d.ultimo - 30 group by d.chave, d.campaign_id, d.ultimo
  ),
  -- Um em dez de folga: um link trocado por engano não desfaz a ligação.
  candidatos as materialized (
    select c.chave, c.campaign_id, c.ultimo, c.n from contados c where c.n >= 0.9 * c.todos
  ),
  -- O texto que também chega de fora do Google (o mesmo nome nos anúncios da Meta, um link de graça) não é só desta campanha: o
  -- gasto dela ficaria com a venda dos outros.
  dias as materialized (
    select v.campaign, (v.started_at at time zone 'America/Sao_Paulo')::date as dia, count(*) as n,
           count(*) filter (where v.channel in ('Google', 'YouTube')) as do_google
      from public.journey_visits v
     where v.tenant_id = p_tenant and v.campaign is not null
       and v.started_at >= ((select min(c.ultimo) - 30 from candidatos c)::timestamp at time zone 'America/Sao_Paulo')
     group by 1, 2
  ),
  provados as materialized (
    select c.chave, c.campaign_id, c.n
      from candidatos c
      join (select public.journey_campaign_key(d.campaign) as chave, d.dia, d.n, d.do_google from dias d) d
        on d.chave = c.chave and d.dia > c.ultimo - 30
     group by c.chave, c.campaign_id, c.n
    having sum(d.do_google) >= 0.9 * sum(d.n)
  ),
  da_loja as materialized (
    select u.nome from public.ad_entities e cross join lateral unnest(e.picks) as u(nome)
     where e.tenant_id = p_tenant and e.kind = 'campanha' and u.nome <> all (e.click_names)
  ),
  nomes as materialized (
    select p.campaign_id, p.chave, p.n from provados p
    union all
    -- Sem clique há 90 dias, o nome fica onde estava: a campanha parou, e o relatório dos meses dela não.
    select e.external_id, u.nome, 0 from public.ad_entities e cross join lateral unnest(e.click_names) as u(nome)
     where e.tenant_id = p_tenant and e.platform = 'google' and e.kind = 'campanha'
       and not exists (select 1 from contados c where c.chave = u.nome)
  ),
  novos as materialized (
    select e.external_id, m.nomes as da_loja, c.nomes as dos_cliques
      from public.ad_entities e
      cross join lateral (select array(select u.nome from unnest(e.picks) as u(nome) where u.nome <> all (e.click_names)) as nomes) m
      -- Texto que muda a cada clique encheria a lista: ficam os 30 de mais cliques, e sobra lugar para os da loja.
      cross join lateral (
        select array(select x.chave
                       from (select n.chave from nomes n
                              where n.campaign_id = e.external_id and not exists (select 1 from da_loja l where l.nome = n.chave)
                              order by n.n desc, n.chave limit least(30, 50 - cardinality(m.nomes))) x
                      order by x.chave) as nomes) c
     where e.tenant_id = p_tenant and e.platform = 'google' and e.kind = 'campanha'
  )
  update public.ad_entities e
     set picks = n.da_loja || n.dos_cliques, click_names = n.dos_cliques
    from novos n
   where e.tenant_id = p_tenant and e.platform = 'google' and e.kind = 'campanha' and e.external_id = n.external_id
     and (e.click_names is distinct from n.dos_cliques or e.picks is distinct from n.da_loja || n.dos_cliques);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
comment on function public.journey_click_names(uuid) is
  'Jornada: liga o texto do link à campanha do Google de onde vêm os cliques dele, quando é uma só e o texto só chega do Google. O que a loja apontou à mão ganha. Só service_role.';

-- 4) O gasto que cabe a cada visita, nos cortes por origem, página, funil e palavra, e em tudo de um funil. Último corpo:
--    20261225140000_jornada_campanha_pelo_conjunto.sql. Muda a condição de `g`: com os nomes ligados, o gasto de antes de a loja
--    medir caía inteiro nas poucas visitas medidas depois. O gasto da loja toda, e o de cada campanha nela, não passa por aqui.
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
  g as (
    select s.campaign, sum(s.cost) as cost from public.journey_spend(p_tenant, p_de, p_ate) s
     -- O período tem de começar com a loja já medindo.
     where exists (select 1 from public.journey_visits w
                    where w.tenant_id = p_tenant and w.origin <> 'retroativo'
                      and w.started_at < (p_de + 1)::timestamp at time zone 'America/Sao_Paulo')
     group by s.campaign
  )
  select m.numeros, m.campaign, public.journey_campaign_key(coalesce(m.casada, m.campaign)), btrim(coalesce(m.casada, m.campaign)),
         g.cost / sum(m.n) over (partition by m.casada)
    from m left join g on g.campaign = m.casada;
$$;

-- 5) Só o servidor chama. Supabase dá EXECUTE a todos em função nova; `create or replace` mantém o da que já existia, dito aqui de novo.
revoke all on function public.journey_spend_pick(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.journey_spend_pick(uuid, text, text, text) to service_role;
revoke all on function public.journey_click_names(uuid) from public, anon, authenticated;
grant execute on function public.journey_click_names(uuid) to service_role;
revoke all on function public.journey_rel_visit_cost(uuid, date, date) from public, anon, authenticated;
grant execute on function public.journey_rel_visit_cost(uuid, date, date) to service_role;
