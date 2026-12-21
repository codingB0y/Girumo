-- 2026-12-20 — Fluxos do Instagram: lembrete de quem recebeu o link do grupo e não clicou.
-- Só um índice parcial (idempotente). Sem dado, coluna, função ou policy.
comment on column public.ig_runs.remind_at is
  'Quando vence o lembrete: da pergunta em espera (active) ou do link do grupo não clicado (done). Null = sem lembrete pendente.';

-- O cron de 5 min também olha quem terminou no link do grupo, não clicou e não foi lembrado.
create index if not exists ig_runs_remind_click_idx on public.ig_runs (remind_at)
  where status = 'done' and clicked_at is null and reminded_at is null and remind_at is not null;
