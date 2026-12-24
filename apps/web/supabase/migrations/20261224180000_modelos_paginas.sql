-- 2026-12-24 — Jornada, M1: banco dos modelos de página (contrato em "Banco" e "Endereço" de
-- docs/superpowers/plans/2026-12-23-jornada-entrega-2-modelos.md).
--
-- O site da loja feito com modelos: os dados da loja (site_settings), as páginas com rascunho e publicado
-- (site_pages), as 20 últimas versões de cada uma (site_page_versions) e os endereços antigos (site_redirects).
-- Mais as etiquetas do cadastro (site_captures.tags). Nasce desligado: tenant_settings.site_enabled = false.
-- landing_pages não muda.
--
-- Quem grava é o servidor (service_role), com o tenant explícito. RLS ligado e uma policy só de leitura por tabela.
-- Só acrescenta: não apaga nem reescreve dado. Idempotente: o job pode morrer entre aplicar e registrar. O gate de
-- drift não vê RLS, policy, ACL, CHECK, índice, gatilho nem corpo de função: conferir com
-- infra/tests/jornada-modelos-check.sql.

-- 1) Dados da loja, uma vez só para todas as páginas. slug é o <loja> de /s/<loja>/<caminho>.
create table if not exists public.site_settings (
  tenant_id  uuid primary key references public.organizations(id) on delete cascade,
  slug       text not null,
  brand      jsonb not null default '{}'::jsonb,
  menu       jsonb not null default '[]'::jsonb,
  tracking   jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint site_settings_slug_key unique (slug),
  constraint site_settings_slug_formato
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 40),
  constraint site_settings_brand_objeto check (jsonb_typeof(brand) = 'object'),
  constraint site_settings_menu_limite check (
    case when jsonb_typeof(menu) = 'array' then jsonb_array_length(menu) <= 8 else false end),
  -- Só o id público do Pixel e do GA4. Um token colado aqui não entra: a página pública lê esta coluna.
  constraint site_settings_tracking_so_id check (
    case when jsonb_typeof(tracking) = 'object' then
      tracking - 'pixel' - 'ga4' = '{}'::jsonb
      and (coalesce(jsonb_typeof(tracking -> 'pixel'), 'null') = 'null'
           or (jsonb_typeof(tracking -> 'pixel') = 'string' and tracking ->> 'pixel' ~ '^[0-9]{5,20}$'))
      and (coalesce(jsonb_typeof(tracking -> 'ga4'), 'null') = 'null'
           or (jsonb_typeof(tracking -> 'ga4') = 'string' and tracking ->> 'ga4' ~ '^G-[A-Z0-9]{4,28}$'))
    else false end)
);
comment on table public.site_settings is
  'Site da loja: endereço (slug), marca, menu e ids públicos de Pixel e GA4, uma vez só para todas as páginas. Nunca guarda token.';

-- 2) Páginas. draft e hidden são o rascunho; published é a foto do que está no ar, no formato
--    { conteudo, escondidas, versao_do_modelo }. seo, path e name valem ao salvar. rev é a trava otimista do painel.
create table if not exists public.site_pages (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.organizations(id) on delete cascade,
  path              text not null,
  name              text not null,
  model             text not null,
  model_version     integer not null,
  draft             jsonb not null default '{}'::jsonb,
  published         jsonb,
  published_version integer,
  published_at      timestamptz,
  status            text not null default 'rascunho',
  hidden            text[] not null default '{}',
  confirmed         text[] not null default '{}',
  seo               jsonb not null default '{}'::jsonb,
  rev               integer not null default 1,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint site_pages_tenant_path_key unique (tenant_id, path),
  -- Alvo da FK composta de site_page_versions.
  constraint site_pages_tenant_id_id_key unique (tenant_id, id),
  constraint site_pages_path_formato
    check (path ~ '^/([a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*)?$' and char_length(path) <= 120),
  -- Endereços que já são de outra coisa no domínio da loja ou no da Girumo. /r-de-roupa pode.
  constraint site_pages_path_reservado
    check (path !~ '^/(api|s|r|c|p|j|bio|chat|rastreio|painel|login|fonts)(/|$)'),
  constraint site_pages_nome_tamanho check (char_length(name) between 1 and 80),
  constraint site_pages_model_formato check (model ~ '^[a-z]+(-[a-z]+)*$' and char_length(model) <= 40),
  constraint site_pages_model_version_positiva check (model_version >= 1),
  constraint site_pages_draft_objeto check (jsonb_typeof(draft) = 'object'),
  constraint site_pages_published_objeto check (jsonb_typeof(published) = 'object'),
  constraint site_pages_seo_objeto check (jsonb_typeof(seo) = 'object'),
  constraint site_pages_status_valido check (status in ('rascunho', 'no_ar', 'pausada')),
  constraint site_pages_publicada_tem_versao check (
    status not in ('no_ar', 'pausada')
    or (published is not null and published_version is not null and published_at is not null)),
  constraint site_pages_versao_positiva check (published_version >= 1),
  constraint site_pages_rev_positivo check (rev >= 1)
);
comment on table public.site_pages is
  'Site da loja: uma linha por página feita com modelo. draft/hidden são o rascunho; published é o que está no ar. Publicar só por public.site_publish.';

