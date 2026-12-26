-- 2026-12-26 — Planos P, M e G: o que o plano deu à loja. Contrato 3 de docs/superpowers/specs/2026-12-26-planos-p-m-g-design.md.
--
-- Nenhuma loja que já existe muda: a coluna nasce nula, e nula quer dizer "de antes", que nada liga nem trava.
-- Idempotente. O gate de drift não vê ACL nem gatilho: conferir com infra/tests/plan-features-check.sql.

alter table public.tenant_settings
  add column if not exists plan_features text[];
comment on column public.tenant_settings.plan_features is
  'O que o plano da loja deu (PlanFeature em lib/billing/plan-catalog.ts). Nula = loja de antes, sem trava; {} = plano sem extras. O que o admin ligou à mão fica fora. Só o servidor muda (tenant_settings_guard_plan_features).';

create or replace function public.tenant_settings_guard_plan_features()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.plan_features is not null then
        raise exception 'plan_features so pode ser alterado pelo servidor' using errcode = '42501';
      end if;
    elsif new.plan_features is distinct from old.plan_features then
      raise exception 'plan_features so pode ser alterado pelo servidor' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.tenant_settings_guard_plan_features() from public, anon, authenticated;
grant execute on function public.tenant_settings_guard_plan_features() to service_role;

drop trigger if exists tenant_settings_guard_plan_features on public.tenant_settings;
create trigger tenant_settings_guard_plan_features
  before insert or update on public.tenant_settings
  for each row execute function public.tenant_settings_guard_plan_features();
