-- 2026-12-25 — Jornada, G1a: banco do gasto e da palavra (contrato em "Gasto e palavras (G1a a G4)" de
-- docs/superpowers/plans/2026-12-23-jornada-entregas-3-e-4.md).
--
-- Sete tabelas, a função que grava o gasto e o corpo novo de journey_spend e journey_ad_match. Depende de
-- 20261224230000_jornada_relatorio.sql. attribution_report (a aba Anúncios de hoje) não muda e não lê nada daqui.
--
-- Gasto é dado de caixa: RLS ligado e NENHUMA policy, de propósito. Só sai pelas rotas, para quem tem ads:manage.
--
-- Idempotente. O gate de drift não vê RLS, policy, ACL, CHECK nem corpo de função: conferir com
-- infra/tests/jornada-gasto-check.sql.

-- 1) A conta de anúncios. Sem ela não há gasto: moeda e fuso decidem se o gasto entra na soma.
create table if not exists public.ad_accounts (
  tenant_id    uuid not null references public.organizations(id) on delete cascade,
  platform     text not null,
  account_id   text not null,
  account_name text,
  currency     text,
  timezone     text,
  tax_pct      numeric(5,2),
  status       text not null default 'ativa',
  last_sync_at timestamptz,
  last_error   text,
  constraint ad_accounts_pkey primary key (tenant_id, platform, account_id),
  constraint ad_accounts_plataforma_valida check (platform in ('google', 'meta')),
  constraint ad_accounts_conta_tamanho check (char_length(account_id) between 1 and 64),
  constraint ad_accounts_imposto_valido check (tax_pct between 0 and 100),
  constraint ad_accounts_situacao_valida check (status in ('ativa', 'reautorizar', 'erro')),
  constraint ad_accounts_erro_tamanho check (char_length(last_error) <= 200)
);
comment on table public.ad_accounts is
  'Jornada: conta de anúncios de onde o gasto é lido. Fora de BRL ou de America/Sao_Paulo o gasto fica guardado e journey_spend não soma. Só service_role.';
comment on column public.ad_accounts.tax_pct is 'Imposto por cima do gasto, em %. Nulo = sem imposto. journey_spend já devolve com ele.';

-- 2) Campanha, conjunto e anúncio, com todo nome já visto.
create table if not exists public.ad_entities (
  tenant_id   uuid not null references public.organizations(id) on delete cascade,
  platform    text not null,
  kind        text not null,
  external_id text not null,
  account_id  text not null,
  parent_id   text,
  name        text,
  known_names text[] not null default '{}',
  status      text,
  synced_at   timestamptz not null default now(),
  constraint ad_entities_pkey primary key (tenant_id, platform, kind, external_id),
  constraint ad_entities_conta_fk foreign key (tenant_id, platform, account_id)
    references public.ad_accounts (tenant_id, platform, account_id) on delete cascade,
  constraint ad_entities_tipo_valido check (kind in ('campanha', 'conjunto', 'anuncio')),
  constraint ad_entities_id_tamanho check (char_length(external_id) between 1 and 64),
  constraint ad_entities_nomes_teto check (cardinality(known_names) <= 20)
);
comment on column public.ad_entities.known_names is
  'Todo nome já visto, mais os que a loja ligar à mão. É por eles que o texto do link acha a campanha renomeada.';

