-- 2026-12-25 — Jornada, M7: produtos da Yampi (contrato em "Banco" de
-- docs/superpowers/plans/2026-12-23-jornada-entrega-2-modelos.md).
--
-- store_products é a cópia do catálogo, uma linha por SKU. Guarda o custo: por isso não tem policy nenhuma e só o
-- servidor (service_role) lê. A loja escreve só showcase; preço, promoção, estoque, fotos e link de compra vêm da Yampi.
-- store_product_sync é o estado da atualização de cada loja: trava, cursor das páginas, cursor dos avisos de pedido e o
-- resultado da última rodada (lidos, pulados, nomes de campo em formato inesperado — nunca valor).
--
-- Só acrescenta. Idempotente. O gate de drift não vê RLS, ACL, CHECK nem índice: infra/tests/jornada-produtos-check.sql.

create table if not exists public.store_products (
  tenant_id      uuid not null references public.organizations(id) on delete cascade,
  sku_id         bigint not null,
  product_id     bigint not null,
  name           text not null,
  slug           text not null,
  category       text,
  price          numeric(12,2) not null,
  promo_price    numeric(12,2),
  cost           numeric(12,2),
  -- null = a Yampi não controla o estoque deste SKU (vende sempre).
  stock          integer,
  weight         numeric(12,3),
  height         numeric(12,3),
  width          numeric(12,3),
  length         numeric(12,3),
  images         jsonb not null default '[]'::jsonb,
  checkout_host  text,
  checkout_token text,
  active         boolean not null default true,
  showcase       jsonb not null default '{}'::jsonb,
  synced_at      timestamptz not null default now(),
  constraint store_products_pkey primary key (tenant_id, sku_id),
  constraint store_products_nome_tamanho check (char_length(name) between 1 and 200),
  constraint store_products_slug_formato
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  constraint store_products_categoria_tamanho check (char_length(category) between 1 and 120),
  constraint store_products_preco_positivo check (price > 0),
  constraint store_products_promocao_menor check (promo_price > 0 and promo_price < price),
  constraint store_products_custo_positivo check (cost > 0),
  constraint store_products_estoque_positivo check (stock >= 0),
  constraint store_products_fotos_lista check (jsonb_typeof(images) = 'array'),
  constraint store_products_vitrine_objeto check (jsonb_typeof(showcase) = 'object'),
  -- O link de pagamento é montado só com estas duas colunas: nome de máquina e código, nada que mude o endereço.
  constraint store_products_checkout_host
    check (checkout_host ~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$' and char_length(checkout_host) <= 253),
  constraint store_products_checkout_token check (checkout_token ~ '^[A-Za-z0-9]{4,32}$')
);
comment on table public.store_products is
  'Catálogo da loja copiado da Yampi, uma linha por SKU. cost é segredo da loja: sem policy, só service_role. Só showcase é escrita pela loja.';

create index if not exists store_products_slug_idx on public.store_products (tenant_id, slug);
create index if not exists store_products_categoria_idx on public.store_products (tenant_id, category);

create table if not exists public.store_product_sync (
  tenant_id        uuid primary key references public.organizations(id) on delete cascade,
  lock_token       uuid,
  locked_until     timestamptz,
  started_at       timestamptz,
  finished_at      timestamptz,
  -- Última leitura COMPLETA do catálogo: só ela apaga da vitrine o que sumiu na Yampi.
  completed_at     timestamptz,
  -- Começo dessa leitura: só some o que ficou de fora dela e da seguinte.
  previous_round_at timestamptz,
  -- Rodada em andamento: null quando não há. next_page é por onde continuar.
  round_started_at timestamptz,
  next_page        integer not null default 1,
  read_count       integer not null default 0,
  saved_count      integer not null default 0,
  skipped_count    integer not null default 0,
  odd_fields       text[] not null default '{}',
  last_error       text,
  -- Cursor dos avisos de pedido (yampi_events.received_at) já usados na baixa de estoque.
  events_after     timestamptz,
  -- Conta da Yampi de onde vieram os produtos: trocou, os antigos saem na hora.
  alias            text,
  constraint store_product_sync_pagina_positiva check (next_page >= 1)
);
comment on table public.store_product_sync is
  'Estado da atualização dos produtos da Yampi por loja: trava, cursores e resultado da última rodada. Só service_role.';

create index if not exists yampi_events_tenant_received_idx on public.yampi_events (tenant_id, received_at);

alter table public.store_products enable row level security;
alter table public.store_product_sync enable row level security;
revoke all on public.store_products, public.store_product_sync from public, anon, authenticated;
grant all on public.store_products, public.store_product_sync to service_role;
