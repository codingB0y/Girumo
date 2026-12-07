-- 2026-12-07 — Chat do site, PR 1: banco (spec docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md;
-- nomes no "Contrato entre os PRs" de docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md; plano
-- docs/superpowers/plans/2026-12-06-chat-do-site-pr1-banco.md).
--
-- O chat que o lojista cola no site dele: o roteiro em edição e a configuração (chat_flows), cada versão
-- publicada, imutável (chat_flow_versions), e uma linha por conversa iniciada (chat_sessions). Só o
-- qualificado vira cadastro: public.chat_concluir grava em site_captures (source = 'chat') sob trava de linha
-- da sessão, e o funil de anúncios, a origem da venda do Bling e o Purchase passam a valer sem mexer em
-- relatório. Desqualificado e conversa largada ficam em chat_sessions sem nome e sem número (CHECK).
--
-- Quem grava é o servidor (service_role), com o tenant_id explícito. As três tabelas têm RLS ligado e uma
-- policy só de leitura para membro da loja (segunda linha: o filtro .eq('tenant_id') das stores é a primeira).
-- As duas RPCs são security definer com search_path vazio e executam só como service_role.
--
-- Idempotente (if not exists, or replace, constraint com guarda): o job pode morrer entre aplicar e registrar,
-- e o próximo run reaplica o arquivo. Muda a baseline (t|chat_flows, t|chat_flow_versions, t|chat_sessions,
-- f|chat_publicar, f|chat_concluir, f|tenant_settings_guard_chat_flag; t|site_captures e t|tenant_settings
-- mudam de hash). O gate de drift não vê RLS, policy, ACL, CHECK, índice, trigger nem corpo de função:
-- conferir com infra/tests/chat-do-site-check.sql nos dois bancos.

-- 1) O chat. public_id (gw_ + 16) é o que vai na linha de instalação; não é segredo. draft é o roteiro em
--    edição (ChatFlow); published_version aponta a versão que a visita vê. appearance, settings e
--    allowed_domains valem ao salvar. campaign_id é a campanha (campaign_groups, como
--    bling_connections.meta_campaign_id) que empresta pixel e token ao CAPI. rev é a trava otimista do painel.
create table if not exists public.chat_flows (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.organizations(id) on delete cascade,
  public_id         text not null,
  name              text not null,
  status            text not null default 'draft',
  draft             jsonb not null,
  published_version integer,
  appearance        jsonb not null default '{}'::jsonb,
  settings          jsonb not null default '{}'::jsonb,
  allowed_domains   text[] not null default '{}',
  campaign_id       uuid references public.campaign_groups(id) on delete set null,
  rev               integer not null default 1,
  created_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint chat_flows_public_id_key unique (public_id),
  -- Alvo das FKs compostas de chat_flow_versions e chat_sessions.
  constraint chat_flows_tenant_id_id_key unique (tenant_id, id),
  constraint chat_flows_public_id_formato check (public_id ~ '^gw_[a-z0-9]{16}$'),
  constraint chat_flows_nome_tamanho check (char_length(name) between 1 and 80),
  constraint chat_flows_status_valido check (status in ('draft', 'published', 'paused')),
  constraint chat_flows_publicado_tem_versao check (status = 'draft' or published_version is not null),
  constraint chat_flows_versao_positiva check (published_version is null or published_version >= 1),
  constraint chat_flows_draft_objeto check (jsonb_typeof(draft) = 'object'),
  constraint chat_flows_appearance_objeto check (jsonb_typeof(appearance) = 'object'),
  constraint chat_flows_settings_objeto check (jsonb_typeof(settings) = 'object'),
  constraint chat_flows_dominios_limite check (cardinality(allowed_domains) <= 10),
  constraint chat_flows_rev_positivo check (rev >= 1)
);

comment on table public.chat_flows is
  'Chat do site: roteiro em edição (draft), aparência, ajustes e sites autorizados de um chat embutível. public_id (gw_…) é o id da linha de instalação. Escrita só do servidor.';

create index if not exists chat_flows_tenant_created_idx on public.chat_flows (tenant_id, created_at desc);
-- Lado filho da FK: apagar campanha não varre a tabela.
create index if not exists chat_flows_campaign_idx on public.chat_flows (campaign_id) where campaign_id is not null;

-- 2) Versões publicadas. Uma linha por "Publicar alterações"; a sessão guarda o número e o servidor refaz o
--    caminho na versão que a visita viu. A FK composta garante que a versão é da mesma loja do chat.
create table if not exists public.chat_flow_versions (
  flow_id      uuid not null,
  version      integer not null,
  tenant_id    uuid not null references public.organizations(id) on delete cascade,
  flow         jsonb not null,
  published_by uuid,
  published_at timestamptz not null default now(),
  constraint chat_flow_versions_pkey primary key (flow_id, version),
  constraint chat_flow_versions_flow_fk foreign key (tenant_id, flow_id)
    references public.chat_flows (tenant_id, id) on delete cascade,
  constraint chat_flow_versions_versao_positiva check (version >= 1),
  constraint chat_flow_versions_flow_objeto check (jsonb_typeof(flow) = 'object')
);

