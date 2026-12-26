-- 2026-12-26: quanto cada grupo vendeu. Contrato em apps/web/system/planos/V1-A.md.
--
-- A regra, num lugar só (sales_first_group): a venda é do primeiro grupo em que a Girumo viu a compradora, entre os grupos
-- em que ela estava quando comprou. "Estava" quer dizer uma das duas:
--   1. entrou por ele: contato (leads) com o grupo de origem e a entrada antes da compra;
--   2. está na lista do grupo (group_participants), já tinha aparecido nela antes da compra e, na última leitura feita antes
--      da compra, ainda estava lá.
-- A lista nunca apaga quem saiu: a linha para no `last_seen_at`. A leitura é diária e às vezes falha por semanas, então o
-- corte não é um número de dias: é "houve outra leitura entre a última vez em que ela apareceu e a compra?".
--
-- Não contam: grupo que a loja não administra, equipe (admin em qualquer grupo da loja), número da própria loja, telefone de
-- mais de uma pessoa, número de fora do Brasil e pessoa esquecida. A venda delas fica fora dos grupos, nunca some do total.
--
-- Só funções, idempotente. Regra e ACL: infra/tests/sales-by-group-check.sql.

-- 1) O que é venda: tudo o que está em orders. Com a Jornada ligada, também a paga na Yampi que não tem pedido em orders, em
--    loja sem o Bling ativo (com ele, a venda ainda vai chegar por lá). A mesma conta de journey_rel_sales: as duas telas
--    dão o mesmo total.
create or replace function public.sales_counted(p_tenant uuid, p_from timestamptz, p_to timestamptz)
returns table (id uuid, phone_key text, sold_at timestamptz, value numeric)
language sql
stable
security definer
rows 2000
set search_path = ''
as $$
  -- A linha da Jornada manda no telefone: a pessoa esquecida e o número da loja estão sem ele lá.
  select o.id, case when s.id is null then public.phone_key(o.phone) when s.forgotten_at is null then s.phone_key end,
         o.created_at, o.value
    from public.orders o
    left join public.journey_sales s on s.order_id = o.id and s.tenant_id = p_tenant
   where o.tenant_id = p_tenant and o.created_at >= p_from and o.created_at < p_to
  union all
  select s.id, case when s.forgotten_at is null then s.phone_key end, s.sold_at, s.value
    from public.journey_sales s
   where s.tenant_id = p_tenant and s.sold_at >= p_from and s.sold_at < p_to
     and s.order_id is null and s.bling_order_id is null and s.yampi_order_id is not null and s.status = 'paga'
     and exists (select 1 from public.tenant_settings t where t.tenant_id = p_tenant and t.journey_enabled)
     and not exists (select 1 from public.bling_connections b where b.tenant_id = p_tenant and b.status = 'ativa');
$$;
comment on function public.sales_counted(uuid, timestamptz, timestamptz) is
  'As vendas da loja no período [p_from, p_to), com a chave do telefone. Só service_role.';
