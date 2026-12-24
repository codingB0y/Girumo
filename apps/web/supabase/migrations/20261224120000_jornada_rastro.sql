-- 2026-12-24 — Jornada, J1: banco do rastro (contrato em "Banco do rastro (J1)" de
-- docs/superpowers/plans/2026-12-23-jornada-00-indice.md; ficha em 2026-12-23-jornada-entrega-1-funil.md).
--
-- Visitante (chave aleatória do navegador), visita, evento, pessoa e as chaves dela (telefone, e-mail em hash, id de
-- provedor), mais a configuração da loja e as páginas achadas. Nada aqui guarda nome, telefone inteiro, e-mail em
-- texto, IP ou user-agent. Nasce desligado: tenant_settings.journey_enabled = false.
--
-- Quem grava é o servidor (service_role), pelas cinco funções, com o tenant explícito. RLS ligado e uma policy só de
-- leitura por tabela. Idempotente: o job pode morrer entre aplicar e registrar. O gate de drift não vê RLS, policy,
-- ACL, CHECK, índice, gatilho nem corpo de função: conferir com infra/tests/jornada-rastro-check.sql.
--
-- Ordem das travas, igual em todas as funções (é o que evita impasse): chaves (consultiva) → pessoas em ordem de id →
-- visitantes → visitas → eventos → páginas. A trava de pessoa é "for no key update": disputa com outra igual, mas não
-- com a conferência de FK de quem está gravando uma visita já com a pessoa.

-- 1) Configuração da loja.
create table if not exists public.journey_sites (
  tenant_id       uuid primary key references public.organizations(id) on delete cascade,
  site_key        text not null,
  allowed_domains text[] not null default '{}',
  checkout_hosts  text[] not null default '{}',
  consent         jsonb not null default '{"modo": "sem_aviso", "versao": 1, "texto": null, "link": null, "sem_visita": true, "declarado_em": null, "declarado_por": null}'::jsonb,
  own_keys        text[] not null default '{}',
  window_days     integer not null default 90,
  custom_funnels  jsonb not null default '[]'::jsonb,
  muted_alerts    jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint journey_sites_site_key_key unique (site_key),
  constraint journey_sites_site_key_formato check (site_key ~ '^gs_[a-z0-9]{16}$'),
  constraint journey_sites_dominios_limite check (cardinality(allowed_domains) <= 20),
  constraint journey_sites_checkout_limite check (cardinality(checkout_hosts) <= 5),
  constraint journey_sites_consent_objeto check (jsonb_typeof(consent) = 'object'),
  constraint journey_sites_janela check (window_days between 7 and 180),
  constraint journey_sites_funis_limite check (
    case when jsonb_typeof(custom_funnels) = 'array' then jsonb_array_length(custom_funnels) <= 5 else false end),
  constraint journey_sites_avisos_objeto check (jsonb_typeof(muted_alerts) = 'object')
);
comment on table public.journey_sites is
  'Jornada: configuração por loja. site_key (gs_…) vai na etiqueta e não é segredo. own_keys são as chaves de telefone da própria loja, que nunca viram pessoa.';

-- 2) Pessoas. merged_into aponta quem ficou numa junção; quem aponta não tem mais chave, visita nem visitante.
create table if not exists public.journey_people (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.organizations(id) on delete cascade,
  merged_into   uuid,
  lead_id       uuid,
  first_seen_at timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  -- Alvo das FKs compostas.
  constraint journey_people_tenant_id_id_key unique (tenant_id, id),
  constraint journey_people_merged_fk foreign key (tenant_id, merged_into)
    references public.journey_people (tenant_id, id) on delete cascade,
  constraint journey_people_lead_fk foreign key (lead_id) references public.leads (id) on delete set null,
  constraint journey_people_nao_aponta_para_si check (merged_into <> id)
);
comment on table public.journey_people is
  'Jornada: uma linha por pessoa conhecida, sem nome nem contato. As chaves ficam em journey_keys.';
