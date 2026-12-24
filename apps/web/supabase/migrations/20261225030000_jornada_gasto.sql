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
  -- A loja desliga a conta escolhida por engano. Conta trocada continua somando até ela desligar.
  included     boolean not null default true,
  status       text not null default 'ativa',
  last_sync_at timestamptz,
  last_error   text,
  -- Se o gasto dela entra na soma: a única cópia da regra. Os fusos são os do Brasil em UTC-3, onde o dia é o mesmo.
  counts       boolean not null generated always as (included and coalesce(currency = 'BRL' and timezone in (
    'America/Sao_Paulo', 'America/Bahia', 'America/Fortaleza', 'America/Recife', 'America/Maceio', 'America/Belem',
    'America/Araguaina', 'America/Santarem'), false)) stored,
  constraint ad_accounts_pkey primary key (tenant_id, platform, account_id),
  constraint ad_accounts_plataforma_valida check (platform in ('google', 'meta')),
  constraint ad_accounts_conta_tamanho check (char_length(account_id) between 1 and 64),
  constraint ad_accounts_imposto_valido check (tax_pct between 0 and 100),
  constraint ad_accounts_situacao_valida check (status in ('ativa', 'reautorizar', 'erro')),
  constraint ad_accounts_erro_tamanho check (char_length(last_error) <= 200)
);
comment on table public.ad_accounts is
  'Jornada: conta de anúncios de onde o gasto é lido. Com counts falso (moeda, fuso ou included) o gasto fica guardado e journey_spend não soma. Só service_role.';
comment on column public.ad_accounts.tax_pct is 'Imposto por cima do gasto, em %. Nulo = sem imposto. journey_spend já devolve com ele.';

-- 2) Campanha, conjunto e anúncio, com todo nome já visto. keys sai sozinha dos nomes: é o que, no texto do link, quer
--    dizer esta campanha. O nome com o id entra porque é o que a tela
--    mostra (journey_spend_label), e a loja pode lançar gasto com ele. Fica gravada porque os relatórios procuram por ela uma vez por anúncio.
create or replace function public.journey_name_keys(p_names text[], p_name text, p_id text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct k.chave), '{}')
    from (select public.journey_campaign_key(x.nome) as chave from unnest(p_names || array[p_name, p_id, p_name || ' (' || p_id || ')']) as x(nome)) k
   where k.chave is not null;
$$;
create table if not exists public.ad_entities (
  tenant_id   uuid not null references public.organizations(id) on delete cascade,
  platform    text not null,
  kind        text not null,
  external_id text not null,
  account_id  text not null,
  parent_id   text,
  name        text,
  known_names text[] not null default '{}',
  picks       text[] not null default '{}',
  status      text,
  synced_at   timestamptz not null default now(),
  keys        text[] not null generated always as (public.journey_name_keys(known_names, name, external_id)) stored,
  constraint ad_entities_pkey primary key (tenant_id, platform, kind, external_id),
  constraint ad_entities_conta_fk foreign key (tenant_id, platform, account_id)
    references public.ad_accounts (tenant_id, platform, account_id) on delete cascade,
  constraint ad_entities_tipo_valido check (kind in ('campanha', 'conjunto', 'anuncio')),
  constraint ad_entities_id_tamanho check (char_length(external_id) between 1 and 64),
  constraint ad_entities_nomes_teto check (cardinality(known_names) <= 20),
  constraint ad_entities_apontados_teto check (cardinality(picks) <= 50 and (kind = 'campanha' or picks = '{}'))
);
comment on column public.ad_entities.known_names is
  'Todo nome já visto. É por eles que o texto do link acha a campanha renomeada.';
comment on column public.ad_entities.picks is
  'Nomes que a loja apontou à mão para esta campanha, já como journey_campaign_key. Um nome aponta para uma campanha só na loja: gravar por journey_spend_pick.';

