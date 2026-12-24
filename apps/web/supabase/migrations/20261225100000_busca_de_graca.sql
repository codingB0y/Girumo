-- 2026-12-25 — Jornada, G3: a busca de graça do Google (Search Console). Contrato em apps/web/system/jornada/G3.md.
--
-- A conta de serviço da Girumo é UMA para todas as lojas, então o banco é quem diz de quem é cada endereço:
-- organic_properties tem uma propriedade por loja e um endereço por loja, e só journey_search_claim cria a linha.
-- Depende de 20261225030000_jornada_gasto.sql (organic_queries_daily). A faxina
-- está em 20261225120000_faxina_busca_e_conversoes.sql.
--
-- Idempotente. O gate de drift não vê RLS, policy, ACL, CHECK nem corpo de função: conferir com
-- infra/tests/jornada-busca-check.sql.

-- 1) A propriedade do Search Console que a loja ligou. RLS ligado e NENHUMA policy: só sai pelas rotas.
create table if not exists public.organic_properties (
  tenant_id    uuid not null references public.organizations(id) on delete cascade,
  property     text not null,
  -- O endereço sem "www.": o que não pode ser de duas lojas, seja a propriedade de domínio ou de prefixo.
  host         text not null,
  status       text not null default 'ativa',
  last_sync_at timestamptz,
  last_error   text,
  created_at   timestamptz not null default now(),
  constraint organic_properties_pkey primary key (tenant_id),
  constraint organic_properties_property_key unique (property),
  constraint organic_properties_host_key unique (host),
  constraint organic_properties_host_valido check (host ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' and host !~ '^www\.' and char_length(host) <= 253),
  constraint organic_properties_do_host check (property = any (array[
    'sc-domain:' || host, 'https://www.' || host || '/', 'https://' || host || '/', 'http://www.' || host || '/', 'http://' || host || '/'])),
  constraint organic_properties_situacao_valida check (status in ('ativa', 'reautorizar', 'erro')),
  constraint organic_properties_erro_tamanho check (char_length(last_error) <= 200)
);
comment on table public.organic_properties is
  'Jornada: a propriedade do Search Console de cada loja. Uma por loja, e um endereço serve a uma loja só. Só service_role.';
alter table public.organic_properties enable row level security;
revoke all on table public.organic_properties from public, anon, authenticated;
grant select, insert, update, delete on table public.organic_properties to service_role;

-- 1b) Quem já ligou cada endereço. O acesso no Search Console continua depois que a loja sai ou troca de site (ninguém
--     lembra de tirar o e-mail), então o endereço não volta a ficar livre para outra loja. Sem FK de propósito: a linha
--     sobrevive à loja. Passar um endereço para outra conta é com o suporte, apagando a linha.
create table if not exists public.organic_host_owners (
  host       text not null,
  tenant_id  uuid not null,
  claimed_at timestamptz not null default now(),
  constraint organic_host_owners_pkey primary key (host)
);
comment on table public.organic_host_owners is
  'Jornada: a primeira loja que ligou a busca de cada endereço; só ela liga de novo. Só service_role.';
alter table public.organic_host_owners enable row level security;
revoke all on table public.organic_host_owners from public, anon, authenticated;
grant select, insert, update, delete on table public.organic_host_owners to service_role;

