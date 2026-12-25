-- 2026-12-25: a loja encerrada tem data, e o banco sabe dizer o que ela ainda guarda.
-- Spec: docs/superpowers/specs/2026-12-25-exclusao-de-loja-encerrada-design.md (a promessa dos 90 dias da política).
--
-- Só cria: nada é apagado aqui, nem por função nenhuma deste arquivo. Quem apaga é o servidor, loja por loja
-- (src/lib/encerramento). Idempotente: o job pode morrer entre aplicar e registrar, e o arquivo roda de novo.
-- ACL e regra, que o gate de drift não vê: infra/tests/loja-encerrada-check.sql.

-- A coluna pega lock em organizations. Sem ele em 5 s, aborta em vez de segurar o cadastro de loja: é só rodar de novo.
set lock_timeout = '5s';

-- 1) A data do encerramento ---------------------------------------------------------------------------------------

alter table public.organizations add column if not exists closed_at timestamptz;
comment on column public.organizations.closed_at is
  'Quando a loja deixou de ser active. Quem grava e limpa é o trigger organizations_closed_at; daqui contam os 90 dias da política.';

-- Um trigger, e não cada rota: vale para a conta apagada, a suspensão do admin (uma ou várias), o que vier e o SQL à mão.
-- De suspended para canceled a data não anda: conta desde a primeira.
create or replace function public.organizations_closed_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.closed_at := case
    when new.status = 'active' then null
    else coalesce(new.closed_at, now())
  end;
  return new;
end;
$$;
comment on function public.organizations_closed_at() is
  'Trigger de organizations: loja fora de active tem closed_at; de volta a active, não tem.';

create or replace trigger organizations_closed_at
  before insert or update of status, closed_at on public.organizations
  for each row execute function public.organizations_closed_at();

-- As que já estavam encerradas: a da suspensão ou, sem ela, a última mudança na loja, que é o mais perto que o banco tem.
update public.organizations
   set closed_at = coalesce(suspended_at, updated_at)
 where status <> 'active' and closed_at is null;

-- 2) O que fica depois da loja ------------------------------------------------------------------------------------
-- Sem FK para organizations nem para auth.users de propósito: existem para depois que os dois se foram.

create table if not exists public.access_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  auth_user_id uuid not null,
  ip inet not null,
  accessed_at timestamptz not null,
  source text not null,                           -- sessao, aceite ou exclusao: quem escreve é só keep_access_records
  created_at timestamptz not null default now(),
  unique (auth_user_id, accessed_at, ip, source)
);
comment on table public.access_records is
  'Registro de acesso (IP, data e hora) de quem teve o login apagado: 6 meses de cada acesso, Marco Civil art. 15. Sem nome nem e-mail. RLS ligado SEM policy de propósito: só o servidor.';

create table if not exists public.store_deletions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  closed_at timestamptz,
  automatic boolean not null default false,      -- true: a rotina, com a chave ligada
  requested_by uuid,                              -- o admin da plataforma que tocou no botão
  started_at timestamptz not null default now(),
  finished_at timestamptz,                        -- null: parou no meio
  row_counts jsonb not null default '{}'::jsonb,  -- {"tabela": linhas}
  file_count integer not null default 0,
  file_bytes bigint not null default 0,
  login_count integer not null default 0,
  access_record_count integer not null default 0
);
-- Uma exclusão aberta por loja: tentar de novo continua a mesma linha.
create unique index if not exists store_deletions_open_key on public.store_deletions (tenant_id) where finished_at is null;
comment on table public.store_deletions is
  'Prova da exclusão de cada loja: código, datas e quantidades, sem dado pessoal. RLS ligado SEM policy de propósito: só o servidor, que não apaga linha daqui.';

create table if not exists public.store_deletion_settings (
  only_row boolean primary key default true check (only_row),
  automatic boolean not null default false,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
comment on table public.store_deletion_settings is
  'A chave "apagar sem o toque" do admin. Sem linha vale desligada. RLS ligado SEM policy de propósito: só o servidor.';

alter table public.access_records enable row level security;
alter table public.store_deletions enable row level security;
alter table public.store_deletion_settings enable row level security;

revoke all on public.access_records, public.store_deletions, public.store_deletion_settings from anon, authenticated, service_role;
grant all on public.access_records to service_role;
grant select, insert, update on public.store_deletions, public.store_deletion_settings to service_role;

-- 3) O que a loja ainda guarda ------------------------------------------------------------------------------------