-- O id do anúncio chega sem a plataforma, que vem antes dele na chave primária.
create index if not exists ad_entities_external_idx on public.ad_entities (tenant_id, external_id, kind);
create index if not exists ad_entities_keys_idx on public.ad_entities using gin (keys, picks) where kind = 'campanha';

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
  v_antigo boolean;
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

  -- Dias mais velhos que os guardados (planilha de um mês passado) não trocam o nome de quem já existe. O Google manda o
  -- nome de hoje em qualquer dia.
  v_antigo := p_platform <> 'google' and exists (
    select 1 from public.ad_spend_daily d
     where d.tenant_id = p_tenant and d.platform = p_platform and d.account_id = p_account
       and d.day > (select max((l.x ->> 'dia')::date) from jsonb_array_elements(p_linhas) as l(x)));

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
        name = case when v_antigo then coalesce(t.name, excluded.name) else coalesce(excluded.name, t.name) end, known_names = excluded.known_names,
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

-- 6b) A loja aponta um nome para uma campanha, e ele sai das outras. p_id nulo = desfaz.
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
  update public.ad_entities e set picks = array_remove(e.picks, v_chave)
   where e.tenant_id = p_tenant and e.kind = 'campanha' and e.picks @> array[v_chave]
     and (e.platform, e.external_id) is distinct from (p_platform, p_id);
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
comment on function public.journey_spend_pick(uuid, text, text, text) is
  'Jornada: liga à mão um nome do link a uma campanha e o tira das outras da loja; sem campanha, desfaz. Só service_role.';

