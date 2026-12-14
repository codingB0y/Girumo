-- 2026-12-14 — Cadastro do site guarda o site de onde a visita veio.
-- Só acrescenta uma coluna (idempotente). Sem índice, constraint nem função.
alter table public.site_captures add column if not exists referrer text;

comment on column public.site_captures.referrer is
  'document.referrer da primeira página da visita, só origin + pathname (sem query nem fragmento), até 1000 caracteres. Null = sem referrer.';
