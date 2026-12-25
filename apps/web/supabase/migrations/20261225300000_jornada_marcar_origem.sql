-- Marcar de onde veio a venda sem origem (system/jornada/V6-marcar-a-origem.md).
-- 1) "Como conheceu a loja?" ganha "Já era cliente". 2) A lista "Sem origem" vem do maior valor para o menor.
-- Não apaga nem reescreve linha: a conferência é trocada por uma mais larga e a função mantém contrato e privilégio.

alter table public.journey_sales drop constraint if exists journey_sales_declarada_valida;
alter table public.journey_sales add constraint journey_sales_declarada_valida check (declared in
  ('instagram', 'google', 'grupo', 'indicacao', 'loja_fisica', 'ja_era_cliente', 'outro'));

-- Corpo da W2 (20261225200000), com a ordem por valor em 'sem_origem'. O cursor continua sendo número e id.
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
  v_ordem     bigint;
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
    v_ordem := split_part(p_depois, '_', 1)::bigint;
    v_id := split_part(p_depois, '_', 2)::uuid;
  end if;
  select * into a from public.journey_rel_open(p_tenant, p_de, p_ate, p_funil, p_faixas, 'ultimo', 'todas');
  -- "Chamaram no WhatsApp" é a do funil WhatsApp 1 a 1; no Catálogo a faixa é mesmo o toque.
  if p_funil = 'x1' then p_faixas := array_replace(p_faixas, 'whatsapp', 'chamou'); end if;

  if v_busca is not null then
    -- O código como codigo.ts lê: O vale 0, I e L valem 1.
    v_codigo := translate(upper(regexp_replace(v_busca, '[\s()·]', '', 'g')), 'OIL', '011');
    if v_codigo !~ '^[0-9A-HJKMNP-TV-Z]{5}$' then v_codigo := null; end if;
    if v_busca !~ '[[:alpha:]]' then v_telefone := public.phone_key(v_busca); end if;
    v_achadas := array(
      select coalesce(g.person_id, g.id) from public.journey_visitors g where g.tenant_id = p_tenant and g.code = v_codigo and g.code <> 'ZZZZZ'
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
    -- A mais nova primeiro. Em "Sem origem", o maior valor: é por onde vale começar a marcar.
    select t.*, case when p_filtro = 'sem_origem' then round(t.vendido * 100)::bigint
                     else (extract(epoch from t.ultima) * 1000000)::bigint end as ordem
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
    select e.*, row_number() over (order by e.ordem desc, e.quem desc) as n
      from escolhidas e where v_ordem is null or (e.ordem, e.quem) < (v_ordem, v_id)
     order by e.ordem desc, e.quem desc limit v_limite + 1
  )
  select jsonb_build_object(
    'pessoas', coalesce(jsonb_agg(jsonb_build_object(
        'id', p.quem, 'anonima', not p.conhecida, 'nome', c.nome, 'telefone', c.telefone, 'codigo', g.code,
        'tipo', o.kind, 'canal', o.channel, 'campanha', o.campaign, 'via', o.person_via, 'faixa', p.faixa, 'visitas', p.visitas,
        'primeira', p.primeira, 'ultima', p.ultima, 'pedidos', p.pedidos, 'vendido', p.vendido) order by p.n)
      filter (where p.n <= v_limite), '[]'::jsonb),
    'proxima', max(p.ordem || '_' || p.quem) filter (where p.n = v_limite and exists (select 1 from pagina q where q.n > v_limite)))
    into v_resultado
    from pagina p
    left join lateral public.journey_rel_contact(p_tenant, p.quem) c on p.conhecida
    left join lateral (
      select h.code from public.journey_visitors h
       where h.tenant_id = p_tenant and (h.person_id = p.quem or h.id = p.quem) and h.code <> 'ZZZZZ' order by h.last_seen_at desc, h.id desc limit 1) g on true
    left join lateral (
      select w.kind, w.channel, w.campaign, w.person_via from public.journey_visits w
       where w.tenant_id = p_tenant and w.origin <> 'retroativo' and w.started_at < a.fim
         and (w.person_id = p.quem or (w.visitor_id = p.quem and w.person_id is null))
       order by (w.kind is not distinct from 'direto'), w.started_at desc, w.id limit 1) o on true;
  return v_resultado;
end;
$$;
revoke all on function public.journey_people_page(uuid, date, date, text, text[], text, text, text, int) from public, anon, authenticated;
grant execute on function public.journey_people_page(uuid, date, date, text, text[], text, text, text, int) to service_role;