-- 3) Versões publicadas: as 20 últimas de cada página.
create table if not exists public.site_page_versions (
  page_id       uuid not null,
  version       integer not null,
  tenant_id     uuid not null references public.organizations(id) on delete cascade,
  content       jsonb not null,
  model_version integer not null,
  published_by  uuid,
  published_at  timestamptz not null default now(),
  constraint site_page_versions_pkey primary key (page_id, version),
  constraint site_page_versions_page_fk foreign key (tenant_id, page_id)
    references public.site_pages (tenant_id, id) on delete cascade,
  constraint site_page_versions_versao_positiva check (version >= 1),
  constraint site_page_versions_content_objeto check (jsonb_typeof(content) = 'object')
);
comment on table public.site_page_versions is
  'Site da loja: o que foi publicado, uma linha por versão, no mesmo formato de site_pages.published. Gravada por public.site_publish, que guarda as 20 últimas.';

-- 4) Endereços antigos. from_path pode ser de um site velho (maiúscula, .html); to_path é sempre uma página da loja.
create table if not exists public.site_redirects (
  tenant_id  uuid not null references public.organizations(id) on delete cascade,
  from_path  text not null,
  to_path    text not null,
  created_at timestamptz not null default now(),
  constraint site_redirects_pkey primary key (tenant_id, from_path),
  constraint site_redirects_from_formato
    check (from_path ~ '^/([^/?#\\[:space:][:cntrl:]][^?#\\[:space:][:cntrl:]]*)?$' and char_length(from_path) <= 300),
  -- Só caminho com letra minúscula, número, hífen e barra simples: não sai da loja nem quebra o cabeçalho.
  constraint site_redirects_to_formato
    check (to_path ~ '^/([a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*)?$' and char_length(to_path) <= 120),
  constraint site_redirects_to_reservado
    check (to_path !~ '^/(api|s|r|c|p|j|bio|chat|rastreio|painel|login|fonts)(/|$)'),
  constraint site_redirects_outro_caminho check (from_path <> to_path)
);
comment on table public.site_redirects is
  'Site da loja: endereço antigo → página de agora (301). Até 500 por loja, sem círculo (public.site_redirects_guard).';

-- Teto e círculo. A trava consultiva por loja põe em fila quem grava ao mesmo tempo: sem ela, dois comandos fechariam
-- um círculo, ou passariam do teto, sem se ver. Gravar por upsert (insert … on conflict), que pega a trava antes da linha.
create or replace function public.site_redirects_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('site_redirects:' || new.tenant_id::text, 0));

  -- A linha de mesma origem e a linha antiga ficam de fora: no upsert e no update são elas que estão sendo trocadas.
  if (select count(*) from public.site_redirects r
       where r.tenant_id = new.tenant_id and r.from_path <> new.from_path
         and (tg_op = 'INSERT' or (r.tenant_id, r.from_path) is distinct from (old.tenant_id, old.from_path))) >= 500 then
    raise exception 'limite_de_redirecionamentos';
  end if;

  if exists (
    with recursive trilha as (
      select new.to_path as caminho
      union
      select r.to_path
        from trilha t
        join public.site_redirects r on r.tenant_id = new.tenant_id and r.from_path = t.caminho
       where r.from_path <> new.from_path
         and (tg_op = 'INSERT' or (r.tenant_id, r.from_path) is distinct from (old.tenant_id, old.from_path))
    )
    select 1 from trilha where caminho = new.from_path
  ) and new.from_path <> new.to_path then
    raise exception 'redirecionamento_em_circulo';
  end if;
  return new;
end;
$$;
revoke all on function public.site_redirects_guard() from public, anon, authenticated;
grant execute on function public.site_redirects_guard() to service_role;

drop trigger if exists site_redirects_guard on public.site_redirects;
create trigger site_redirects_guard
  before insert or update on public.site_redirects
  for each row execute function public.site_redirects_guard();