comment on table public.chat_flow_versions is
  'Chat do site: roteiro publicado, uma linha por versão. Gravada por public.chat_publicar; ninguém altera depois.';

-- 3) Conversas. Nasce na primeira resposta. answers = { id da pergunta: id da opção }; filled = ids dos
--    campos preenchidos, sem valor. Não existe coluna de telefone: o número só entra em site_captures, pelo
--    chat_concluir. fields (nome e textos livres) e capture_id só existem em sessão qualificada.
create table if not exists public.chat_sessions (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.organizations(id) on delete cascade,
  flow_id             uuid not null,
  flow_version        integer not null,
  status              text not null default 'aberta',
  answers             jsonb not null default '{}'::jsonb,
  filled              text[] not null default '{}',
  last_node           text,
  end_node            text,
  label               text,
  code                text,
  reason              text,
  context             text,
  page_url            text,
  entry_url           text,
  referrer            text,
  utm_source          text,
  utm_medium          text,
  utm_campaign        text,
  utm_content         text,
  utm_term            text,
  fbclid              text,
  gclid               text,
  fbc                 text,
  fbp                 text,
  embed_origin        text,
  -- O mesmo id vai no Lead do pixel e no do CAPI, e vira o event_id do cadastro.
  event_id            text not null default (gen_random_uuid())::text,
  capture_id          uuid,
  fields              jsonb,
  whatsapp_clicked_at timestamptz,
  pixel_fired_at      timestamptz,
  lead_capi_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  ended_at            timestamptz,
  constraint chat_sessions_tenant_event_unique unique (tenant_id, event_id),
  constraint chat_sessions_flow_fk foreign key (tenant_id, flow_id)
    references public.chat_flows (tenant_id, id) on delete cascade,
  constraint chat_sessions_capture_fk foreign key (capture_id)
    references public.site_captures (id) on delete set null,
  constraint chat_sessions_status_valido check (status in ('aberta', 'qualificado', 'desqualificado')),
  -- Dado pessoal de quem não passou não tem onde ficar.
  constraint chat_sessions_fields_so_qualificado check (fields is null or status = 'qualificado'),
  constraint chat_sessions_capture_so_qualificado check (capture_id is null or status = 'qualificado'),
  constraint chat_sessions_versao_positiva check (flow_version >= 1),
  constraint chat_sessions_answers_objeto check (jsonb_typeof(answers) = 'object'),
  constraint chat_sessions_fields_objeto check (fields is null or jsonb_typeof(fields) = 'object'),
  constraint chat_sessions_context_tamanho check (context is null or char_length(context) <= 120)
);

comment on table public.chat_sessions is
  'Chat do site: uma linha por conversa iniciada (respostas de toque, origem do anúncio, resultado). Sem telefone; nome e texto livre (fields) só em sessão qualificada. Nunca guarda IP nem user-agent. Escrita só do servidor.';

create index if not exists chat_sessions_flow_created_idx
  on public.chat_sessions (tenant_id, flow_id, created_at desc);
create index if not exists chat_sessions_flow_status_idx
  on public.chat_sessions (tenant_id, flow_id, status, created_at desc);
-- Lado filho da FK: apagar um cadastro não varre as conversas.
create index if not exists chat_sessions_capture_idx
  on public.chat_sessions (capture_id) where capture_id is not null;

-- 4) O cadastro sabe de onde veio. source = 'chat' só pelo chat_concluir; o resto continua 'site'.
--    email_hash = sha256 do e-mail em minúsculas (formato do `em` do Meta); o texto do e-mail não é guardado.
alter table public.site_captures
  add column if not exists source text not null default 'site',
  add column if not exists chat_session_id uuid,
  add column if not exists email_hash text;

-- add constraint não tem "if not exists": guarda por nome.
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.site_captures'::regclass and conname = 'site_captures_source_valido') then
    alter table public.site_captures
      add constraint site_captures_source_valido check (source in ('site', 'chat'));
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.site_captures'::regclass and conname = 'site_captures_email_hash_formato') then
    alter table public.site_captures
      add constraint site_captures_email_hash_formato check (email_hash ~ '^[0-9a-f]{64}$');
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.site_captures'::regclass and conname = 'site_captures_chat_session_fk') then
    alter table public.site_captures
      add constraint site_captures_chat_session_fk foreign key (chat_session_id)
        references public.chat_sessions (id) on delete set null;
  end if;