-- 3) O gasto por dia. Conjunto e anúncio vazios ('') = a linha da campanha: o que o Google cobrou nela e não está em
--    nenhum anúncio (campanha sem anúncio por palavra, arredondamento). Por isso o valor pode ser negativo em centavos.
create table if not exists public.ad_spend_daily (
  tenant_id   uuid not null references public.organizations(id) on delete cascade,
  platform    text not null,
  day         date not null,
  campaign_id text not null,
  adset_id    text not null default '',
  ad_id       text not null default '',
  account_id  text not null,
  cost        numeric(12,2) not null default 0,
  impressions bigint not null default 0,
  clicks      bigint not null default 0,
  lost_budget numeric(5,2),
  constraint ad_spend_daily_pkey primary key (tenant_id, platform, day, campaign_id, adset_id, ad_id),
  constraint ad_spend_daily_conta_fk foreign key (tenant_id, platform, account_id)
    references public.ad_accounts (tenant_id, platform, account_id) on delete cascade,
  constraint ad_spend_daily_perdido_valido check (lost_budget is null or (lost_budget between 0 and 100 and adset_id = '' and ad_id = ''))
);
comment on table public.ad_spend_daily is
  'Jornada: gasto por dia e anúncio. A soma das linhas de uma campanha é o total que a plataforma informa. Só service_role.';

-- 4) As tabelas da palavra: o G1b e o G3 gravam.
create table if not exists public.ad_keywords_daily (
  tenant_id   uuid not null references public.organizations(id) on delete cascade,
  day         date not null,
  campaign_id text not null,
  adset_id    text not null,
  keyword     text not null,
  match_type  text not null,
  cost        numeric(12,2) not null default 0,
  impressions bigint not null default 0,
  clicks      bigint not null default 0,
  constraint ad_keywords_daily_pkey primary key (tenant_id, day, campaign_id, adset_id, keyword, match_type)
);
create table if not exists public.google_click_keywords (
  tenant_id   uuid not null references public.organizations(id) on delete cascade,
  gclid       text not null,
  day         date not null,
  campaign_id text,
  adset_id    text,
  ad_id       text,
  keyword     text,
  match_type  text,
  constraint google_click_keywords_pkey primary key (tenant_id, gclid),
  constraint google_click_keywords_gclid_tamanho check (char_length(gclid) between 1 and 500)
);
comment on column public.google_click_keywords.keyword is 'Nulo = o clique existe e a campanha não compra palavra.';
create table if not exists public.search_terms_daily (
  tenant_id   uuid not null references public.organizations(id) on delete cascade,
  day         date not null,
  campaign_id text not null,
  adset_id    text not null,
  term        text not null,
  impressions bigint not null default 0,
  clicks      bigint not null default 0,
  cost        numeric(12,2) not null default 0,
  constraint search_terms_daily_pkey primary key (tenant_id, day, campaign_id, adset_id, term)
);
create table if not exists public.organic_queries_daily (
  tenant_id   uuid not null references public.organizations(id) on delete cascade,
  day         date not null,
  page        text not null,
  query       text not null,
  impressions bigint not null default 0,
  clicks      bigint not null default 0,
  position    numeric(6,2),
  -- Endereço e busca compridos não cabem na página do índice (limite de ~2.700 bytes).
  constraint organic_queries_daily_pkey primary key (tenant_id, day, page, query),
  constraint organic_queries_daily_tamanho check (octet_length(page) <= 1500 and octet_length(query) <= 800)
);

-- 5) RLS sem policy, e só service_role.
do $$
declare
  v_t text;