-- 2) A loja pode ligar a busca deste endereço? 'ok', 'sem_site' (não está nos sites dela), 'sem_visita' (a etiqueta
--    nunca mediu visita lá) ou 'outra_loja' (outra declarou o mesmo endereço, um acima ou um abaixo dele). A rota
--    pergunta antes de falar com o Google: endereço que não é da loja não vira consulta.
create or replace function public.journey_search_check(p_tenant uuid, p_host text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_www text := 'www.' || p_host;
begin
  if p_tenant is null or p_host is null or p_host !~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' or p_host ~ '^www\.' then
    return 'sem_site';
  end if;
  if not exists (select 1 from public.journey_sites s
                  where s.tenant_id = p_tenant and s.allowed_domains && array[p_host, v_www]) then
    return 'sem_site';
  end if;
  if exists (
    select 1
      from (select s.tenant_id, unnest(s.allowed_domains) as d from public.journey_sites s
            union all
            select f.tenant_id, unnest(f.allowed_domains) from public.chat_flows f
            union all
            select c.tenant_id, c.hostname from public.custom_domains c where c.status = 'active'
            union all
            select o.tenant_id, o.host from public.organic_properties o
            union all
            select w.tenant_id, w.host from public.organic_host_owners w) x
     cross join lateral (select regexp_replace(lower(x.d), '^www\.', '') as h) n
     where x.tenant_id <> p_tenant
       and (n.h = p_host or right(n.h, length(p_host) + 1) = '.' || p_host
            -- "Acima" só vale se for um endereço de alguém: os sites de um chat não passam por essa conferência, e uma loja
            -- com "com.br" (ou "br", de "www.br") na lista bloquearia todas as outras.
            or (right(p_host, length(n.h) + 1) = '.' || n.h
                and n.h ~ '\.'
                and n.h !~ '^(com|net|org|edu|gov|art|blog|eco|emp|etc|ind|inf|log|adv|app|mus|tur|nom|imb|srv|vet|wiki|ong)\.br$'
                and n.h !~ '^(com|net|org|edu|gov|co)\.[a-z]{2}$'
                and n.h <> all (array['myshopify.com', 'lojavirtualnuvem.com.br', 'nuvemshop.com.br', 'lojaintegrada.com.br'])))
  ) then
    return 'outra_loja';
  end if;
  -- Só a etiqueta: visita gravada pelo servidor (pedido, link) não diz que o site é da loja.
  if not exists (select 1 from public.journey_visits v
                  where v.tenant_id = p_tenant and v.origin = 'etiqueta' and v.landing_host in (p_host, v_www)) then
    return 'sem_visita';
  end if;
  return 'ok';
end;
$$;
comment on function public.journey_search_check(uuid, text) is
  'Jornada: se o endereço pode ligar a busca de graça desta loja. Só service_role.';

-- 3) Grava a propriedade que respondeu ao teste, conferindo tudo de novo na mesma transação. Trocou de endereço: a busca
--    do antigo sai, para não misturar. Devolve o mesmo que journey_search_check.
create or replace function public.journey_search_claim(p_tenant uuid, p_property text, p_host text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_situacao text;
  v_antes text;
begin
  -- Uma por vez no banco inteiro: duas lojas não passam juntas pela conferência.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_search_claim', 0));
  v_situacao := public.journey_search_check(p_tenant, p_host);
  if v_situacao <> 'ok' then return v_situacao; end if;
  select o.host into v_antes from public.organic_properties o where o.tenant_id = p_tenant for update;
  if v_antes is distinct from p_host then
    delete from public.organic_queries_daily q where q.tenant_id = p_tenant;
    -- Sem os dias, o que a tarefa já leu não vale mais: voltar a um endereço antigo lê tudo de novo.
    update public.journey_sources j set state = j.state - 'propriedade'
     where j.tenant_id = p_tenant and j.source = 'busca_de_graca';
  end if;
  insert into public.organic_host_owners (host, tenant_id) values (p_host, p_tenant) on conflict (host) do nothing;
  insert into public.organic_properties as t (tenant_id, property, host) values (p_tenant, p_property, p_host)
  on conflict (tenant_id) do update
    set last_sync_at = case when t.property = excluded.property then t.last_sync_at end,
        property = excluded.property, host = excluded.host, status = 'ativa', last_error = null;
  return 'ok';
end;
$$;
comment on function public.journey_search_claim(uuid, text, text) is
  'Jornada: o único caminho que liga uma propriedade do Search Console a uma loja. Só service_role.';

-- 4) Troca um dia inteiro. A loja que trocou de propriedade no meio, ou tirou o endereço dos sites dela, não grava.
--    p_linhas: [{ pagina, consulta, impressoes, cliques, posicao }]; consulta '' = o que o Google escondeu.
create or replace function public.journey_search_save(p_tenant uuid, p_property text, p_dia date, p_linhas jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
set jit = off
as $$
declare
  v_n integer;
begin
  if p_tenant is null or p_property is null or p_dia is null or jsonb_typeof(p_linhas) is distinct from 'array' then
    raise exception 'busca invalida' using errcode = '22023';
  end if;
  perform 1 from public.organic_properties o
    join public.journey_sites s on s.tenant_id = o.tenant_id and s.allowed_domains && array[o.host, 'www.' || o.host]
   where o.tenant_id = p_tenant and o.property = p_property
     for update of o;
  if not found then raise exception 'propriedade trocada' using errcode = '22023'; end if;
  delete from public.organic_queries_daily q where q.tenant_id = p_tenant and q.day = p_dia;
  insert into public.organic_queries_daily (tenant_id, day, page, query, impressions, clicks, position)
  select p_tenant, p_dia, x.pagina, x.consulta, x.impressoes, x.cliques, x.posicao
    from jsonb_to_recordset(p_linhas) as x(pagina text, consulta text, impressoes bigint, cliques bigint, posicao numeric);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
comment on function public.journey_search_save(uuid, text, date, jsonb) is
  'Jornada: troca um dia da busca de graça de uma loja, numa transação. Só service_role.';

-- 5) Privilégios: função nova nasce executável por authenticated (default privilege do Supabase).
revoke all on function public.journey_search_check(uuid, text) from public, anon, authenticated;
grant execute on function public.journey_search_check(uuid, text) to service_role;
revoke all on function public.journey_search_claim(uuid, text, text) from public, anon, authenticated;
grant execute on function public.journey_search_claim(uuid, text, text) to service_role;
revoke all on function public.journey_search_save(uuid, text, date, jsonb) from public, anon, authenticated;
grant execute on function public.journey_search_save(uuid, text, date, jsonb) to service_role;