-- 7) As campanhas com gasto lido que podem entrar na soma, com um nome só de cada uma: é por ele que os relatórios juntam
--    gasto e visita. Nome que também serve, ou já serviu, a outra campanha ganha o id: sem isso o texto repetido, que
--    não escolhe ninguém, cairia na que se chama assim hoje.
create or replace function public.journey_spend_label(p_tenant uuid, p_platform text, p_id text, p_name text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  -- materialized: a chave uma vez por chamada, e não uma vez por campanha.
  with n as materialized (
    select x.nome, array[public.journey_campaign_key(x.nome)] as chave from (select coalesce(nullif(btrim(p_name), ''), p_id) as nome) x)
  select case when exists (
                select 1 from public.ad_entities o
                  join public.ad_accounts a on a.tenant_id = o.tenant_id and a.platform = o.platform and a.account_id = o.account_id
                 where o.tenant_id = p_tenant and o.kind = 'campanha' and (o.platform <> p_platform or o.external_id <> p_id)
                   and o.keys @> n.chave
                   and a.counts)
              then n.nome || ' (' || p_id || ')' else n.nome end
    from n;
$$;
comment on function public.journey_spend_label(uuid, text, text, text) is
  'Jornada: o nome único de uma campanha nos relatórios. Só service_role.';

create or replace function public.journey_spend_campaigns(p_tenant uuid)
returns table (platform text, campaign_id text, campaign text, tax_pct numeric, chaves text[], picks text[], lido_de date, lido_ate date)
language sql
stable
security definer
set search_path = ''
as $$
  -- Os dias que a conta já leu: a leitura é contínua, do dia mais velho guardado até a última que deu certo.
  with contas as materialized (
    select a.platform, a.account_id, a.tax_pct, (a.last_sync_at at time zone 'America/Sao_Paulo')::date as lido_ate,
           (select min(d.day) from public.ad_spend_daily d
             where d.tenant_id = p_tenant and d.platform = a.platform and d.account_id = a.account_id) as lido_de
      from public.ad_accounts a
     where a.tenant_id = p_tenant and a.counts
  )
  select e.platform, e.external_id, public.journey_spend_label(p_tenant, e.platform, e.external_id, e.name), c.tax_pct, e.keys, e.picks,
         c.lido_de, c.lido_ate
    from public.ad_entities e
    join contas c on c.platform = e.platform and c.account_id = e.account_id
   where e.tenant_id = p_tenant and e.kind = 'campanha';
$$;
comment on function public.journey_spend_campaigns(uuid) is
  'Jornada: campanhas com gasto lido, o nome único de cada uma, os textos de link que apontam para ela e os dias que a conta dela já leu. Só service_role.';

-- 8) O gasto dos relatórios: o lido, com o imposto da conta, mais o lançado à mão nos dias que a conta da campanha dele não
--    leu. Dia lido sem linha é gasto zero (a plataforma não manda linha zerada), e não falta de leitura: contar o
--    lançamento nele somaria os dois. Loja sem conta conectada: igual a antes.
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
           -- Quatro casas: com duas, o imposto de centavos sumiria no arredondamento de cada anúncio.
           round(sum(d.cost) * (1 + coalesce(min(c.tax_pct), 0) / 100), 4) as cost
      from public.ad_spend_daily d
      join campanhas c on c.platform = d.platform and c.campaign_id = d.campaign_id
     where d.tenant_id = p_tenant and d.day between p_de and p_ate
     group by d.platform, d.campaign_id, c.campaign, d.adset_id, d.ad_id
  ),
  -- Lançamento de 30 dias num período que pega 7 deles entra como valor × 7/30, como em attribution_report.
  lancamentos as materialized (
    select g.id, g.chave, g.nome, g.amount, g.ends_on - g.starts_on + 1 as dias_do_lancamento,
           greatest(g.starts_on, p_de) as de, least(g.ends_on, p_ate) as ate
      from (select s.*, public.journey_campaign_key(s.utm_campaign) as chave,
                   min(s.utm_campaign) over (partition by public.journey_campaign_key(s.utm_campaign)) as nome
              from public.ad_spend s where s.tenant_id = p_tenant) g
     where g.starts_on <= p_ate and g.ends_on >= p_de
  ),
  textos as materialized (
    select y.*, k.chave, false as apontado from campanhas y cross join lateral unnest(y.chaves) as k(chave)
    union all
    select y.*, k.chave, true from campanhas y cross join lateral unnest(y.picks) as k(chave)
  ),
  candidatas as materialized (
    select m.chave, c.platform, c.campaign_id, c.campaign, c.lido_de, c.lido_ate
      from (select distinct x.chave from lancamentos x) m
      join textos c on c.chave = m.chave
     -- O nome apontado à mão ganha dos que a campanha já teve.
     where c.apontado or not exists (select 1 from textos o where o.chave = c.chave and o.apontado)
  ),
  -- Antes de juntar com os lançamentos: com a estatística velha, o banco relia o histórico inteiro a cada um.
  dias_com_gasto as materialized (
    select distinct d.platform, d.campaign_id, d.day from public.ad_spend_daily d
     where d.tenant_id = p_tenant and d.day between p_de and p_ate
  ),
  -- union: o dia que duas campanhas de mesmo nome leram sai uma vez só.
  trocados as (
    select x.id, count(*) as dias from (
      select m.id, t.dia::date as dia
        from lancamentos m join candidatas c on c.chave = m.chave
        cross join lateral generate_series(greatest(m.de, c.lido_de)::timestamp, least(m.ate, c.lido_ate)::timestamp, interval '1 day') as t(dia)
       -- least e greatest pulam nulo: conta que nunca leu passaria por lida inteira.
       where num_nulls(c.lido_de, c.lido_ate) = 0
      union
      select m.id, d.day
        from lancamentos m join candidatas c on c.chave = m.chave
        join dias_com_gasto d on d.platform = c.platform and d.campaign_id = c.campaign_id and d.day between m.de and m.ate) x
     group by x.id
  ),
  -- Lançamento de 30 dias num período que pega 7 deles entra como valor × 7/30, como em attribution_report.
  a_mao as (
    select m.chave, m.nome, m.amount, m.dias_do_lancamento, m.ate - m.de + 1 - coalesce(t.dias, 0) as dias
      from lancamentos m left join trocados t on t.id = m.id
  )
  select l.platform, l.campaign_id, l.campaign, nullif(l.adset_id, ''), j.name, nullif(l.ad_id, ''), a.name, l.cost
    from lido l
    left join public.ad_entities j on j.tenant_id = p_tenant and j.platform = l.platform and j.kind = 'conjunto' and j.external_id = l.adset_id
    left join public.ad_entities a on a.tenant_id = p_tenant and a.platform = l.platform and a.kind = 'anuncio' and a.external_id = l.ad_id
  union all
  select 'manual', null,
         -- O mesmo nome da campanha lida, quando só uma pode ser a dele.
         coalesce((select min(c.campaign) from candidatas c where c.chave = m.chave having count(*) = 1), min(m.nome)),
         null, null, null, null, round(sum(m.amount * (m.dias::numeric / m.dias_do_lancamento)), 2)
    from a_mao m
   where m.dias > 0
   group by m.chave;
