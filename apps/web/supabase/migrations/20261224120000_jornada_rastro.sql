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
  constraint journey_visits_did_valido check (did <@ array[
    'pagina', 'clique', 'whatsapp', 'produto', 'sacola', 'frete', 'checkout', 'video', 'form_inicio', 'form', 'grupo',
    'chat', 'conversa']),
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
  constraint journey_events_chave_tamanho check (char_length(event_key) between 1 and 64),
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

-- 11) Gravar um pacote. Tudo ou nada: visitante, visita, eventos, listas da visita e páginas. Repetir o mesmo pacote
--     não muda nada. A visita nunca muda de visitante: visit_key de outro visitante da loja desfaz o que foi escrito e
--     devolve a linha com nulos. Corpo torto vira 'corpo_invalido', sem o conteúdo (o erro do Postgres traz a linha).
create or replace function public.journey_ingest(p_tenant uuid, p_corpo jsonb)
returns table (visit_id uuid, visitor_id uuid, person_id uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  c_eventos constant integer := 200;
  c_listas  constant integer := 40;
  c_paginas constant integer := 500;
  v_teto    constant timestamptz := now() + interval '5 minutes';
  v_at      timestamptz;
  v_consent constant text := p_corpo ->> 'consent';
  v_versao  integer;
  v_e       constant jsonb := coalesce(nullif(p_corpo -> 'entry', 'null'::jsonb), '{}'::jsonb);
  v_g       public.journey_visitors;
  v_v       public.journey_visits;
  v_eventos jsonb;
  v_guarda  integer;
  v_novas   integer;
begin
  -- least() ignora nulo e aceita -infinity: data ausente ou infinita é recusada aqui.
  if p_tenant is null or not coalesce(isfinite((p_corpo ->> 'at')::timestamptz), false)
     or exists (select 1 from jsonb_to_recordset(p_corpo -> 'events') as e(at timestamptz)
                 where not coalesce(isfinite(e.at), false)) then
    raise exception 'corpo_invalido';
  end if;
  -- Conversão aqui dentro, e não no declare: só o corpo do bloco passa pelo tratamento de erro lá embaixo.
  v_at := least((p_corpo ->> 'at')::timestamptz, v_teto);
  v_versao := (p_corpo ->> 'consent_version')::integer;

  insert into public.journey_visitors as g
    (tenant_id, visitor_key, device, consent, consent_at, consent_version, first_seen_at, last_seen_at)
  values (p_tenant, p_corpo ->> 'visitor_key', p_corpo ->> 'device', v_consent,
          case when v_consent <> 'sem_resposta' then v_at end,
          case when v_consent <> 'sem_resposta' then v_versao end, v_at, v_at)
  on conflict (tenant_id, visitor_key) do update
    set device = case when v_at >= g.last_seen_at then coalesce(excluded.device, g.device) else g.device end,
        first_seen_at = least(g.first_seen_at, v_at),
        last_seen_at = greatest(g.last_seen_at, v_at)
  returning g.* into v_g;

  -- A resposta ao aviso: silêncio não apaga; vale a mais nova. "Só medir" vale mesmo se o pacote chegou atrasado.
  if v_consent <> 'sem_resposta'
     and (v_consent, v_versao) is distinct from (v_g.consent, v_g.consent_version)
     and (v_g.consent = 'sem_resposta'
          or (v_at >= v_g.last_seen_at and not (v_g.consent = 'so_medir' and v_at = v_g.consent_at))
          or (v_consent = 'so_medir' and v_at >= v_g.consent_at)) then
    update public.journey_visitors g
       set consent = v_consent, consent_at = v_at, consent_version = v_versao
     where g.id = v_g.id
    returning g.* into v_g;
  end if;

  insert into public.journey_visits
    (tenant_id, visitor_id, visit_key, person_id, person_via, person_at, started_at, last_at, surface, origin)
  values (p_tenant, v_g.id, p_corpo ->> 'visit_key', v_g.person_id, v_g.person_via, v_g.person_at, v_at, v_at,
          p_corpo ->> 'surface', p_corpo ->> 'origin')
  on conflict (tenant_id, visit_key) do nothing;

  select v.* into v_v
    from public.journey_visits v
   where v.tenant_id = p_tenant and v.visit_key = p_corpo ->> 'visit_key'
     for update;
  if v_v.visitor_id <> v_g.id then
    raise exception 'visita_de_outro_visitante' using errcode = 'JV001';
  end if;

  -- Os eventos do pacote, já com teto de tamanho. Evento que já é de outra visita da loja não conta aqui.
  select coalesce(jsonb_agg(to_jsonb(x) order by x.at, x.event_key), '[]'::jsonb) into v_eventos
    from (
      select distinct on (e.event_key)
             e.event_key, e.kind, least(e.at, v_teto) as at, lower(left(e.host, 253)) as host, left(e.path, 300) as path,
             nullif(left(e.label, 120), '') as label, nullif(left(e.product, 80), '') as product,
             case when e.value between 0 and 9999999999 then round(e.value, 2) end as value
        from jsonb_to_recordset(p_corpo -> 'events') as e(event_key text, kind text, at timestamptz, host text,
                                                          path text, label text, product text, value numeric)
       order by e.event_key, e.at
    ) x
   where not exists (
     select 1 from public.journey_events j
      where j.tenant_id = p_tenant and j.event_key = x.event_key and j.visit_id <> v_v.id);

  select c_eventos - count(*) into v_guarda
    from public.journey_events j where j.tenant_id = p_tenant and j.visit_id = v_v.id;

  -- Gravados em ordem de chave: dois pacotes com as mesmas chaves não se travam.
  insert into public.journey_events (tenant_id, visit_id, event_key, kind, at, host, path, label, product, value)
  select p_tenant, v_v.id, n.event_key, n.kind, n.at, n.host, n.path, n.label, n.product, n.value
    from (
      select e.*
        from jsonb_to_recordset(v_eventos) as e(event_key text, kind text, at timestamptz, host text, path text,
                                                label text, product text, value numeric)
       where not exists (
         select 1 from public.journey_events j where j.tenant_id = p_tenant and j.event_key = e.event_key)
       order by e.at, e.event_key
       limit greatest(v_guarda, 0)
    ) n
   order by n.event_key
  on conflict (tenant_id, event_key) do nothing;

  update public.journey_visits v
     set started_at = least(v.started_at, v_at, r.menor),
         last_at = greatest(v.last_at, v_at, r.maior),
         consent = case when v_g.consent = 'so_medir' then 'so_medir'
                        when v_consent = 'sem_resposta' then v.consent else v_consent end,
         landing_host = coalesce(v.landing_host, nullif(lower(left(v_e ->> 'landing_host', 253)), '')),
         landing_path = coalesce(v.landing_path, nullif(left(v_e ->> 'landing_path', 300), '')),
         referrer_host = coalesce(v.referrer_host, nullif(lower(left(v_e ->> 'referrer_host', 253)), '')),
         utm_source = coalesce(v.utm_source, nullif(left(v_e ->> 'utm_source', 300), '')),
         utm_medium = coalesce(v.utm_medium, nullif(left(v_e ->> 'utm_medium', 300), '')),
         utm_campaign = coalesce(v.utm_campaign, nullif(left(v_e ->> 'utm_campaign', 300), '')),
         utm_term = coalesce(v.utm_term, nullif(left(v_e ->> 'utm_term', 300), '')),
         utm_content = coalesce(v.utm_content, nullif(left(v_e ->> 'utm_content', 300), '')),
         channel = coalesce(v.channel, nullif(left(v_e ->> 'channel', 120), '')),
         kind = coalesce(v.kind, v_e ->> 'kind'),
         campaign = coalesce(v.campaign, nullif(left(v_e ->> 'campaign', 300), '')),
         adset = coalesce(v.adset, nullif(left(v_e ->> 'adset', 300), '')),
         ad = coalesce(v.ad, nullif(left(v_e ->> 'ad', 300), '')),
         ad_id = coalesce(v.ad_id, nullif(left(v_e ->> 'ad_id', 64), '')),
         keyword = coalesce(v.keyword, nullif(left(v_e ->> 'keyword', 300), '')),
         fbclid = coalesce(v.fbclid, nullif(left(v_e ->> 'fbclid', 500), '')),
         gclid = coalesce(v.gclid, nullif(left(v_e ->> 'gclid', 500), '')),
         gbraid = coalesce(v.gbraid, nullif(left(v_e ->> 'gbraid', 500), '')),
         wbraid = coalesce(v.wbraid, nullif(left(v_e ->> 'wbraid', 500), '')),
         ttclid = coalesce(v.ttclid, nullif(left(v_e ->> 'ttclid', 500), '')),
         fbc = coalesce(v.fbc, nullif(left(v_e ->> 'fbc', 500), '')),
         fbp = coalesce(v.fbp, nullif(left(v_e ->> 'fbp', 200), '')),
         city = coalesce(v.city, nullif(left(p_corpo ->> 'city', 120), '')),
         region = coalesce(v.region, nullif(left(p_corpo ->> 'region', 120), '')),
         did = array(select distinct t.k collate "C"
                       from unnest(v.did || coalesce(r.tipos, '{}')) as t(k) order by 1),
         pages = array(select t.x from unnest(v.pages || r.enderecos) with ordinality as t(x, n)
                        group by t.x order by min(t.n) limit c_listas),
         products = array(select t.x from unnest(v.products || coalesce(r.produtos, '{}')) with ordinality as t(x, n)
                           group by t.x order by min(t.n) limit c_listas),
         -- least() ignora nulo: sem o evento no pacote, fica o que já estava.
         contact_at = least(v.contact_at, r.contato),
         whatsapp_at = least(v.whatsapp_at, r.whatsapp),
         cart_at = least(v.cart_at, r.sacola),
         checkout_at = least(v.checkout_at, r.checkout)
    from (
      select min(e.at) as menor, max(e.at) as maior,
             array_agg(e.kind) as tipos,
             array_agg(e.product order by e.at, e.event_key) filter (where e.product is not null) as produtos,
             min(e.at) filter (where e.kind = 'form') as contato,
             min(e.at) filter (where e.kind = 'whatsapp') as whatsapp,
             min(e.at) filter (where e.kind = 'sacola') as sacola,
             min(e.at) filter (where e.kind = 'checkout') as checkout,
             array(select lower(left(p.host, 253)) || left(p.path, 300)
                     from (select coalesce(v_v.landing_host, v_e ->> 'landing_host') as host,
                                  coalesce(v_v.landing_path, v_e ->> 'landing_path') as path, 0 as parte, 0::bigint as n
                           union all
                           select g.x ->> 'host', g.x ->> 'path', 1, g.n
                             from jsonb_array_elements(p_corpo -> 'pages') with ordinality as g(x, n)
                           union all
                           select g.x ->> 'host', g.x ->> 'path', 2, g.n
                             from jsonb_array_elements(v_eventos) with ordinality as g(x, n)) p
                    where p.host is not null and p.path is not null
                    order by p.parte, p.n) as enderecos
        from jsonb_to_recordset(v_eventos) as e(event_key text, kind text, at timestamptz, product text)
    ) r
   where v.id = v_v.id
  returning v.* into v_v;

  -- Páginas novas, até o teto da loja. A trava (só quando há página nova) impede dois pacotes de passarem do teto.
  if exists (
    select 1 from jsonb_to_recordset(p_corpo -> 'pages') as p(host text, path text)
     where not exists (
       select 1 from public.journey_pages g
        where g.tenant_id = p_tenant and g.host = lower(left(p.host, 253)) and g.path = left(p.path, 300))) then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_pages:' || p_tenant::text, 0));
    select c_paginas - count(*) into v_novas from public.journey_pages g where g.tenant_id = p_tenant;
    insert into public.journey_pages (tenant_id, host, path, funnel, source, first_seen_at, last_seen_at)
    select p_tenant, n.host, n.path, n.funnel, n.source, v_at, v_at
      from (
        select distinct on (1, 2) lower(left(p.host, 253)) as host, left(p.path, 300) as path, p.funnel,
               coalesce(p.source, 'auto') as source
          from jsonb_to_recordset(p_corpo -> 'pages') as p(host text, path text, funnel text, source text)
         where not exists (
           select 1 from public.journey_pages g
            where g.tenant_id = p_tenant and g.host = lower(left(p.host, 253)) and g.path = left(p.path, 300))
         order by 1, 2
         limit greatest(v_novas, 0)
      ) n
    on conflict (tenant_id, host, path) do nothing;
  end if;

  -- As que já existem: só a data e o formulário achado, travadas em ordem. O funil é da loja.
  perform 1
    from public.journey_pages g
   where g.tenant_id = p_tenant
     and (g.host, g.path) in (
       select lower(left(x.p ->> 'host', 253)), left(x.p ->> 'path', 300)
         from (select jsonb_array_elements(p_corpo -> 'pages') as p
               union all select jsonb_array_elements(v_eventos)) x)
   order by g.host, g.path
     for update;
  update public.journey_pages g
     set last_seen_at = greatest(g.last_seen_at, v_at),
         form = case when g.form = 'nenhum' and m.form then 'achado' else g.form end
    from (
      select lower(left(x.p ->> 'host', 253)) as host, left(x.p ->> 'path', 300) as path,
             coalesce(bool_or(x.p ->> 'kind' in ('form', 'form_inicio')), false) as form
        from (select jsonb_array_elements(p_corpo -> 'pages') as p
              union all select jsonb_array_elements(v_eventos)) x
       group by 1, 2
    ) m
   where g.tenant_id = p_tenant and g.host = m.host and g.path = m.path
     and (g.last_seen_at < v_at or (g.form = 'nenhum' and m.form));

  visit_id := v_v.id;
  visitor_id := v_g.id;
  person_id := v_v.person_id;
  return next;
exception
  when sqlstate 'JV001' then
    visit_id := null;
    visitor_id := null;
    person_id := null;
    return next;
  when check_violation or not_null_violation or invalid_text_representation or invalid_parameter_value
    or invalid_datetime_format or datetime_field_overflow or invalid_time_zone_displacement_value
    or numeric_value_out_of_range or program_limit_exceeded then
    raise exception 'corpo_invalido';
end;
$$;
comment on function public.journey_ingest(uuid, jsonb) is
  'Jornada: grava um pacote (visitante, visita, eventos, páginas) numa transação. Repetido não conta. Só service_role; a rota confere a loja e a origem.';
revoke all on function public.journey_ingest(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.journey_ingest(uuid, jsonb) to service_role;

-- 12) Juntar duas pessoas. Segue merged_into dos dois lados e só mexe em quem está no fim da corrente, com as duas
--     travadas em ordem de id: nunca fecha ciclo. Se alguém mudou enquanto a trava era esperada, solta (o bloco com
--     exception desfaz as travas) e recomeça: esperar segurando a trava velha é o que daria impasse.
create or replace function public.journey_merge(p_tenant uuid, p_fica uuid, p_sai uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_fica uuid;
  v_sai  uuid;
  v_prox uuid;
begin
  loop
    begin
      v_prox := p_fica;
      while v_prox is not null loop
        v_fica := v_prox;
        select p.merged_into into v_prox from public.journey_people p where p.tenant_id = p_tenant and p.id = v_fica;
        if not found then raise exception 'pessoa_nao_encontrada'; end if;
      end loop;
      v_prox := p_sai;
      while v_prox is not null loop
        v_sai := v_prox;
        select p.merged_into into v_prox from public.journey_people p where p.tenant_id = p_tenant and p.id = v_sai;
        if not found then raise exception 'pessoa_nao_encontrada'; end if;
      end loop;
      if v_fica is null or v_sai is null then raise exception 'pessoa_nao_encontrada'; end if;
      if v_fica = v_sai then return v_fica; end if;

      perform 1 from public.journey_people p
        where p.tenant_id = p_tenant and p.id in (v_fica, v_sai) order by p.id for no key update;
      if (select count(*) from public.journey_people p
           where p.tenant_id = p_tenant and p.id in (v_fica, v_sai) and p.merged_into is null) <> 2 then
        raise exception 'mudou' using errcode = 'JV002';
      end if;
      exit;
    exception when sqlstate 'JV002' then
      null;
    end;
  end loop;

  -- Visitantes antes das visitas: quem está gravando uma visita segura o visitante, então a visita nova dele já aparece
  -- no update seguinte.
  perform 1 from public.journey_visitors g
    where g.tenant_id = p_tenant and g.person_id = v_sai order by g.id for update;
  update public.journey_visitors g set person_id = v_fica where g.tenant_id = p_tenant and g.person_id = v_sai;
  perform 1 from public.journey_visits v
    where v.tenant_id = p_tenant and v.person_id = v_sai order by v.id for update;
  update public.journey_visits v set person_id = v_fica where v.tenant_id = p_tenant and v.person_id = v_sai;
  update public.journey_keys k set person_id = v_fica where k.tenant_id = p_tenant and k.person_id = v_sai;

  update public.journey_people p
     set first_seen_at = least(p.first_seen_at, s.first_seen_at), lead_id = coalesce(p.lead_id, s.lead_id)
    from public.journey_people s
   where p.tenant_id = p_tenant and p.id = v_fica and s.tenant_id = p_tenant and s.id = v_sai;
  update public.journey_people p set merged_into = v_fica, lead_id = null where p.tenant_id = p_tenant and p.id = v_sai;
  return v_fica;
end;
$$;
comment on function public.journey_merge(uuid, uuid, uuid) is
  'Jornada: a pessoa p_sai passa a ser a p_fica (chaves, visitantes, visitas) e aponta para ela. Só service_role.';
revoke all on function public.journey_merge(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_merge(uuid, uuid, uuid) to service_role;

-- 13) Identificar: de quem são estas chaves, e de quem é este navegador. As regras estão no índice da série
--     ("Regras do journey_identify"); os números entre parênteses são os de lá. Nulo quando nenhuma chave serve.
create or replace function public.journey_identify(
  p_tenant    uuid,
  p_visitante text,
  p_visita    text,
  p_chaves    jsonb,
  p_via       text,
  p_lead      uuid,
  p_quando    timestamptz
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_teto     constant integer := 5;
  c_boas     constant text[] := array['codigo', 'conversa', 'yampi', 'instagram'];
  -- E-mail que só chegou por estas portas não é prova: qualquer um digita o de outra pessoa. Não conta no teto das
  -- provas e não junta com quem tem chave forte.
  c_digitadas constant text[] := array['cadastro', 'formulario', 'chat'];
  -- Data no futuro ganharia de toda prova seguinte.
  v_quando   constant timestamptz := least(coalesce(p_quando, now()), now());
  -- Porta em que a pessoa digita: não junta, não toma, não marca (5).
  v_digitada constant boolean := coalesce(p_via = any (c_digitadas), false);
  v_tipos    text[];
  v_valores  text[];
  v_trava    bigint;
  v_donos    uuid[];
  v_fortes   uuid[];
  v_passou   boolean;
  v_pessoa   uuid;
  v_outra    uuid;
  v_chave    record;
  v_lead     uuid;
  v_visitante uuid;
  v_g        public.journey_visitors;
begin
  if p_via is null or p_via not in
     ('cadastro', 'chat', 'formulario', 'codigo', 'conversa', 'yampi', 'instagram', 'bling', 'retroativo') then
    raise exception 'via_invalida';
  end if;
  -- Conferida antes de gravar: o erro do CHECK traria o valor da chave na mensagem.
  if p_chaves is null or jsonb_typeof(p_chaves) <> 'array' then
    raise exception 'chave_invalida';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_chaves) as c(x)
     where case c.x ->> 'tipo'
             when 'telefone' then c.x ->> 'valor' ~ '^[0-9]{10}$'
             when 'email' then c.x ->> 'valor' ~ '^[0-9a-f]{64}$'
             when 'whatsapp' then char_length(c.x ->> 'valor') between 1 and 200
             when 'instagram' then char_length(c.x ->> 'valor') between 1 and 200
             when 'yampi' then char_length(c.x ->> 'valor') between 1 and 200
             when 'bling' then char_length(c.x ->> 'valor') between 1 and 200
           end is not true) then
    raise exception 'chave_invalida';
  end if;

  -- (2) O telefone da própria loja não conta.
  select array_agg(t.tipo order by t.tipo, t.valor), array_agg(t.valor order by t.tipo, t.valor)
    into v_tipos, v_valores
    from (select distinct c.x ->> 'tipo' as tipo, c.x ->> 'valor' as valor from jsonb_array_elements(p_chaves) as c(x)) t
   where not (t.tipo = 'telefone' and exists (
           select 1 from public.journey_sites s where s.tenant_id = p_tenant and t.valor = any (s.own_keys)));
  if v_tipos is null then
    return null;
  end if;

  -- (1) Travas: as chaves, sempre na mesma ordem; depois as donas delas, em ordem de id. Dona que mudou enquanto a
  --     trava era esperada: solta as pessoas e recomeça.
  for v_trava in
    select distinct pg_catalog.hashtextextended('journey_keys:' || p_tenant::text || ':' || c.tipo || ':' || c.valor, 0)
      from unnest(v_tipos, v_valores) as c(tipo, valor) order by 1
  loop
    perform pg_catalog.pg_advisory_xact_lock(v_trava);
  end loop;
  loop
    begin
      v_donos := array(
        select distinct k.person_id from public.journey_keys k
          join unnest(v_tipos, v_valores) as c(tipo, valor) on k.kind = c.tipo and k.value = c.valor
         where k.tenant_id = p_tenant order by 1);
      perform 1 from public.journey_people p
        where p.tenant_id = p_tenant and p.id = any (v_donos) order by p.id for no key update;
      if v_donos is distinct from array(
        select distinct k.person_id from public.journey_keys k
          join unnest(v_tipos, v_valores) as c(tipo, valor) on k.kind = c.tipo and k.value = c.valor
         where k.tenant_id = p_tenant order by 1) then
        raise exception 'mudou' using errcode = 'JV002';
      end if;
      exit;
    exception when sqlstate 'JV002' then
      null;
    end;
  end loop;

  -- Todos os visitantes e, depois, todas as visitas que esta chamada pode mexer, antes de mexer em qualquer um: a
  -- junção travaria os da outra pessoa primeiro e este navegador por último, fora de ordem.
  select g.id into v_visitante from public.journey_visitors g where g.tenant_id = p_tenant and g.visitor_key = p_visitante;
  perform 1 from public.journey_visitors g
    where g.tenant_id = p_tenant and (g.person_id = any (v_donos) or g.id = v_visitante) order by g.id for update;
  perform 1 from public.journey_visits v
    where v.tenant_id = p_tenant
      and (v.person_id = any (v_donos) or (v.visitor_id = v_visitante and (v.person_id is null or v.visit_key = p_visita)))
    order by v.id for update;

  if v_digitada then
    -- (5) A pessoa do telefone; telefone sem dona é pessoa nova; sem telefone, a do provedor ou a do e-mail.
    select k.person_id into v_pessoa
      from unnest(v_tipos, v_valores) as c(tipo, valor)
      join public.journey_keys k on k.tenant_id = p_tenant and k.kind = c.tipo and k.value = c.valor and not k.shared
      join public.journey_people p on p.tenant_id = p_tenant and p.id = k.person_id
     where c.tipo = 'telefone' or not ('telefone' = any (v_tipos))
     order by c.tipo = 'email', p.first_seen_at, p.created_at, p.id
     limit 1;
  else
    loop
      -- (3) As donas das chaves fortes, da mais antiga para a mais nova.
      select array_agg(p.id order by p.first_seen_at, p.created_at, p.id) into v_fortes
        from public.journey_people p
       where p.tenant_id = p_tenant and p.id in (
         select k.person_id from public.journey_keys k
           join unnest(v_tipos, v_valores) as c(tipo, valor) on k.kind = c.tipo and k.value = c.valor
          where k.tenant_id = p_tenant and not k.shared and k.kind <> 'email');
      -- (6) Quantos telefones e e-mails a pessoa teria, contando os livres desta chamada. Só interessa quando a chamada
      --     junta gente ou acrescenta chave: quem já passou do teto pelo botão "Unir" continua sendo reconhecida.
      select coalesce(bool_or(t.n > c_teto and (t.livres or cardinality(v_fortes) > 1)), false) into v_passou
        from (
          select count(*) as n, bool_or(u.livre) as livres
            from (
              select k.kind, k.value, false as livre from public.journey_keys k
               where k.tenant_id = p_tenant and k.person_id = any (v_fortes) and not k.shared
                 and (k.kind = 'telefone' or (k.kind = 'email' and k.source <> all (c_digitadas)))
              union all
              select c.tipo, c.valor, true from unnest(v_tipos, v_valores) as c(tipo, valor)
               where c.tipo in ('telefone', 'email') and not exists (
                 select 1 from public.journey_keys k
                  where k.tenant_id = p_tenant and k.kind = c.tipo and k.value = c.valor)
            ) u
           group by u.kind
        ) t;
      exit when v_fortes is null or not v_passou;
      -- Passou do teto: a chave de provedor é a da loja, ou de quem compra por muita gente. Não liga mais ninguém, e a
      -- conta é refeita sem ela, como numa chamada repetida.
      insert into public.journey_keys as k (tenant_id, kind, value, person_id, shared, source, first_seen_at, last_seen_at)
      select p_tenant, c.tipo, c.valor, v_fortes[1], true, p_via, v_quando, v_quando
        from unnest(v_tipos, v_valores) as c(tipo, valor)
       where c.tipo not in ('telefone', 'email') and not exists (
         select 1 from public.journey_keys j
          where j.tenant_id = p_tenant and j.kind = c.tipo and j.value = c.valor and j.shared)
      on conflict (tenant_id, kind, value) do update set shared = true;
      exit when not found;
    end loop;

    if v_fortes is not null then
      v_pessoa := v_fortes[1];
      if not v_passou then
        foreach v_outra in array v_fortes[2:] loop
          v_pessoa := public.journey_merge(p_tenant, v_pessoa, v_outra);
        end loop;
      end if;
    elsif not exists (
      select 1 from unnest(v_tipos, v_valores) as c(tipo, valor)
       where c.tipo <> 'email' and not exists (
         select 1 from public.journey_keys k
          where k.tenant_id = p_tenant and k.kind = c.tipo and k.value = c.valor and k.shared)) then
      -- Só e-mail: a dona dele.
      select k.person_id into v_pessoa
        from unnest(v_tipos, v_valores) as c(tipo, valor)
        join public.journey_keys k on k.tenant_id = p_tenant and k.kind = c.tipo and k.value = c.valor and not k.shared
        join public.journey_people p on p.tenant_id = p_tenant and p.id = k.person_id
       order by p.first_seen_at, p.created_at, p.id
       limit 1;
    end if;
  end if;

  if v_pessoa is null then
    -- Só sobrou chave que não identifica mais ninguém.
    if not exists (
      select 1 from unnest(v_tipos, v_valores) as c(tipo, valor)
       where not exists (
         select 1 from public.journey_keys k where k.tenant_id = p_tenant and k.kind = c.tipo and k.value = c.valor)) then
      return null;
    end if;
    insert into public.journey_people (tenant_id, first_seen_at) values (p_tenant, v_quando) returning id into v_pessoa;
  end if;

  -- Cada chave: livre, fica com a pessoa (até o teto); dela, só atualiza a data; de outra, só o e-mail decide algo (4).
  -- O provedor vem primeiro (se sobrar chave, é ele que é marcado) e o telefone antes do e-mail (diz se são duas pessoas).
  for v_chave in
    select c.tipo, c.valor from unnest(v_tipos, v_valores) as c(tipo, valor) order by c.tipo = 'email', c.tipo = 'telefone', c.tipo, c.valor
  loop
    select k.person_id into v_outra
      from public.journey_keys k where k.tenant_id = p_tenant and k.kind = v_chave.tipo and k.value = v_chave.valor;
    if not found then
      if v_chave.tipo not in ('telefone', 'email') or (
        select count(*) from public.journey_keys k
         where k.tenant_id = p_tenant and k.person_id = v_pessoa and k.kind = v_chave.tipo and not k.shared
           and (k.kind = 'telefone' or (k.source = any (c_digitadas)) = v_digitada)) < c_teto then
        insert into public.journey_keys (tenant_id, kind, value, person_id, source, first_seen_at, last_seen_at)
        values (p_tenant, v_chave.tipo, v_chave.valor, v_pessoa, p_via, v_quando, v_quando);
      elsif not v_digitada then
        -- (6) Sobrou chave: o provedor desta chamada junta gente demais. Marcado já, e não só na próxima chamada igual.
        update public.journey_keys k set shared = true
          from unnest(v_tipos, v_valores) as c(tipo, valor)
         where k.tenant_id = p_tenant and k.kind = c.tipo and k.value = c.valor
           and k.kind not in ('telefone', 'email') and not k.shared;
      end if;
    elsif v_outra = v_pessoa then
      update public.journey_keys k
         set last_seen_at = greatest(k.last_seen_at, v_quando), first_seen_at = least(k.first_seen_at, v_quando),
             source = case when k.source = any (c_digitadas) and not v_digitada then p_via else k.source end
       where k.tenant_id = p_tenant and k.kind = v_chave.tipo and k.value = v_chave.valor;
    elsif v_chave.tipo = 'email' and not v_digitada
      and not (select k.shared from public.journey_keys k
                where k.tenant_id = p_tenant and k.kind = 'email' and k.value = v_chave.valor) then
      if (select count(distinct k.person_id) from public.journey_keys k
           where k.tenant_id = p_tenant and k.person_id in (v_pessoa, v_outra) and k.kind = 'telefone') = 2
         -- E-mail só digitado, na pessoa de quem tem chave forte: pode ter sido outra pessoa que digitou.
         or exists (
           select 1 from public.journey_keys k
             join public.journey_keys f on f.tenant_id = p_tenant and f.person_id = v_outra and f.kind <> 'email'
            where k.tenant_id = p_tenant and k.kind = 'email' and k.value = v_chave.valor and k.source = any (c_digitadas)) then
        update public.journey_keys k set shared = true
         where k.tenant_id = p_tenant and k.kind = 'email' and k.value = v_chave.valor;
      elsif not exists (
        select 1 from public.journey_keys k
         where k.tenant_id = p_tenant and k.person_id in (v_pessoa, v_outra) and not k.shared
           and (k.kind = 'telefone' or (k.kind = 'email' and k.source <> all (c_digitadas)))
         group by k.kind having count(*) > c_teto) then
        -- Uma das duas não tem telefone: são a mesma. A mais antiga fica.
        select public.journey_merge(p_tenant, o.ids[1], o.ids[2]) into v_pessoa
          from (select array_agg(p.id order by p.first_seen_at, p.created_at, p.id) as ids
                  from public.journey_people p where p.tenant_id = p_tenant and p.id in (v_pessoa, v_outra)) o;
        update public.journey_keys k
           set last_seen_at = greatest(k.last_seen_at, v_quando), first_seen_at = least(k.first_seen_at, v_quando),
               source = case when k.source = any (c_digitadas) then p_via else k.source end
         where k.tenant_id = p_tenant and k.kind = 'email' and k.value = v_chave.valor;
      end if;
    end if;
  end loop;

  select l.id into v_lead from public.leads l where l.id = p_lead and l.tenant_id = p_tenant;
  update public.journey_people p
     set first_seen_at = least(p.first_seen_at, v_quando), lead_id = coalesce(p.lead_id, v_lead)
   where p.tenant_id = p_tenant and p.id = v_pessoa
     and (p.first_seen_at > v_quando or (p.lead_id is null and v_lead is not null));

  -- (7) O navegador: vale a última prova.
  select g.* into v_g from public.journey_visitors g
   where g.tenant_id = p_tenant and g.id = v_visitante
     -- journey_forget pode ter trocado a chave enquanto a trava era esperada: este navegador já não é aquele.
     and g.visitor_key = p_visitante;
  if not found then
    return v_pessoa;
  end if;
  if v_g.person_id = v_pessoa then
    update public.journey_visitors g
       set person_via = case when p_via = any (c_boas) and not (g.person_via = any (c_boas)) then p_via
                             else coalesce(g.person_via, p_via) end,
           person_at = greatest(g.person_at, v_quando)
     where g.id = v_g.id returning g.* into v_g;
  elsif v_g.person_id is null or v_g.person_at is null or v_quando >= v_g.person_at then
    update public.journey_visitors g set person_id = v_pessoa, person_via = p_via, person_at = v_quando
     where g.id = v_g.id returning g.* into v_g;
  else
    return v_pessoa;
  end if;

  -- A visita informada, só se for deste visitante e a prova for a última, e as que ainda não tinham pessoa.
  update public.journey_visits v
     set person_id = v_pessoa, person_via = case when v.person_id is null then v_g.person_via else p_via end,
         person_at = v_quando
   where v.tenant_id = p_tenant and v.visitor_id = v_g.id
     and (v.person_id is null
          or (v.visit_key = p_visita and v.person_id <> v_pessoa and v_quando >= coalesce(v.person_at, v_quando)));
  -- Prova melhor da mesma pessoa sobe a via das visitas dela neste navegador; pior nunca desce.
  update public.journey_visits v set person_via = p_via
   where v.tenant_id = p_tenant and v.visitor_id = v_g.id and v.person_id = v_pessoa
     and p_via = any (c_boas) and not (coalesce(v.person_via, '') = any (c_boas));
  return v_pessoa;
end;
$$;
comment on function public.journey_identify(uuid, text, text, jsonb, text, uuid, timestamptz) is
  'Jornada: acha ou cria a pessoa das chaves, junta por prova forte e liga o navegador e a visita a ela. Só service_role.';
revoke all on function public.journey_identify(uuid, text, text, jsonb, text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.journey_identify(uuid, text, text, jsonb, text, uuid, timestamptz) to service_role;

-- 14) Esquecer uma pessoa: ela, quem já foi juntada nela, as chaves de todas. As visitas ficam para a conta, sem dona,
--     sem clique de anúncio e sem cidade; o navegador ganha outra chave, então o que está guardado nele não leva a nada.
create or replace function public.journey_forget(p_tenant uuid, p_pessoa uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_raiz   uuid;
  v_prox   uuid;
  v_todas  uuid[];
  v_dela   uuid[];
  v_alheio record;
  v_novo   uuid;
begin
  loop
    begin
      v_prox := p_pessoa;
      while v_prox is not null loop
        v_raiz := v_prox;
        select p.merged_into into v_prox from public.journey_people p where p.tenant_id = p_tenant and p.id = v_raiz;
        if not found then return false; end if;
      end loop;
      if v_raiz is null then return false; end if;

      v_todas := array(
        with recursive t as (
          select v_raiz as id
          union
          select p.id from public.journey_people p join t on p.merged_into = t.id where p.tenant_id = p_tenant)
        select t.id from t order by 1);
      perform 1 from public.journey_people p
        where p.tenant_id = p_tenant and p.id = any (v_todas) order by p.id for no key update;
      -- Alguém entrou na corrente, ou a raiz deixou de ser raiz, enquanto a trava era esperada: solta e recomeça.
      if not exists (select 1 from public.journey_people p
                      where p.tenant_id = p_tenant and p.id = v_raiz and p.merged_into is null)
         or exists (select 1 from public.journey_people p
                     where p.tenant_id = p_tenant and p.merged_into = any (v_todas) and p.id <> all (v_todas)) then
        raise exception 'mudou' using errcode = 'JV002';
      end if;
      exit;
    exception when sqlstate 'JV002' then
      null;
    end;
  end loop;

  perform 1 from public.journey_visitors g
    where g.tenant_id = p_tenant and g.person_id = any (v_todas) order by g.id for update;
  v_dela := array(select g.id from public.journey_visitors g where g.tenant_id = p_tenant and g.person_id = any (v_todas));
  -- Hexadecimal cabe no alfabeto da chave (0-9, a-f).
  update public.journey_visitors g
     set visitor_key = left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 26),
         person_id = null, person_via = null, person_at = null
   where g.tenant_id = p_tenant and g.person_id = any (v_todas);
  perform 1 from public.journey_visits v
    where v.tenant_id = p_tenant and v.person_id = any (v_todas) order by v.id for update;
  -- Visita dela num navegador que hoje é de outra pessoa (as duas no mesmo celular): sai de lá para um visitante sem
  -- dona. Ficando, a próxima prova da outra pessoa levaria a visita junto, porque ela agora está sem pessoa.
  for v_alheio in
    select g.id, g.device, g.consent, g.consent_at, g.consent_version, min(v.started_at) as de, max(v.last_at) as ate
      from public.journey_visits v
      join public.journey_visitors g on g.tenant_id = p_tenant and g.id = v.visitor_id
     where v.tenant_id = p_tenant and v.person_id = any (v_todas) and g.id <> all (v_dela)
     group by g.id
  loop
    insert into public.journey_visitors
      (tenant_id, visitor_key, device, consent, consent_at, consent_version, first_seen_at, last_seen_at)
    values (p_tenant, left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 26), v_alheio.device,
            v_alheio.consent, v_alheio.consent_at, v_alheio.consent_version, v_alheio.de, v_alheio.ate)
    returning id into v_novo;
    update public.journey_visits v set visitor_id = v_novo
     where v.tenant_id = p_tenant and v.visitor_id = v_alheio.id and v.person_id = any (v_todas);
  end loop;
  update public.journey_visits v
     set person_id = null, person_via = null, person_at = null,
         fbclid = null, gclid = null, gbraid = null, wbraid = null, ttclid = null, fbc = null, fbp = null,
         city = null, region = null
   where v.tenant_id = p_tenant and v.person_id = any (v_todas);
  delete from public.journey_keys k where k.tenant_id = p_tenant and k.person_id = any (v_todas);
  delete from public.journey_people p where p.tenant_id = p_tenant and p.id = any (v_todas);
  return true;
