-- 2026-12-25 — Jornada, W0b: as conversas que a Meta informa, ao lado do gasto diário.
--
-- Depende de 20261225030000_jornada_gasto.sql. journey_spend não muda: quem quer conversa lê journey_spend_conversations.
-- O app anterior não manda a chave `conversas` e continua gravando: fica nulo.
--
-- Idempotente. O gate de drift não vê ACL nem corpo de função: conferir com infra/tests/jornada-conversas-check.sql.

alter table public.ad_spend_daily add column if not exists conversations integer;
comment on column public.ad_spend_daily.conversations is
  'Conversas que a plataforma informa. Nulo = não se sabe (Google, ou lido antes da coluna). Como em cost, a linha da campanha é o total dela menos os anúncios, e pode ser negativa.';

-- O corpo de 20261225030000_jornada_gasto.sql; muda só a coluna conversations no insert e no on conflict.
-- p_linhas ganha, opcional: conversas.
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
  insert into public.ad_spend_daily as t (tenant_id, platform, day, campaign_id, adset_id, ad_id, account_id, cost, impressions, clicks, lost_budget, conversations)
  select p_tenant, p_platform, (l.x ->> 'dia')::date, l.x #>> '{campanha,id}', coalesce(l.x #>> '{conjunto,id}', ''),
         coalesce(l.x #>> '{anuncio,id}', ''), p_account, (l.x ->> 'custo')::numeric, coalesce((l.x ->> 'impressoes')::bigint, 0),
         coalesce((l.x ->> 'cliques')::bigint, 0), (l.x ->> 'perdido')::numeric,
         (l.x ->> 'conversas')::integer
    from jsonb_array_elements(p_linhas) as l(x)
  on conflict (tenant_id, platform, day, campaign_id, adset_id, ad_id) do update
    set account_id = excluded.account_id, cost = excluded.cost, impressions = excluded.impressions, clicks = excluded.clicks,
        lost_budget = excluded.lost_budget, conversations = excluded.conversations;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- As mesmas contas e o mesmo nome de campanha de journey_spend. ad_id nulo = a linha da campanha.
create or replace function public.journey_spend_conversations(p_tenant uuid, p_de date, p_ate date)
returns table (platform text, campaign_id text, campaign text, ad_id text, conversations bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with campanhas as materialized (select * from public.journey_spend_campaigns(p_tenant))
  select d.platform, d.campaign_id, c.campaign, nullif(d.ad_id, ''), sum(d.conversations)
    from public.ad_spend_daily d
    join campanhas c on c.platform = d.platform and c.campaign_id = d.campaign_id
   where d.tenant_id = p_tenant and d.day between p_de and p_ate
   group by d.platform, d.campaign_id, c.campaign, d.ad_id
  -- Soma nula (nada se sabe) também fica de fora.
  having sum(d.conversations) <> 0;
$$;
comment on function public.journey_spend_conversations(uuid, date, date) is
  'Jornada: conversas informadas pela plataforma, por campanha e anúncio no período, das contas que somam. Só service_role.';

revoke all on function public.journey_spend_save(uuid, text, text, date, date, jsonb) from public, anon, authenticated;
grant execute on function public.journey_spend_save(uuid, text, text, date, date, jsonb) to service_role;
revoke all on function public.journey_spend_conversations(uuid, date, date) from public, anon, authenticated;
grant execute on function public.journey_spend_conversations(uuid, date, date) to service_role;
