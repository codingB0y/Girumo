-- 2026-12-27 — Jornada, F15: o site da loja na frente das páginas da Girumo.
--
-- front_paths = os endereços do domínio do site que o site da loja, que continua nele, busca na Girumo e entrega no lugar
-- dos dele. null = não há site na frente (o domínio aponta para a Girumo, o de sempre); {} = há, e ainda não busca nenhum.
-- Cada item é um endereço (/comprar), o que vem embaixo dele (/comprar/*) ou tudo (/*). Quem lê é o app
-- (lib/modelos/lista-da-frente.ts); aqui fica só o que um item pode ser.
--
-- Só acrescenta, e é idempotente. O gate de drift só vê a coluna: o CHECK se confere com infra/tests/jornada-dominio-check.sql.

begin;

-- A tabela é lida a cada clique em link de anúncio: se a trava não vier logo, a migração desiste em vez de segurar a fila.
set local lock_timeout = '5s';

alter table public.custom_domains
  add column if not exists front_paths text[];

do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.custom_domains'::regclass and conname = 'custom_domains_front_paths_check') then
    alter table public.custom_domains add constraint custom_domains_front_paths_check check (
      front_paths is null
      or (purpose = 'site'
          and cardinality(front_paths) <= 100
          and array_position(front_paths, null) is null
          -- O formato de site_pages.path, com /* no fim ou não. A barra em pé separa os itens, então não pode vir dentro de um.
          and array_to_string(front_paths, '') not like '%|%'
          and (cardinality(front_paths) = 0
               or array_to_string(front_paths, '|') ~
                  '^/(\*|[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*(/\*)?)?(\|/(\*|[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*(/\*)?)?)*$')));
  end if;
end $$;

comment on column public.custom_domains.front_paths is
  'Só no uso site: os endereços que o site da loja, na frente do domínio, busca na Girumo (/x, /x/* ou /*). null = não há site na frente.';

commit;
