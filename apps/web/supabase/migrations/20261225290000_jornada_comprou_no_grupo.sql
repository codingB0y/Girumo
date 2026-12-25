-- 2026-12-25: Jornada V5: das vendas pedidas, as de quem estava num grupo da loja quando comprou. Contrato em
-- apps/web/system/jornada/V5-comprou-no-grupo.md.
--
-- `leads` só tem quem entrou depois que a Girumo passou a olhar o grupo: na primeira leitura, quem já era membro não vira
-- lead (lib/groups/leads-do-sync.ts). Sem isto, a compra dessa gente saía "sem origem".
--
-- A lista de membros é relida uma vez por dia e nunca apaga quem saiu: quem saiu fica com `last_seen_at` parado. Por isso a
-- folga de dois dias, e a de uma hora de lib/groups/participantes-de-hoje.ts para "está na última leitura do grupo".
--
-- Os mesmos cortes de audience_people (base no_grupo): só grupo que a loja administra, só número do Brasil, e nunca a equipe
-- (admin de grupo), o número da própria loja nem telefone de mais de uma pessoa.
--
-- Só a função, idempotente. ACL e regra: infra/tests/jornada-comprou-no-grupo-check.sql.

create or replace function public.journey_sales_in_group(p_tenant uuid, p_vendas uuid[])
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  with vendas as materialized (
    select s.id, s.phone_key, s.sold_at
      from public.journey_sales s
     where s.tenant_id = p_tenant and s.id = any (p_vendas) and s.phone_key is not null and s.forgotten_at is null
       and not exists (select 1 from public.journey_sites t where t.tenant_id = p_tenant and s.phone_key = any (t.own_keys))
       and not exists (select 1 from public.instances i where i.tenant_id = p_tenant and public.phone_key(i.phone) = s.phone_key)
       and not exists (select 1 from public.journey_keys k
                        where k.tenant_id = p_tenant and k.kind = 'telefone' and k.value = s.phone_key and k.shared)
  ), leituras as materialized (
    select g.whatsapp_group_id, max(g.last_seen_at) as em
      from public.group_participants g
      join public.groups r on r.tenant_id = p_tenant and r.whatsapp_group_id = g.whatsapp_group_id and r.is_admin
     where g.tenant_id = p_tenant
     group by g.whatsapp_group_id
  ), membros as materialized (
    -- O mesmo de phone_key, sem as três trocas de texto por linha: são dezenas de milhares.
    select left(l.numero, 2) || right(l.numero, 8) as chave, l.is_admin, l.first_seen_at, l.last_seen_at, l.em
      from (select substring(g.phone from '^\+?55([1-9][0-9]{9,10})(?:@|$)') as numero, g.is_admin, g.first_seen_at,
                   g.last_seen_at, u.em
              from public.group_participants g
              join leituras u on u.whatsapp_group_id = g.whatsapp_group_id
             where g.tenant_id = p_tenant) l
     where l.numero is not null
  )
  select coalesce(array_agg(v.id), '{}')
    from vendas v
   where exists (select 1 from membros m
                  where m.chave = v.phone_key and m.first_seen_at <= v.sold_at
                    and (m.last_seen_at >= v.sold_at - interval '2 days' or m.last_seen_at >= m.em - interval '1 hour'))
     and not exists (select 1 from membros m where m.chave = v.phone_key and m.is_admin);
$$;
comment on function public.journey_sales_in_group(uuid, uuid[]) is
  'Jornada: das vendas pedidas, as de quem estava num grupo da loja quando comprou (lista de membros). Só service_role.';

revoke all on function public.journey_sales_in_group(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.journey_sales_in_group(uuid, uuid[]) to service_role;
