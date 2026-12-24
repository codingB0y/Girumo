-- 2026-12-25 — Jornada, G2: gasto da Meta pela Zernio. O gasto vai para as tabelas do G1a; aqui só a liberação por
-- loja (cada conexão custa para a Girumo) e a conexão da loja. Depende de 20261225030000_jornada_gasto.sql.
--
-- Idempotente. O gate de drift não vê RLS, ACL, CHECK nem gatilho: conferir com infra/tests/jornada-gasto-meta-check.sql.

-- 1) Liberação por loja, no molde de journey_enabled. Quem liga é o admin.
alter table public.tenant_settings
  add column if not exists meta_ads_enabled boolean not null default false;
comment on column public.tenant_settings.meta_ads_enabled is
  'Conexão de anúncios da Meta liberada para a loja (admin). Só o servidor muda (tenant_settings_guard_meta_ads_flag).';

create or replace function public.tenant_settings_guard_meta_ads_flag()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.meta_ads_enabled is true then
        raise exception 'meta_ads_enabled so pode ser alterado pelo servidor' using errcode = '42501';
      end if;
    elsif new.meta_ads_enabled is distinct from old.meta_ads_enabled then
      raise exception 'meta_ads_enabled so pode ser alterado pelo servidor' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.tenant_settings_guard_meta_ads_flag() from public, anon, authenticated;
grant execute on function public.tenant_settings_guard_meta_ads_flag() to service_role;

drop trigger if exists tenant_settings_guard_meta_ads_flag on public.tenant_settings;
create trigger tenant_settings_guard_meta_ads_flag
  before insert or update on public.tenant_settings
  for each row execute function public.tenant_settings_guard_meta_ads_flag();

-- 2) A conexão da loja. profile_id é o perfil dela na Zernio; os ids das conexões são perguntados à Zernio a cada
--    leitura. Sem policy, como as tabelas do gasto: só o servidor.
create table if not exists public.meta_ads_connections (
  tenant_id    uuid primary key references public.organizations(id) on delete cascade,
  profile_id   text not null,
  status       text not null default 'ativa',
  connected_at timestamptz not null default now(),
  constraint meta_ads_connections_situacao_valida check (status in ('ativa', 'reautorizar', 'pendente')),
  constraint meta_ads_connections_perfil_tamanho check (char_length(profile_id) between 1 and 64)
);
comment on table public.meta_ads_connections is
  'Jornada: loja que conectou os anúncios da Meta (só leitura) pela Zernio. Só service_role.';
alter table public.meta_ads_connections enable row level security;
revoke all on table public.meta_ads_connections from public, anon, authenticated;
grant select, insert, update, delete on table public.meta_ads_connections to service_role;