-- 5) Etiquetas do cadastro (as respostas do quiz): até 12, de 1 a 40 caracteres. O CHECK não percorre lista, então
--    junta com um separador e confere que ninguém trouxe o separador (nem um nulo) dentro.
alter table public.site_captures
  add column if not exists tags text[] not null default '{}';
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.site_captures'::regclass and conname = 'site_captures_tags_limite') then
    alter table public.site_captures add constraint site_captures_tags_limite check (
      cardinality(tags) = 0
      or (cardinality(tags) <= 12
          and array_to_string(tags, chr(31)) ~ '^[^\x1f]{1,40}(\x1f[^\x1f]{1,40})*$'
          and cardinality(string_to_array(array_to_string(tags, chr(31)), chr(31))) = cardinality(tags)));
  end if;
end
$$;
comment on column public.site_captures.tags is
  'Etiquetas do cadastro (respostas do quiz): até 12, de 1 a 40 caracteres.';

-- 6) RLS e privilégios. Explícito, sem depender dos event triggers ensure_rls e ensure_anon_revoked.
do $$
declare
  v_t text;
begin
  foreach v_t in array array['site_settings', 'site_pages', 'site_page_versions', 'site_redirects'] loop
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

-- 7) Liberação por loja, com a mesma trava de chat_enabled e journey_enabled.
alter table public.tenant_settings
  add column if not exists site_enabled boolean not null default false;
comment on column public.tenant_settings.site_enabled is
  'Páginas prontas (modelos) liberadas para a loja (admin). Só o servidor muda (tenant_settings_guard_site_flag).';

create or replace function public.tenant_settings_guard_site_flag()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.site_enabled is true then
        raise exception 'site_enabled so pode ser alterado pelo servidor' using errcode = '42501';
      end if;
    elsif new.site_enabled is distinct from old.site_enabled then
      raise exception 'site_enabled so pode ser alterado pelo servidor' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.tenant_settings_guard_site_flag() from public, anon, authenticated;
grant execute on function public.tenant_settings_guard_site_flag() to service_role;

drop trigger if exists tenant_settings_guard_site_flag on public.tenant_settings;
create trigger tenant_settings_guard_site_flag
  before insert or update on public.tenant_settings
  for each row execute function public.tenant_settings_guard_site_flag();

-- 8) Publicar: o rascunho salvo vira a próxima versão e vai para o ar, numa transação. O rev é conferido sob a trava
--    da linha: se alguém salvou depois que a tela leu, levanta 'versao' e não grava nada. O que falta para publicar
--    (foto de exemplo, promessa) e a liberação da loja são da rota. "for no key update": site_page_versions aponta para
--    a página por FK, e "for update" disputaria com a conferência dela.
create or replace function public.site_publish(p_tenant uuid, p_page uuid, p_rev integer, p_por uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_pagina public.site_pages;
  v_versao integer;
  v_foto   jsonb;
begin
  select p.* into v_pagina
    from public.site_pages p
   where p.tenant_id = p_tenant and p.id = p_page
     for no key update;
  if not found then
    raise exception 'pagina_nao_encontrada';
  end if;
  if v_pagina.rev is distinct from p_rev then
    raise exception 'versao';
  end if;

  v_versao := coalesce(v_pagina.published_version, 0) + 1;
  v_foto := jsonb_build_object('conteudo', v_pagina.draft, 'escondidas', to_jsonb(v_pagina.hidden),
                               'versao_do_modelo', v_pagina.model_version);

  insert into public.site_page_versions (page_id, version, tenant_id, content, model_version, published_by)
  values (p_page, v_versao, p_tenant, v_foto, v_pagina.model_version, p_por);

  delete from public.site_page_versions v
   where v.tenant_id = p_tenant and v.page_id = p_page and v.version <= v_versao - 20;

  update public.site_pages p
     set published = v_foto,
         published_version = v_versao,
         published_at = now(),
         status = 'no_ar',
         rev = p.rev + 1,
         updated_at = now()
   where p.tenant_id = p_tenant and p.id = p_page;

  return v_versao;
end;
$$;
comment on function public.site_publish(uuid, uuid, integer, uuid) is
  'Site da loja: publica o rascunho da página sob trava de linha e guarda as 20 últimas versões. rev diferente do salvo levanta "versao" sem gravar. Só service_role; a rota passa o tenant da sessão do painel.';
revoke all on function public.site_publish(uuid, uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.site_publish(uuid, uuid, integer, uuid) to service_role;