create index if not exists journey_people_merged_idx
  on public.journey_people (tenant_id, merged_into) where merged_into is not null;
create index if not exists journey_people_lead_idx on public.journey_people (lead_id) where lead_id is not null;

-- 3) Chaves da pessoa. shared = a chave já ligou gente diferente e não identifica mais ninguém.
create table if not exists public.journey_keys (
  tenant_id     uuid not null references public.organizations(id) on delete cascade,
  kind          text not null,
  value         text not null,
  person_id     uuid not null,
  shared        boolean not null default false,
  source        text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  constraint journey_keys_pkey primary key (tenant_id, kind, value),
  constraint journey_keys_person_fk foreign key (tenant_id, person_id)
    references public.journey_people (tenant_id, id) on delete cascade,
  constraint journey_keys_tipo_valido
    check (kind in ('telefone', 'email', 'whatsapp', 'instagram', 'yampi', 'bling')),
  constraint journey_keys_valor_formato check (
    case kind when 'telefone' then value ~ '^[0-9]{10}$'
              when 'email' then value ~ '^[0-9a-f]{64}$'
              else char_length(value) between 1 and 200 end),
  constraint journey_keys_fonte_valida check (source in
    ('cadastro', 'chat', 'formulario', 'codigo', 'conversa', 'yampi', 'instagram', 'bling', 'retroativo'))
);
comment on table public.journey_keys is
  'Jornada: o que identifica uma pessoa. telefone = phone_key (DDD + 8 finais); email = sha256 em minúsculas; o resto é id do provedor.';
create index if not exists journey_keys_person_idx on public.journey_keys (tenant_id, person_id);

-- 4) Visitantes: um navegador. code é o que vai no fim da mensagem do WhatsApp.
create table if not exists public.journey_visitors (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.organizations(id) on delete cascade,
  visitor_key     text not null,
  code            text generated always as (upper(left(visitor_key, 5))) stored,
  person_id       uuid,
  person_via      text,
  person_at       timestamptz,
  device          text,
  consent         text not null default 'sem_resposta',
  consent_at      timestamptz,
  consent_version integer,
  first_seen_at   timestamptz not null default now(),
  last_seen_at    timestamptz not null default now(),
  constraint journey_visitors_tenant_key unique (tenant_id, visitor_key),
  constraint journey_visitors_tenant_id_id_key unique (tenant_id, id),
  constraint journey_visitors_person_fk foreign key (tenant_id, person_id)
    references public.journey_people (tenant_id, id) on delete set null (person_id),
  constraint journey_visitors_chave_formato check (visitor_key ~ '^[0-9a-hjkmnp-tv-z]{26}$'),
  constraint journey_visitors_via_valida check (person_via in
    ('cadastro', 'chat', 'formulario', 'codigo', 'conversa', 'yampi', 'instagram', 'bling', 'retroativo')),
  constraint journey_visitors_device_valido check (device in ('celular', 'computador', 'tablet')),
  constraint journey_visitors_consent_valido check (consent in ('sem_resposta', 'pode', 'so_medir'))
);
comment on table public.journey_visitors is
  'Jornada: um navegador, por chave aleatória guardada nele. Sem IP, sem user-agent, sem impressão digital do aparelho.';
create index if not exists journey_visitors_code_idx on public.journey_visitors (tenant_id, code);
create index if not exists journey_visitors_person_idx
  on public.journey_visitors (tenant_id, person_id) where person_id is not null;

