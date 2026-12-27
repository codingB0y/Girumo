-- 2026-12-27 — Jornada, F16: o endereço antigo que continua abrindo.
--
-- keep = false (o de sempre): from_path leva (301) a to_path. keep = true: from_path abre no lugar, com 200, o filho que
-- mora em to_path (/produto/<slug>), e to_path é que leva (301) a from_path. Quem decide é o app
-- (lib/modelos/endereco-mantido.ts); aqui fica só o que uma linha mantida pode ser.
--
-- Só acrescenta, e é idempotente. O gatilho site_redirects_guard (teto de 500 e círculo) não muda: vale para as duas. O gate
-- de drift só vê a coluna: CHECK e índice se conferem com infra/tests/jornada-modelos-check.sql.

alter table public.site_redirects
  add column if not exists keep boolean not null default false;
comment on column public.site_redirects.keep is
  'true = endereço mantido: from_path abre (200) o que mora em to_path, e to_path leva (301) a from_path. false = redirecionamento comum.';
comment on table public.site_redirects is
  'Site da loja: endereço antigo → página de agora (301) ou, com keep, endereço antigo que continua abrindo. Até 500 por loja, sem círculo (public.site_redirects_guard).';

-- Mantido é endereço de página: o formato e o tamanho do CHECK de site_pages.path, sem a página inicial, e fora dos
-- reservados de site_redirects_to_reservado.
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.site_redirects'::regclass and conname = 'site_redirects_keep_formato') then
    alter table public.site_redirects add constraint site_redirects_keep_formato check (
      not keep
      or (from_path ~ '^/[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$'
          and char_length(from_path) <= 120
          and from_path !~ '^/(api|s|r|c|p|j|bio|chat|rastreio|painel|login|fonts)(/|$)'));
  end if;
end
$$;

-- Um destino tem um endereço mantido só.
create unique index if not exists site_redirects_keep_to_key
  on public.site_redirects (tenant_id, to_path) where keep;