end
$$;

comment on column public.site_captures.source is
  'De onde veio o cadastro: site (POST /api/integracoes/cadastro) ou chat (public.chat_concluir).';
comment on column public.site_captures.email_hash is
  'sha256 do e-mail em minúsculas, quando o roteiro do chat pede e-mail. O texto do e-mail não é guardado.';

-- Lado filho da FK: apagar um chat (e as conversas dele) não varre os cadastros.
create index if not exists site_captures_chat_session_idx
  on public.site_captures (chat_session_id) where chat_session_id is not null;

-- 5) RLS e privilégios. Leitura para membro da loja; escrita só do servidor. O event trigger
--    ensure_anon_revoked já tira anon e a escrita de authenticated em tabela nova; explícito para não
--    depender dele estar aplicado no banco.
alter table public.chat_flows enable row level security;
alter table public.chat_flow_versions enable row level security;
alter table public.chat_sessions enable row level security;

drop policy if exists "chat_flows_tenant_read" on public.chat_flows;
create policy "chat_flows_tenant_read" on public.chat_flows
  for select to authenticated using (app.has_membership(tenant_id));

drop policy if exists "chat_flow_versions_tenant_read" on public.chat_flow_versions;
create policy "chat_flow_versions_tenant_read" on public.chat_flow_versions
  for select to authenticated using (app.has_membership(tenant_id));

drop policy if exists "chat_sessions_tenant_read" on public.chat_sessions;
create policy "chat_sessions_tenant_read" on public.chat_sessions
  for select to authenticated using (app.has_membership(tenant_id));

revoke all on public.chat_flows, public.chat_flow_versions, public.chat_sessions
  from public, anon, authenticated;
grant select on public.chat_flows, public.chat_flow_versions, public.chat_sessions to authenticated;
grant select, insert, update, delete on public.chat_flows, public.chat_flow_versions, public.chat_sessions
  to service_role;

-- 6) Liberação por loja, como instagram_enabled e rastreio_enabled. Quem liga é o admin.
alter table public.tenant_settings
  add column if not exists chat_enabled boolean not null default false;

comment on column public.tenant_settings.chat_enabled is
  'Chat do site liberado para a loja (admin na fase 1). Só o servidor muda (tenant_settings_guard_chat_flag).';

-- Trava com a forma das de instagram_enabled (20261003120000) e recuperar/rastreio (20261030120000): cada
-- liberação tem a própria função e o próprio trigger. authenticated já não escreve em tenant_settings
-- (20261004120000), mas um grant por coluna no futuro destravaria a liberação pelo PATCH do PostgREST.
create or replace function public.tenant_settings_guard_chat_flag()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.chat_enabled is true then
        raise exception 'chat_enabled so pode ser alterado pelo servidor' using errcode = '42501';
      end if;
    elsif new.chat_enabled is distinct from old.chat_enabled then
      raise exception 'chat_enabled so pode ser alterado pelo servidor' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.tenant_settings_guard_chat_flag() from public, anon, authenticated;

drop trigger if exists tenant_settings_guard_chat_flag on public.tenant_settings;
create trigger tenant_settings_guard_chat_flag
  before insert or update on public.tenant_settings
  for each row execute function public.tenant_settings_guard_chat_flag();

-- 7) Publicar. Trava a linha do chat (com a loja), grava a versão seguinte e aponta o chat para ela. Duas
--    publicações ao mesmo tempo viram duas versões em sequência: a segunda espera a trava e lê o número novo.
--    Chat inexistente ou de outra loja: 'chat_nao_encontrado'.
create or replace function public.chat_publicar(p_tenant uuid, p_flow uuid, p_roteiro jsonb, p_por uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_versao integer;
begin
  select coalesce(f.published_version, 0) + 1 into v_versao
    from public.chat_flows f
   where f.tenant_id = p_tenant and f.id = p_flow
     for update;
  if not found then
    raise exception 'chat_nao_encontrado';
  end if;

  insert into public.chat_flow_versions (flow_id, version, tenant_id, flow, published_by)
  values (p_flow, v_versao, p_tenant, p_roteiro, p_por);

  update public.chat_flows f
     set draft = p_roteiro,
         published_version = v_versao,
         status = 'published',
         rev = f.rev + 1,
         updated_at = now()
   where f.tenant_id = p_tenant and f.id = p_flow;

  return v_versao;
end;
$$;

comment on function public.chat_publicar(uuid, uuid, jsonb, uuid) is
  'Chat do site: grava a próxima versão do roteiro e publica o chat, sob trava de linha. Só service_role; a rota passa o tenant da sessão do painel.';

revoke all on function public.chat_publicar(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.chat_publicar(uuid, uuid, jsonb, uuid) to service_role;