-- 5) Visitas.
create table if not exists public.journey_visits (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.organizations(id) on delete cascade,
  visitor_id    uuid not null,
  visit_key     text not null,
  person_id     uuid,
  person_via    text,
  person_at     timestamptz,
  started_at    timestamptz not null default now(),
  last_at       timestamptz not null default now(),
  surface       text not null,
  landing_host  text,
  landing_path  text,
  referrer_host text,
  utm_source    text,
  utm_medium    text,
  utm_campaign  text,
  utm_term      text,
  utm_content   text,
  channel       text,
  kind          text,
  campaign      text,
  adset         text,
  ad            text,
  ad_id         text,
  keyword       text,
  fbclid        text,
  gclid         text,
  gbraid        text,
  wbraid        text,
  ttclid        text,
  fbc           text,
  fbp           text,
  city          text,
  region        text,
  did           text[] not null default '{}',
  pages         text[] not null default '{}',
  products      text[] not null default '{}',
  contact_at    timestamptz,
  whatsapp_at   timestamptz,
  cart_at       timestamptz,
  checkout_at   timestamptz,
  consent       text not null default 'sem_resposta',
  origin        text not null,
  constraint journey_visits_tenant_key unique (tenant_id, visit_key),
  constraint journey_visits_tenant_id_id_key unique (tenant_id, id),
  constraint journey_visits_visitor_fk foreign key (tenant_id, visitor_id)
    references public.journey_visitors (tenant_id, id) on delete cascade,
  constraint journey_visits_person_fk foreign key (tenant_id, person_id)
    references public.journey_people (tenant_id, id) on delete set null (person_id),
  constraint journey_visits_chave_formato check (visit_key ~ '^[0-9a-hjkmnp-tv-z]{26}$'),
  constraint journey_visits_via_valida check (person_via in
    ('cadastro', 'chat', 'formulario', 'codigo', 'conversa', 'yampi', 'instagram', 'bling', 'retroativo')),
  constraint journey_visits_superficie_valida check (surface in
    ('site', 'pagina', 'bio', 'link', 'chat', 'instagram', 'whatsapp')),
  constraint journey_visits_tipo_valido check (kind in ('pago', 'organico', 'grupo', 'direto', 'indefinido')),
  constraint journey_visits_consent_valido check (consent in ('sem_resposta', 'pode', 'so_medir')),
  constraint journey_visits_origem_valida check (origin in ('etiqueta', 'servidor', 'retroativo')),
  constraint journey_visits_paginas_limite check (cardinality(pages) <= 40),
  constraint journey_visits_produtos_limite check (cardinality(products) <= 40)
);
comment on table public.journey_visits is
  'Jornada: uma visita, com a origem dela e o que aconteceu (did). Endereço sem query. O funil não mora aqui: sai de pages e journey_pages.funnel.';
create index if not exists journey_visits_tenant_started_idx on public.journey_visits (tenant_id, started_at desc);
create index if not exists journey_visits_person_idx on public.journey_visits (tenant_id, person_id, started_at);
create index if not exists journey_visits_visitor_idx on public.journey_visits (tenant_id, visitor_id, started_at);
create index if not exists journey_visits_gclid_idx on public.journey_visits (tenant_id, gclid) where gclid is not null;
create index if not exists journey_visits_fbp_idx on public.journey_visits (tenant_id, fbp) where fbp is not null;

-- 6) Eventos, por 90 dias. O que o relatório precisa guardar mais tempo está em journey_visits.did.
create table if not exists public.journey_events (
  id          bigint generated always as identity primary key,
  tenant_id   uuid not null references public.organizations(id) on delete cascade,
  visit_id    uuid not null,
  event_key   text not null,
  kind        text not null,
  at          timestamptz not null,
  host        text not null,
  path        text not null,
  label       text,
  product     text,
  value       numeric(12,2),
  received_at timestamptz not null default now(),
  constraint journey_events_tenant_key unique (tenant_id, event_key),
  constraint journey_events_visit_fk foreign key (tenant_id, visit_id)
    references public.journey_visits (tenant_id, id) on delete cascade,
  constraint journey_events_tipo_valido check (kind in
    ('pagina', 'clique', 'whatsapp', 'produto', 'sacola', 'frete', 'checkout', 'video', 'form_inicio', 'form', 'grupo',
     'chat', 'conversa'))
);
comment on table public.journey_events is
  'Jornada: o que aconteceu na visita. Sem nome, telefone, e-mail, IP nem user-agent. Apagado por journey_clean.';
