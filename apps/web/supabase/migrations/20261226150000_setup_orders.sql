-- 2026-12-26 — Montagem do G: a loja recebe o G montado e só paga depois do ok dela. Passou do prazo sem ok, acaba sem cobrança.
--
-- A linha guarda como a loja estava quando a montagem abriu, para encerrar devolver tudo. Nada aqui fala com o Stripe.
-- Idempotente. O gate de drift não vê ACL: conferir com infra/tests/setup-orders-check.sql.

create table if not exists public.setup_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.organizations(id) on delete cascade,
  opened_by uuid not null,
  opened_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  -- Como estava antes. Nula = a loja não tinha linha em subscriptions.
  previous_subscription jsonb,
  previous_instagram_by_hand boolean not null default false,
  -- Nula é valor de verdade: loja de antes dos planos P, M e G, sem trava.
  previous_plan_features text[],
  warned_at timestamptz,
  ok_by uuid,
  ok_at timestamptz,
  closed_at timestamptz,
  closed_reason text,
  settled_at timestamptz,
  ended_notified_at timestamptz,
  constraint setup_orders_reason_check check (closed_reason in ('paga', 'sem_ok', 'cancelada')),
  constraint setup_orders_closed_check check ((closed_at is null) = (closed_reason is null)),
  constraint setup_orders_settled_check check (settled_at is null or closed_at is not null),
  constraint setup_orders_ok_check check ((ok_at is null) = (ok_by is null))
);

comment on table public.setup_orders is
  'Montagem do G: aberta pelo admin, 30 dias para a dona dar o ok. Fecha como paga, sem_ok ou cancelada. Só o servidor lê e escreve.';
comment on column public.setup_orders.settled_at is
  'Quando a loja voltou a ser o que era (ou, na paga, quando fechou). Fechada sem isto: o cron termina de desfazer.';

create unique index if not exists setup_orders_one_open_per_store
  on public.setup_orders (tenant_id) where closed_at is null;
create index if not exists setup_orders_tenant_idx on public.setup_orders (tenant_id, opened_at desc);

-- RLS ligado SEM policy = deny-all de propósito: a tela lê pela API, que mostra só o que a dona precisa.
alter table public.setup_orders enable row level security;
revoke all on public.setup_orders from public, anon, authenticated;
grant select, insert, update, delete on public.setup_orders to service_role;
