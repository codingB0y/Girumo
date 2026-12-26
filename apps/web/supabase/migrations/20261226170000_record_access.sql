-- 2026-12-26: o registro de acesso é gravado na hora, e não só quando o login vai ser apagado.
-- Spec: docs/superpowers/specs/2026-12-26-registros-de-acesso-design.md (Marco Civil, art. 15: data, hora e IP, por 6 meses).
--
-- Só cria e copia: nada sai daqui. Quem apaga o que venceu é a rotina diária (src/app/api/cron/encerramentos/route.ts).
-- Idempotente: o job pode morrer entre aplicar e registrar, e o arquivo roda de novo.
-- ACL e regra, que o gate de drift não vê: infra/tests/registros-de-acesso-check.sql.

comment on table public.access_records is
  'Registro de acesso (IP, data e hora) de quem entra na Girumo: 6 meses de cada acesso, Marco Civil art. 15. Sem nome nem e-mail. RLS ligado SEM policy de propósito: só o servidor.';
comment on column public.access_records.tenant_id is
  'A loja em que a pessoa estava. Quem não tem loja, e quem está no admin, fica com a da plataforma (00000000-0000-0000-0000-000000000001).';
comment on column public.access_records.source is
  'entrada: senha, cadastro ou Google, sempre. uso: sessão já aberta, um por pessoa, IP e dia. sessao e aceite: copiados por keep_access_records. exclusao: quem pediu para apagar a conta.';

-- O painel abre com várias chamadas ao mesmo tempo, em mais de um servidor: quem segura o segundo registro do dia é este índice.
create unique index if not exists access_records_one_use_a_day
  on public.access_records (auth_user_id, ip, ((accessed_at at time zone 'America/Sao_Paulo')::date))
  where source = 'uso';

-- A entrada grava sempre. O uso só quando a pessoa ainda não tem registro daquele IP no dia, seja qual for a origem.
create or replace function public.record_access(p_user uuid, p_tenant uuid, p_ip inet, p_entry boolean)
returns void
language sql
volatile
security invoker
set search_path = ''
as $$
  insert into public.access_records (tenant_id, auth_user_id, ip, accessed_at, source)
  select coalesce(p_tenant, '00000000-0000-0000-0000-000000000001'), p_user, p_ip, now(), case when p_entry then 'entrada' else 'uso' end
   where p_entry or not exists (
     select 1
       from public.access_records r
      where r.auth_user_id = p_user and r.ip = p_ip
        and (r.accessed_at at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
   )
  on conflict do nothing;
$$;
comment on function public.record_access(uuid, uuid, inet, boolean) is
  'Grava agora um acesso desta pessoa: a entrada sempre, o uso com a sessão aberta uma vez por IP e dia de Brasília. Só service_role.';
revoke all on function public.record_access(uuid, uuid, inet, boolean) from public, anon, authenticated;
grant execute on function public.record_access(uuid, uuid, inet, boolean) to service_role;

-- A de 20261225310000_loja_encerrada.sql, com uma regra a mais: um registro por pessoa, IP e dia, contando os que já estavam
-- gravados. O pedido de exclusão entra sempre, e no lugar dos outros do mesmo dia.
create or replace function public.keep_access_records(p_tenant uuid, p_users uuid[], p_ip text default null)
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with guardados as (
    insert into public.access_records (tenant_id, auth_user_id, ip, accessed_at, source)
    select distinct on (a.login, a.ip, (a.em at time zone 'America/Sao_Paulo')::date)
           p_tenant, a.login, a.ip::inet, a.em, a.fonte
      from (
        select s.user_id as login, host(s.ip) as ip, coalesce(s.refreshed_at at time zone 'utc', s.created_at) as em, 'sessao' as fonte
          from auth.sessions s
         where s.user_id = any (p_users) and not (s.refreshed_at is null and s.user_agent is not distinct from 'node')
        union
        select l.auth_user_id, l.ip, l.accepted_at, 'aceite'
          from public.legal_acceptances l
         where l.auth_user_id = any (p_users)
        union
        select x.login, p_ip, now(), 'exclusao' from unnest(p_users) x(login)
      ) a
     where pg_input_is_valid(a.ip, 'inet') and a.em > now() - interval '6 months'
       and (a.fonte = 'exclusao' or not exists (
         select 1
           from public.access_records r
          where r.auth_user_id = a.login and host(r.ip) = a.ip
            and (r.accessed_at at time zone 'America/Sao_Paulo')::date = (a.em at time zone 'America/Sao_Paulo')::date
       ))
     order by a.login, a.ip, (a.em at time zone 'America/Sao_Paulo')::date, a.fonte = 'exclusao' desc, a.em desc
    on conflict do nothing
    returning 1
  )
  select count(*)::integer from guardados;
$$;
revoke all on function public.keep_access_records(uuid, uuid[], text) from public, anon, authenticated;
grant execute on function public.keep_access_records(uuid, uuid[], text) to service_role;

-- O último acesso de cada sessão aberta e os aceites de antes somem do Auth no próximo "Sair". Copia uma vez, agora.
do $$
begin
  perform public.keep_access_records(p.loja, array_agg(p.id))
     from (
       select u.id, coalesce(
                (select m.tenant_id from public.memberships m
                  where m.user_id = u.id and m.accepted_at is not null order by m.created_at limit 1),
                '00000000-0000-0000-0000-000000000001') as loja
         from auth.users u
     ) p
    group by p.loja;
end $$;