create index if not exists journey_events_tenant_at_idx on public.journey_events (tenant_id, at desc);
create index if not exists journey_events_visit_idx on public.journey_events (tenant_id, visit_id);
create index if not exists journey_events_product_idx
  on public.journey_events (tenant_id, product, at) where product is not null;

-- 7) Páginas achadas. É o único lugar onde o funil de uma página mora.
create table if not exists public.journey_pages (
  tenant_id     uuid not null references public.organizations(id) on delete cascade,
  host          text not null,
  path          text not null,
  funnel        text,
  source        text not null default 'auto',
  ignored       boolean not null default false,
  form          text not null default 'nenhum',
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  constraint journey_pages_pkey primary key (tenant_id, host, path),
  constraint journey_pages_funil_valido check (funnel in ('todos', 'vip', 'x1', 'loja', 'catalogo', 'quiz', 'bio')),
  constraint journey_pages_fonte_valida check (source in ('auto', 'manual', 'modelo')),
  constraint journey_pages_form_valido check (form in ('nenhum', 'achado', 'ligado', 'desligado'))
);
comment on table public.journey_pages is
  'Jornada: páginas da loja vistas pela etiqueta, com o funil (palpite, corrigido pela loja) e o estado do formulário. Até 500 por loja.';

-- 8) RLS e privilégios. Explícito, sem depender dos event triggers ensure_rls e ensure_anon_revoked.
do $$
declare
  v_t text;
begin
  foreach v_t in array array['journey_sites', 'journey_people', 'journey_keys', 'journey_visitors', 'journey_visits',
                             'journey_events', 'journey_pages'] loop
    execute format('alter table public.%I enable row level security', v_t);
    execute format('drop policy if exists %I on public.%I', v_t || '_tenant_read', v_t);
    execute format('create policy %I on public.%I for select to authenticated using (app.has_membership(tenant_id))',
                   v_t || '_tenant_read', v_t);
    execute format('revoke all on public.%I from public, anon, authenticated', v_t);
    execute format('grant select on public.%I to authenticated', v_t);
    execute format('grant all on public.%I to service_role', v_t);
  end loop;
end
$$;
revoke all on sequence public.journey_events_id_seq from public, anon, authenticated;
grant all on sequence public.journey_events_id_seq to service_role;

-- 9) O cadastro também pode vir de um formulário do site (form) ou de uma página da Girumo (pagina).
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.site_captures'::regclass and conname = 'site_captures_source_valido'
                    and pg_get_constraintdef(oid) like '%pagina%') then
    alter table public.site_captures drop constraint if exists site_captures_source_valido;
    alter table public.site_captures
      add constraint site_captures_source_valido check (source in ('site', 'chat', 'form', 'pagina'));
  end if;
end
$$;
comment on column public.site_captures.source is
  'De onde veio o cadastro: site (POST /api/integracoes/cadastro), chat (public.chat_concluir), form (formulário do site, pela Jornada) ou pagina (página da Girumo).';

-- 10) Liberação por loja, com a mesma trava de chat_enabled.
alter table public.tenant_settings
  add column if not exists journey_enabled boolean not null default false;
comment on column public.tenant_settings.journey_enabled is
  'Jornada liberada para a loja (admin). Só o servidor muda (tenant_settings_guard_journey_flag).';

create or replace function public.tenant_settings_guard_journey_flag()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.journey_enabled is true then
        raise exception 'journey_enabled so pode ser alterado pelo servidor' using errcode = '42501';
      end if;
    elsif new.journey_enabled is distinct from old.journey_enabled then
      raise exception 'journey_enabled so pode ser alterado pelo servidor' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.tenant_settings_guard_journey_flag() from public, anon, authenticated;
grant execute on function public.tenant_settings_guard_journey_flag() to service_role;

drop trigger if exists tenant_settings_guard_journey_flag on public.tenant_settings;
create trigger tenant_settings_guard_journey_flag
  before insert or update on public.tenant_settings
  for each row execute function public.tenant_settings_guard_journey_flag();
