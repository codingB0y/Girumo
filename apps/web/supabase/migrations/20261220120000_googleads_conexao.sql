-- 2026-12-20 — Google Ads, PR A de 3: banco da conexão OAuth da loja (spec
-- docs/superpowers/specs/2026-12-20-google-ads-conectar-design.md). Molde: 20261108120000_rastreio_melhor_envio.sql.
--
-- A autorização da loja com o Google (googleads_connections, uma por loja) e o state do OAuth com hash e uso
-- único (googleads_oauth_states, cópia de melhorenvio_oauth_states + flow_id, o chat para onde voltar).
--
-- Tudo aqui é lido e escrito só pelo servidor (service_role): as duas tabelas têm RLS ligado e NENHUMA policy
-- nem grant para anon/authenticated. refresh_token_enc chega já selado pela store (lib/security/secret-box.ts,
-- AES-256-GCM): o banco nunca vê o token em texto. O access token não é guardado (vale 1 h e é pedido de novo
-- a cada uso). Toda store filtra por tenant_id.
--
-- Idempotente (if not exists): o job pode morrer entre aplicar e registrar, e o próximo run reaplica o arquivo.
-- Muda a baseline (t|googleads_connections, t|googleads_oauth_states). O gate de drift não vê RLS, ACL nem CHECK:
-- conferir com infra/tests/googleads-conexao-check.sql nos dois bancos.

-- Uma conexão por loja. Desconectar apaga a linha (não existe status 'desconectada'). customer_id e
-- login_customer_id ficam nulos até a loja escolher a conta (PR B).
create table if not exists public.googleads_connections (
  tenant_id         uuid primary key references public.organizations(id) on delete cascade,
  status            text not null default 'ativa' check (status in ('ativa', 'reautorizar')),
  refresh_token_enc text not null,      -- selado (lib/security/secret-box.ts)
  account_email     text,               -- login do Google usado ("Conectado como")
  customer_id       text check (customer_id ~ '^\d{10}$'),        -- conta do Google Ads escolhida
  login_customer_id text check (login_customer_id ~ '^\d{10}$'),  -- conta gerente por onde o acesso passa
  customer_name     text,
  last_error        text,
  connected_by      uuid references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

comment on table public.googleads_connections is
  'Conexão OAuth da loja com o Google Ads. Refresh token selado (secret-box). Desconectar apaga a linha. Só service_role.';

create table if not exists public.googleads_oauth_states (
  state_hash text primary key,
  tenant_id  uuid not null references public.organizations(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  flow_id    uuid references public.chat_flows(id) on delete cascade,  -- chat para onde voltar
  expires_at timestamptz not null
);

comment on table public.googleads_oauth_states is
  'state do OAuth do Google Ads (sha256). Consumido por delete ... returning: o código de autorização nunca é trocado duas vezes. Só service_role.';

alter table public.googleads_connections enable row level security;
alter table public.googleads_oauth_states enable row level security;

revoke all on public.googleads_connections, public.googleads_oauth_states from public, anon, authenticated;
grant select, insert, update, delete on public.googleads_connections, public.googleads_oauth_states
  to service_role;