begin
  foreach v_t in array array['ad_accounts', 'ad_entities', 'ad_spend_daily', 'ad_keywords_daily', 'google_click_keywords',
                             'search_terms_daily', 'organic_queries_daily'] loop
    execute format('alter table public.%I enable row level security', v_t);
    execute format('revoke all on table public.%I from public, anon, authenticated', v_t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', v_t);
  end loop;
end
$$;

-- 6) Grava o gasto de uma conta, com os nomes. Com p_de e p_ate, a janela inteira é trocada na mesma transação: a linha
--    que a plataforma deixou de mandar sai. Sem eles, só grava por cima do que veio.
--    p_linhas: [{ dia, custo, impressoes, cliques, perdido, campanha: { id, nome, situacao }, conjunto, anuncio }]
create or replace function public.journey_spend_save(
  p_tenant uuid, p_platform text, p_account text, p_de date, p_ate date, p_linhas jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if p_tenant is null or p_platform is null or p_account is null or jsonb_typeof(p_linhas) is distinct from 'array'
     or (p_de is null) <> (p_ate is null) or p_de > p_ate then
    raise exception 'gasto invalido' using errcode = '22023';
  end if;
  if p_de is not null and exists (
       select 1 from jsonb_array_elements(p_linhas) as l(x) where (l.x ->> 'dia')::date not between p_de and p_ate) then
    raise exception 'gasto invalido: linha fora da janela' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('journey_spend:' || p_tenant::text || ':' || p_platform, 0));

  -- Os nomes. O atual é o do dia mais novo; known_names guarda os outros, na ordem em que apareceram, até 20.
  with
  vistos as (
    select e.kind, e.x ->> 'id' as id, e.pai, left(nullif(btrim(e.x ->> 'nome'), ''), 500) as nome,
           left(e.x ->> 'situacao', 40) as situacao, (l.x ->> 'dia')::date as dia
      from jsonb_array_elements(p_linhas) as l(x)
      cross join lateral (values
        ('campanha', l.x -> 'campanha', null::text),
        ('conjunto', l.x -> 'conjunto', l.x #>> '{campanha,id}'),
        ('anuncio', l.x -> 'anuncio', l.x #>> '{conjunto,id}')) as e(kind, x, pai)
     where e.x ->> 'id' <> ''
  ),
  atual as (
    select distinct on (v.kind, v.id) v.kind, v.id, v.pai, v.nome, v.situacao
      from vistos v order by v.kind, v.id, v.dia desc, v.nome nulls last
  ),
  -- Um por grafia, sem diferença de maiúscula e espaço; o atual sempre por último, para o teto nunca tirá-lo.
  nomes as (
    select x.kind, x.id, array_agg(x.nome order by x.ordem) as nomes
      from (select u.kind, u.id, (array_agg(u.nome order by u.ordem desc))[1] as nome, max(u.ordem) as ordem
              from (select e.kind, e.external_id as id, k.nome, k.n::bigint as ordem
                      from public.ad_entities e
                      join atual a on a.kind = e.kind and a.id = e.external_id
                      cross join lateral unnest(e.known_names) with ordinality as k(nome, n)
                     where e.tenant_id = p_tenant and e.platform = p_platform
                    union all
                    select v.kind, v.id, v.nome, 1000 + (v.dia - date '2000-01-01') from vistos v where v.nome is not null
                    union all
                    select a.kind, a.id, a.nome, 1000000 from atual a where a.nome is not null) u
             group by u.kind, u.id, public.journey_campaign_key(u.nome)) x
     group by x.kind, x.id
  )
  insert into public.ad_entities as t (tenant_id, platform, kind, external_id, account_id, parent_id, name, known_names, status, synced_at)
  select p_tenant, p_platform, a.kind, a.id, p_account, a.pai, a.nome,
         coalesce(n.nomes[greatest(cardinality(n.nomes) - 19, 1):], '{}'), a.situacao, now()
    from atual a left join nomes n on n.kind = a.kind and n.id = a.id
  on conflict (tenant_id, platform, kind, external_id) do update
    set account_id = excluded.account_id, parent_id = coalesce(excluded.parent_id, t.parent_id),
        name = coalesce(excluded.name, t.name), known_names = excluded.known_names,
        status = coalesce(excluded.status, t.status), synced_at = excluded.synced_at;

  if p_de is not null then
    delete from public.ad_spend_daily d
     where d.tenant_id = p_tenant and d.platform = p_platform and d.account_id = p_account and d.day between p_de and p_ate;
  end if;
  insert into public.ad_spend_daily as t (tenant_id, platform, day, campaign_id, adset_id, ad_id, account_id, cost, impressions, clicks, lost_budget)
  select p_tenant, p_platform, (l.x ->> 'dia')::date, l.x #>> '{campanha,id}', coalesce(l.x #>> '{conjunto,id}', ''),
         coalesce(l.x #>> '{anuncio,id}', ''), p_account, (l.x ->> 'custo')::numeric, coalesce((l.x ->> 'impressoes')::bigint, 0),
         coalesce((l.x ->> 'cliques')::bigint, 0), (l.x ->> 'perdido')::numeric
    from jsonb_array_elements(p_linhas) as l(x)
  on conflict (tenant_id, platform, day, campaign_id, adset_id, ad_id) do update
    set account_id = excluded.account_id, cost = excluded.cost, impressions = excluded.impressions, clicks = excluded.clicks,
        lost_budget = excluded.lost_budget;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
comment on function public.journey_spend_save(uuid, text, text, date, date, jsonb) is
  'Jornada: grava o gasto diário de uma conta e os nomes de campanha, conjunto e anúncio, numa transação. Só service_role.';

-- 7) As campanhas com gasto lido que podem entrar na soma, com um nome só de cada uma: é por ele que os relatórios juntam
--    gasto e visita. Nome igual em duas campanhas ganha o id, para uma não receber o gasto da outra. chaves = tudo que, no
--    texto do link, quer dizer esta campanha: os nomes já vistos e o id dela.
create or replace function public.journey_spend_campaigns(p_tenant uuid)
returns table (platform text, campaign_id text, campaign text, tax_pct numeric, chaves text[])
language sql
stable
security definer
set search_path = ''
as $$
  select c.platform, c.external_id,
         case when count(*) over (partition by public.journey_campaign_key(c.nome)) > 1 then c.nome || ' (' || c.external_id || ')' else c.nome end,
         c.tax_pct,
         array(select distinct public.journey_campaign_key(k.nome) from unnest(c.known_names || array[c.nome, c.external_id]) as k(nome)
                where public.journey_campaign_key(k.nome) is not null)
    from (select e.platform, e.external_id, e.known_names, a.tax_pct, coalesce(nullif(btrim(e.name), ''), e.external_id) as nome
            from public.ad_entities e
            join public.ad_accounts a on a.tenant_id = e.tenant_id and a.platform = e.platform and a.account_id = e.account_id
           where e.tenant_id = p_tenant and e.kind = 'campanha' and a.currency = 'BRL' and a.timezone = 'America/Sao_Paulo') c;
$$;
comment on function public.journey_spend_campaigns(uuid) is
  'Jornada: campanhas com gasto lido, o nome único de cada uma e os textos de link que apontam para ela. Só service_role.';

-- 8) O gasto dos relatórios: o lido, com o imposto da conta, mais o lançado à mão nos dias em que a campanha dele não tem
--    gasto lido. Loja sem conta conectada: igual a antes.
create or replace function public.journey_spend(p_tenant uuid, p_de date, p_ate date)
returns table (platform text, campaign_id text, campaign text, adset_id text, adset text, ad_id text, ad text, cost numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with
  campanhas as materialized (select * from public.journey_spend_campaigns(p_tenant)),
  lido as (
    select d.platform, d.campaign_id, c.campaign, d.adset_id, d.ad_id,
           round(sum(d.cost) * (1 + coalesce(min(c.tax_pct), 0) / 100), 2) as cost
      from public.ad_spend_daily d
      join campanhas c on c.platform = d.platform and c.campaign_id = d.campaign_id
     where d.tenant_id = p_tenant and d.day between p_de and p_ate
     group by d.platform, d.campaign_id, c.campaign, d.adset_id, d.ad_id
  ),
  -- Lançamento de 30 dias num período que pega 7 deles entra como valor × 7/30, como em attribution_report.
  a_mao as (
    select g.chave, g.nome, g.amount, g.ends_on - g.starts_on + 1 as dias_do_lancamento,
           least(g.ends_on, p_ate) - greatest(g.starts_on, p_de) + 1
           - (select count(distinct d.day)
                from campanhas c
                join public.ad_spend_daily d on d.tenant_id = p_tenant and d.platform = c.platform and d.campaign_id = c.campaign_id
               where g.chave = any (c.chaves) and d.day between greatest(g.starts_on, p_de) and least(g.ends_on, p_ate)) as dias
      from (select s.*, public.journey_campaign_key(s.utm_campaign) as chave,
                   min(s.utm_campaign) over (partition by public.journey_campaign_key(s.utm_campaign)) as nome
              from public.ad_spend s where s.tenant_id = p_tenant) g
     where g.starts_on <= p_ate and g.ends_on >= p_de
  )
  select l.platform, l.campaign_id, l.campaign, nullif(l.adset_id, ''), j.name, nullif(l.ad_id, ''), a.name, l.cost
    from lido l
    left join public.ad_entities j on j.tenant_id = p_tenant and j.platform = l.platform and j.kind = 'conjunto' and j.external_id = l.adset_id
    left join public.ad_entities a on a.tenant_id = p_tenant and a.platform = l.platform and a.kind = 'anuncio' and a.external_id = l.ad_id
  union all
  select 'manual', null,
         -- O mesmo nome da campanha lida, quando só uma pode ser a dele.
         coalesce((select min(c.campaign) from campanhas c where m.chave = any (c.chaves) having count(*) = 1), min(m.nome)),
         null, null, null, null, round(sum(m.amount * (m.dias::numeric / m.dias_do_lancamento)), 2)
    from a_mao m
   where m.dias > 0
   group by m.chave;
$$;
comment on function public.journey_spend(uuid, date, date) is
  'Jornada: a única fonte de gasto dos relatórios, por anúncio no período: o lido das plataformas e, nos dias sem leitura, o lançado à mão. Só service_role.';

-- 9) A campanha do gasto a que uma visita pertence: pelo anúncio; sem ele, pelo texto do link. Texto que serve a duas
--    campanhas não escolhe nenhuma.
create or replace function public.journey_ad_match(p_tenant uuid, p_ad_id text, p_campaign text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  with
  alvo as materialized (select public.journey_campaign_key(p_campaign) as chave),
  campanhas as materialized (select * from public.journey_spend_campaigns(p_tenant)),
  pelo_anuncio as (
    select min(c.campaign) as campaign, count(*) as n
      from public.ad_entities a
      join public.ad_entities j on j.tenant_id = a.tenant_id and j.platform = a.platform and j.kind = 'conjunto' and j.external_id = a.parent_id
      join campanhas c on c.platform = j.platform and c.campaign_id = j.parent_id
     where a.tenant_id = p_tenant and a.kind = 'anuncio' and a.external_id = p_ad_id
  ),
  pelo_texto as (
    select min(c.campaign) as campaign, count(*) as n from campanhas c, alvo where alvo.chave = any (c.chaves)
  )
  select case when i.n = 1 then i.campaign
              when t.n = 1 then t.campaign
              when t.n > 1 then null
              else (select min(s.utm_campaign) from public.ad_spend s, alvo
                     where s.tenant_id = p_tenant and public.journey_campaign_key(s.utm_campaign) = alvo.chave) end
    from pelo_anuncio i, pelo_texto t;
$$;
comment on function public.journey_ad_match(uuid, text, text) is
  'Jornada: o journey_spend.campaign a que uma visita ou um crédito pertence; nulo sem gasto ou com nome repetido. Só service_role.';

-- 10) Privilégios: função nova nasce executável por authenticated (default privilege do Supabase).
do $$
declare
  v_f regprocedure;
begin
  for v_f in
    select p.oid::regprocedure from pg_catalog.pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname = any (array['journey_spend', 'journey_ad_match', 'journey_spend_campaigns', 'journey_spend_save'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_f);
    execute format('grant execute on function %s to service_role', v_f);
  end loop;
end
$$;