end;
$$;
comment on function public.journey_forget(uuid, uuid) is
  'Jornada: apaga a pessoa e as chaves dela e solta as visitas. Falso quando ela não existe nesta loja. Só service_role.';
revoke all on function public.journey_forget(uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_forget(uuid, uuid) to service_role;

-- 15) Faxina, chamada pelo cron: até p_limite linhas de cada tipo por vez, em todas as lojas. Quem respondeu "só medir"
--     nunca sai: a resposta dura mais que a visita. Linha em uso é pulada e fica para a próxima.
create or replace function public.journey_clean(p_dias_evento int, p_dias_visita int, p_limite int)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_loja       uuid;
  v_n          integer;
  v_eventos    integer := 0;
  v_visitas    integer := 0;
  v_visitantes integer := 0;
  v_ate_evento timestamptz;
  v_ate_visita timestamptz;
begin
  if coalesce(p_dias_evento, 0) < 1 or coalesce(p_dias_visita, 0) < 1 or coalesce(p_limite, 0) < 1 then
    raise exception 'prazo_invalido';
  end if;
  -- Uma faxina por vez: duas se travariam (uma apaga o evento, a outra apaga a visita, que leva o evento junto).
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('journey_clean', 0)) then
    return jsonb_build_object('eventos', 0, 'visitas', 0, 'visitantes', 0);
  end if;
  v_ate_evento := now() - make_interval(days => p_dias_evento);
  v_ate_visita := now() - make_interval(days => p_dias_visita);

  -- Loja por loja para usar os índices, que começam por tenant_id.
  for v_loja in select o.id from public.organizations o order by o.id loop
    delete from public.journey_events e where e.id in (
      select j.id from public.journey_events j
       where j.tenant_id = v_loja and j.at < v_ate_evento
       order by j.at limit p_limite - v_eventos for update skip locked);
    get diagnostics v_n = row_count;
    v_eventos := v_eventos + v_n;

    delete from public.journey_visits v where v.id in (
      select w.id from public.journey_visits w
       where w.tenant_id = v_loja and w.started_at < v_ate_visita and w.last_at < v_ate_visita
       order by w.started_at limit p_limite - v_visitas for update skip locked);
    get diagnostics v_n = row_count;
    v_visitas := v_visitas + v_n;

    delete from public.journey_visitors g where g.id in (
      select h.id from public.journey_visitors h
       where h.tenant_id = v_loja and h.last_seen_at < v_ate_visita and h.consent <> 'so_medir'
         and not exists (select 1 from public.journey_visits v where v.tenant_id = v_loja and v.visitor_id = h.id)
       order by h.id limit p_limite - v_visitantes for update skip locked);
    get diagnostics v_n = row_count;
    v_visitantes := v_visitantes + v_n;
  end loop;

  return jsonb_build_object('eventos', v_eventos, 'visitas', v_visitas, 'visitantes', v_visitantes);
end;
$$;
comment on function public.journey_clean(int, int, int) is
  'Jornada: apaga evento e visita vencidos e o visitante que ficou sem visita, menos o de quem respondeu "só medir". Só service_role (cron).';
revoke all on function public.journey_clean(int, int, int) from public, anon, authenticated;
grant execute on function public.journey_clean(int, int, int) to service_role;