-- Do catálogo, e não de uma lista: tabela nova com tenant_id aparece aqui sozinha.
-- O limite próprio vale porque o PostgREST lê o da função: são 130 tabelas, e a primeira leitura do dia, com o disco frio,
-- levou 5 s em produção (25/12/2026), perto do corte de 8 s das outras chamadas.
create or replace function public.store_contents(p_tenants uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '60s'
as $$
declare
  v_tabelas text[];
  v_consulta text;
  v_linhas jsonb;
begin
  select array_agg(t.nome order by t.nome),
         string_agg(format('select %L::text as tabela, x.tenant_id as loja, count(*) as n from %I.%I x where x.tenant_id = any ($1) group by 2',
                           t.nome, t.esquema, t.tabela), ' union all ')
    into v_tabelas, v_consulta
    from (
      select n.nspname as esquema, c.relname as tabela,
             case n.nspname when 'public' then c.relname::text else n.nspname || '.' || c.relname end as nome
        from pg_catalog.pg_class c
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id'
       where n.nspname in ('public', 'app') and c.relkind in ('r', 'p') and not c.relispartition
    ) t;

  execute 'select jsonb_object_agg(l.loja, l.tabelas)
             from (select u.loja, jsonb_object_agg(u.tabela, u.n) as tabelas from (' || v_consulta || ') u group by 1) l'
     into v_linhas using p_tenants;

  return jsonb_build_object(
    'tables', to_jsonb(v_tabelas),
    'stores', (
      select coalesce(jsonb_object_agg(p.id, jsonb_build_object(
               'rows', coalesce(v_linhas -> p.id::text, '{}'::jsonb),
               'files', coalesce(f.arquivos, 0),
               'bytes', coalesce(f.bytes, 0),
               'logins', cardinality(public.store_only_logins(p.id)))), '{}'::jsonb)
        from (select distinct unnest(p_tenants) as id) p
        left join (
          select split_part(o.name, '/', 1)::uuid as loja, count(*) as arquivos, sum((o.metadata ->> 'size')::bigint) as bytes
            from storage.objects o
           where case when pg_input_is_valid(split_part(o.name, '/', 1), 'uuid') then split_part(o.name, '/', 1)::uuid = any (p_tenants) end
           group by 1
        ) f on f.loja = p.id
    )
  );
end;
$$;
comment on function public.store_contents(uuid[]) is
  'O que cada loja ainda guarda: linhas por tabela com tenant_id (do catálogo), arquivos e logins só dela. Só leitura, só service_role.';

-- O código da loja compara como uuid, igual à policy de uploads: ela aceita maiúsculas e sem hífen de quem chama o Storage à mão.
create or replace function public.store_file_paths(p_tenant uuid)
returns table (bucket_id text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bucket_id, o.name
    from storage.objects o
   where case when pg_input_is_valid(split_part(o.name, '/', 1), 'uuid') then split_part(o.name, '/', 1)::uuid = p_tenant end
   order by 1, 2
   limit 1000;
$$;
comment on function public.store_file_paths(uuid) is
  'Até 1000 arquivos da loja, em qualquer bucket: o caminho sempre começa pelo código dela. Só leitura, só service_role.';

-- Os logins que saem com a loja. Fica quem participa de outra (o convite não aceito só tem o e-mail), quem criou outra e quem
-- administra a plataforma.
create or replace function public.store_only_logins(p_tenant uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(u.id order by u.id), '{}')
    from auth.users u
   where u.id in (select m.user_id from public.memberships m where m.tenant_id = p_tenant
                   union select p.auth_user_id from public.users p where p.tenant_id = p_tenant
                   union select o.created_by from public.organizations o where o.id = p_tenant)
     and not exists (select 1 from public.memberships m where m.user_id = u.id and m.tenant_id <> p_tenant)
     and not exists (select 1 from public.memberships m
                      where m.user_id is null and m.tenant_id <> p_tenant and lower(m.invited_email) = lower(u.email))
     and not exists (select 1 from public.users p where p.auth_user_id = u.id and p.tenant_id <> p_tenant)
     and not exists (select 1 from public.organizations o where o.created_by = u.id and o.id <> p_tenant)
     and not exists (select 1 from public.platform_admins a where a.auth_user_id = u.id);
$$;
comment on function public.store_only_logins(uuid) is
  'Logins que só servem a esta loja e saem com ela. Só leitura, só service_role.';

-- 4) Os registros de acesso ---------------------------------------------------------------------------------------

-- A sessão guarda um IP só, o da última renovação: a hora que vale com ele é a dela, e a do login quando nunca renovou.
-- O login por senha passa pelo nosso servidor: até a primeira renovação, a sessão tem o IP dele e o navegador `node`. Não é
-- acesso de ninguém e fica de fora. `p_ip` é o de quem está pedindo a exclusão agora: o último acesso, sempre com o IP certo.
create or replace function public.keep_access_records(p_tenant uuid, p_users uuid[], p_ip text default null)
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with guardados as (
    insert into public.access_records (tenant_id, auth_user_id, ip, accessed_at, source)
    select p_tenant, a.login, a.ip::inet, a.em, a.fonte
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
    on conflict do nothing
    returning 1
  )
  select count(*)::integer from guardados;
$$;
comment on function public.keep_access_records(uuid, uuid[], text) is
  'Copia IP, data e hora dos acessos dos últimos 6 meses, antes de o login sair e levar as sessões. Repetir não duplica. Só service_role.';

revoke all on function public.organizations_closed_at() from public, anon, authenticated;
revoke all on function public.store_contents(uuid[]) from public, anon, authenticated;
revoke all on function public.store_file_paths(uuid) from public, anon, authenticated;
revoke all on function public.store_only_logins(uuid) from public, anon, authenticated;
revoke all on function public.keep_access_records(uuid, uuid[], text) from public, anon, authenticated;
grant execute on function public.store_contents(uuid[]) to service_role;
grant execute on function public.store_file_paths(uuid) to service_role;
grant execute on function public.store_only_logins(uuid) to service_role;
grant execute on function public.keep_access_records(uuid, uuid[], text) to service_role;