revoke all on function public.sales_counted(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.sales_counted(uuid, timestamptz, timestamptz) to service_role;

-- 2) A regra. Uma linha por venda que tem grupo; as três listas andam juntas (venda, chave do telefone, hora da compra).
create or replace function public.sales_first_group(p_tenant uuid, p_sales uuid[], p_keys text[], p_at timestamptz[])
returns table (sale_id uuid, whatsapp_group_id text)
language plpgsql
stable
security definer
rows 1000
set search_path = ''
set jit = off
set plan_cache_mode = force_custom_plan
as $$
begin
  return query
  with vendas as materialized (
    select v.id, v.chave, v.em
      from unnest(p_sales, p_keys, p_at) as v(id, chave, em)
     where v.chave is not null
       and not exists (select 1 from public.journey_sites t where t.tenant_id = p_tenant and v.chave = any (t.own_keys))
       and not exists (select 1 from public.instances i where i.tenant_id = p_tenant and public.phone_key(i.phone) = v.chave)
       and not exists (select 1 from public.journey_keys k
                        where k.tenant_id = p_tenant and k.kind = 'telefone' and k.value = v.chave and k.shared)
  ), leituras as materialized (
    select min(g.last_seen_at) as em
      from public.group_participants g
     where g.tenant_id = p_tenant
     group by date_trunc('hour', g.last_seen_at)
  ), grupos as materialized (
    -- A última leitura de cada grupo. Loja com dois números lê os grupos em horas diferentes: a leitura do outro número
    -- não diz que alguém saiu deste. Sem os admins: às vezes o WhatsApp devolve o grupo só com o número da própria loja, e
    -- essa leitura não diz que as outras saíram. O grupo que já não está em `groups` conta: só entra na lista de membros
    -- grupo que a loja administrava na hora, e o mês fechado não pode mudar porque ela saiu dele depois.
    select g.whatsapp_group_id as gid, max(g.last_seen_at) filter (where not g.is_admin) as ultima
      from public.group_participants g
      left join public.groups r on r.tenant_id = p_tenant and r.whatsapp_group_id = g.whatsapp_group_id
     where g.tenant_id = p_tenant and r.is_admin is not false
     group by g.whatsapp_group_id
  ), lista as materialized (
    -- O mesmo de phone_key, só para número do Brasil (55, DDD e 8 ou 9 dígitos). Sem expressão regular, e com a conferência
    -- num case em vez do where: são dezenas de milhares de linhas, e no where o planejador esperava uma só (17 s).
    select case when length(l.d) in (12, 13) and left(l.d, 2) = '55' and substr(l.d, 3, 1) <> '0'
                                and translate(l.d, '0123456789', '') = '' then substr(l.d, 3, 2) || right(l.d, 8) end as chave,
           l.gid, l.is_admin, l.first_seen_at, l.last_seen_at, l.na_ultima
      from (select split_part(ltrim(g.phone, '+'), '@', 1) as d, u.gid, g.is_admin, g.first_seen_at, g.last_seen_at,
                   g.last_seen_at >= u.ultima - interval '1 hour' as na_ultima
              from public.group_participants g
              join grupos u on u.gid = g.whatsapp_group_id
             where g.tenant_id = p_tenant and g.phone is not null offset 0) l
  ), membros as materialized (
    select l.* from lista l where l.chave in (select v.chave from vendas v)
  ), entradas as materialized (
    select case when length(l.d) in (12, 13) and left(l.d, 2) = '55' and substr(l.d, 3, 1) <> '0'
                                and translate(l.d, '0123456789', '') = '' then substr(l.d, 3, 2) || right(l.d, 8) end as chave,
           l.gid, l.entered_at
      from (select split_part(ltrim(e.phone, '+'), '@', 1) as d, e.source_group_id as gid, e.entered_at
              from public.leads e
             where e.tenant_id = p_tenant and e.source_group_id is not null and e.phone is not null offset 0) l
  ), candidatos as (
    select v.id, e.gid, e.entered_at as desde
      from vendas v
      join entradas e on e.chave = v.chave
     where e.entered_at <= v.em
       -- O grupo que saiu da lista da loja continua valendo: ela entrou por ele quando era da loja.
       and not exists (select 1 from public.groups r
                        where r.tenant_id = p_tenant and r.whatsapp_group_id = e.gid and not r.is_admin)
    union all
    select v.id, m.gid, m.first_seen_at
      from vendas v
      join membros m on m.chave = v.chave
     where m.first_seen_at <= v.em
       and (m.na_ultima or m.last_seen_at >= v.em
            or not exists (select 1 from leituras l where l.em > m.last_seen_at + interval '1 hour' and l.em <= v.em))
  )
  select distinct on (c.id) c.id, c.gid
    from candidatos c
    join vendas v on v.id = c.id
   where not exists (select 1 from membros m where m.chave = v.chave and m.is_admin)
   order by c.id, c.desde, c.gid;
end;
$$;
comment on function public.sales_first_group(uuid, uuid[], text[], timestamptz[]) is
  'O grupo de cada venda: o primeiro em que a Girumo viu a compradora, entre os que ela estava quando comprou. Só service_role.';
revoke all on function public.sales_first_group(uuid, uuid[], text[], timestamptz[]) from public, anon, authenticated;
grant execute on function public.sales_first_group(uuid, uuid[], text[], timestamptz[]) to service_role;