$$;
comment on function public.journey_spend(uuid, date, date) is
  'Jornada: a única fonte de gasto dos relatórios, por anúncio no período: o lido das plataformas e, nos dias sem leitura, o lançado à mão. Só service_role.';

-- 9) A campanha do gasto a que uma visita pertence: pelo anúncio; sem ele, pelo texto do link, primeiro o
--    que a loja apontou à mão. Texto que serve a duas
--    campanhas não escolhe nenhuma.
create or replace function public.journey_ad_match(p_tenant uuid, p_ad_id text, p_campaign text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_chave text := public.journey_campaign_key(p_campaign);
  v_n     bigint := 0;
  v_plataforma text;
  v_id    text;
  v_nome  text;
  v_fora  boolean := false;
begin
  -- Buscas em sequência, cada uma num índice: os relatórios chamam isto uma vez por anúncio.
  if p_ad_id <> '' then
    select count(*), min(c.platform), min(c.external_id), min(c.name) into v_n, v_plataforma, v_id, v_nome
      from public.ad_entities n
      join public.ad_entities j on j.tenant_id = p_tenant and j.platform = n.platform and j.kind = 'conjunto' and j.external_id = n.parent_id
      join public.ad_entities c on c.tenant_id = p_tenant and c.platform = j.platform and c.kind = 'campanha' and c.external_id = j.parent_id
      join public.ad_accounts a on a.tenant_id = p_tenant and a.platform = c.platform and a.account_id = c.account_id
     where n.tenant_id = p_tenant and n.kind = 'anuncio' and n.external_id = p_ad_id
       and a.counts;
    v_fora := v_n = 0 and exists (
      select 1 from public.ad_entities n where n.tenant_id = p_tenant and n.kind = 'anuncio' and n.external_id = p_ad_id);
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
  -- O anúncio é conhecido e a conta dele não soma: o texto não pode dá-lo a uma campanha de outra conta.
  if v_n > 0 and v_fora then return null; end if;
  if v_n = 1 then return public.journey_spend_label(p_tenant, v_plataforma, v_id, v_nome); end if;
  if v_n > 1 then return null; end if;
  return (select min(s.utm_campaign) from public.ad_spend s
           where s.tenant_id = p_tenant and public.journey_campaign_key(s.utm_campaign) = v_chave);
end;
$$;
comment on function public.journey_ad_match(uuid, text, text) is
  'Jornada: o journey_spend.campaign a que uma visita ou um crédito pertence; nulo sem gasto ou com nome repetido. Só service_role.';

-- 10) Privilégios: função nova nasce executável por authenticated (default privilege do Supabase). Uma a uma, e não num
--     laço: é o que privilegio-definer.test.ts lê.
revoke all on function public.journey_name_keys(text[], text, text) from public, anon, authenticated;
grant execute on function public.journey_name_keys(text[], text, text) to service_role;
revoke all on function public.journey_spend_save(uuid, text, text, date, date, jsonb) from public, anon, authenticated;
grant execute on function public.journey_spend_save(uuid, text, text, date, date, jsonb) to service_role;
revoke all on function public.journey_spend_pick(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.journey_spend_pick(uuid, text, text, text) to service_role;
revoke all on function public.journey_spend_label(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.journey_spend_label(uuid, text, text, text) to service_role;
revoke all on function public.journey_spend_campaigns(uuid) from public, anon, authenticated;
grant execute on function public.journey_spend_campaigns(uuid) to service_role;
revoke all on function public.journey_spend(uuid, date, date) from public, anon, authenticated;
grant execute on function public.journey_spend(uuid, date, date) to service_role;
revoke all on function public.journey_ad_match(uuid, text, text) from public, anon, authenticated;
grant execute on function public.journey_ad_match(uuid, text, text) to service_role;
