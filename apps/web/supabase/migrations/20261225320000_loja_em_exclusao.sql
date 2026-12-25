-- 2026-12-25: loja reativada não é apagada, e loja que começou a ser apagada não é reativada.
-- Spec: docs/superpowers/specs/2026-12-25-exclusao-de-loja-encerrada-design.md.
--
-- Antes de tirar qualquer dado, o servidor conta, desliga a cobrança e solta os parceiros: leva de segundos a minutos. Uma
-- reativação nesse meio era aceita, e a loja sairia assim mesmo, sem volta. O servidor confere de novo, mas entre conferir e
-- começar sempre cabe um clique. Aqui não cabe: os dois lados pegam a linha da loja, e o segundo só anda quando o primeiro grava.
-- O mesmo vale para dois toques em apagar: o que chega depois de a loja sair não abre outro registro dela.
--
-- Só cria. Idempotente. ACL e regra, que o gate de drift não vê: infra/tests/loja-encerrada-check.sql.

set lock_timeout = '5s';

create or replace function public.store_deletions_guard_active()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  -- Trava a linha pelo código e só então olha o status. Com o status no where, valeria o de antes da mudança que está em curso.
  select o.status::text into v_status from public.organizations o where o.id = new.tenant_id for share;
  if not found or v_status = 'active' then
    raise exception 'loja ativa, ou que ja saiu: a exclusao nao comeca' using errcode = 'EN001';
  end if;
  return new;
end;
$$;
comment on function public.store_deletions_guard_active() is
  'Trigger de store_deletions: a exclusão não começa com a loja active, nem depois de ela sair. Quem foi reativada enquanto era desligada fica.';

create or replace trigger store_deletions_guard_active
  before insert on public.store_deletions
  for each row execute function public.store_deletions_guard_active();

create or replace function public.organizations_guard_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.store_deletions d where d.tenant_id = new.id and d.finished_at is null) then
    raise exception 'loja sendo apagada: nao volta a active' using errcode = 'EN002';
  end if;
  return new;
end;
$$;
comment on function public.organizations_guard_deletion() is
  'Trigger de organizations: com a exclusão aberta, a loja não volta a active. O que saiu não volta, e falta terminar.';

create or replace trigger organizations_guard_deletion
  before update of status on public.organizations
  for each row when (new.status = 'active' and old.status is distinct from 'active')
  execute function public.organizations_guard_deletion();

revoke all on function public.store_deletions_guard_active() from public, anon, authenticated;
revoke all on function public.organizations_guard_deletion() from public, anon, authenticated;