-- 3) A conta da tela. A linha de grupo nulo é "fora dos grupos": a soma das linhas é o total do período.
create or replace function public.sales_by_group(p_tenant uuid, p_from timestamptz, p_to timestamptz)
returns table (whatsapp_group_id text, group_name text, total numeric, sales int, buyers int)
language sql
stable
security definer
set search_path = ''
as $$
  with v as materialized (
    select * from public.sales_counted(p_tenant, p_from, p_to)
  ), dono as materialized (
    select f.sale_id, f.whatsapp_group_id as gid
      from (select array_agg(v.id) as ids, array_agg(v.phone_key) as chaves, array_agg(v.sold_at) as horas
              from v where v.phone_key is not null) a
      cross join lateral public.sales_first_group(p_tenant, a.ids, a.chaves, a.horas) f
  ), soma as (
    select d.gid, sum(v.value) as total, count(*)::int as sales, count(distinct v.phone_key)::int as buyers
      from v left join dono d on d.sale_id = v.id
     group by d.gid
  )
  select s.gid,
         -- O nome de agora. O grupo que saiu da lista da loja fica com o último que os contatos dele guardaram.
         case when s.gid is not null then coalesce(
           (select nullif(btrim(g.name), '') from public.groups g where g.tenant_id = p_tenant and g.whatsapp_group_id = s.gid),
           (select l.source_group_name from public.leads l
             where l.tenant_id = p_tenant and l.source_group_id = s.gid and nullif(btrim(l.source_group_name), '') is not null
             order by l.entered_at desc, l.id limit 1)) end,
         s.total, s.sales, s.buyers
    from soma s
   order by s.gid is null, s.total desc, s.gid;
$$;
comment on function public.sales_by_group(uuid, timestamptz, timestamptz) is
  'Quanto cada grupo vendeu em [p_from, p_to). Grupo nulo = fora dos grupos; a soma das linhas é o total. Só service_role.';
revoke all on function public.sales_by_group(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.sales_by_group(uuid, timestamptz, timestamptz) to service_role;

-- 4) Os meses de Brasília que têm venda, do mais novo para o mais antigo: a escolha do mês da tela.
create or replace function public.sales_months(p_tenant uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(m.mes order by m.mes desc), '{}')
    from (select distinct to_char(v.sold_at at time zone 'America/Sao_Paulo', 'YYYY-MM') as mes
            from public.sales_counted(p_tenant, '-infinity', 'infinity') v) m;
$$;
comment on function public.sales_months(uuid) is
  'Os meses (YYYY-MM, Brasília) em que a loja tem venda, do mais novo para o mais antigo. Só service_role.';
revoke all on function public.sales_months(uuid) from public, anon, authenticated;
grant execute on function public.sales_months(uuid) to service_role;

-- 5) "Vendas desde o início" e "R$ por campanha": a tela somava no navegador as linhas de /api/orders, que para em 1.000.
create or replace function public.sales_by_campaign(p_tenant uuid)
returns table (campaign_id uuid, total numeric, sales int)
language sql
stable
security definer
set search_path = ''
as $$
  select o.campaign_id, sum(o.value), count(*)::int
    from public.orders o
   where o.tenant_id = p_tenant
   group by o.campaign_id;
$$;
comment on function public.sales_by_campaign(uuid) is
  'Tudo o que está em orders, somado por campanha (nula = sem campanha). Só service_role.';
revoke all on function public.sales_by_campaign(uuid) from public, anon, authenticated;
grant execute on function public.sales_by_campaign(uuid) to service_role;

-- 6) O crédito da Jornada usa a mesma regra (20261225290000 tinha uma folga fixa de dois dias).
create or replace function public.journey_sales_in_group(p_tenant uuid, p_vendas uuid[])
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(f.sale_id), '{}')
    from (select array_agg(s.id) as ids, array_agg(s.phone_key) as chaves, array_agg(s.sold_at) as horas
            from public.journey_sales s
           where s.tenant_id = p_tenant and s.id = any (p_vendas) and s.phone_key is not null and s.forgotten_at is null) a
    cross join lateral public.sales_first_group(p_tenant, a.ids, a.chaves, a.horas) f;
$$;
comment on function public.journey_sales_in_group(uuid, uuid[]) is
  'Jornada: das vendas pedidas, as de quem estava num grupo da loja quando comprou (sales_first_group). Só service_role.';
revoke all on function public.journey_sales_in_group(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.journey_sales_in_group(uuid, uuid[]) to service_role;
