-- 2026-12-15 — Fluxos do Instagram: lembrete de quem não respondeu à pergunta.
-- Só acrescenta duas colunas e um índice parcial (idempotente). Sem dado, função ou policy.
alter table public.ig_runs add column if not exists remind_at timestamptz;
alter table public.ig_runs add column if not exists reminded_at timestamptz;

comment on column public.ig_runs.remind_at is
  'Quando o lembrete da pergunta em espera vence. Null = sem lembrete pendente.';
comment on column public.ig_runs.reminded_at is
  'Quando o lembrete saiu. Um por atendimento.';

-- O cron de 5 min só olha quem ainda espera e não foi lembrado.
create index if not exists ig_runs_remind_idx on public.ig_runs (remind_at)
  where status = 'active' and waiting = 'reply' and reminded_at is null and remind_at is not null;
