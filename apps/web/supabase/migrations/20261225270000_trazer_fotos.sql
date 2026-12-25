-- 2026-12-25: fila que traz para a biblioteca de mídia as fotos que estão no site da própria loja. Só o servidor
-- (service_role) escreve nela; o cron /api/cron/fotos a consome. Contrato em apps/web/system/jornada/F5-trazer-fotos.md.
--
-- Uma tabela e uma função, idempotente. RLS, ACL, CHECK e corpo: infra/tests/trazer-fotos-check.sql.

create table if not exists public.site_photo_imports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.organizations(id) on delete cascade,
  url text not null,
  kind text not null,
  -- Escolhido por quem põe na fila: o id público da mídia sai dele antes de a foto chegar.
  file_id uuid not null,
  ext text not null,
  status text not null default 'na_fila',
  tries integer not null default 0,
  error text,
  next_try_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  done_at timestamptz,
  constraint site_photo_imports_url_check check (url ~ '^https://' and length(url) <= 2048),
  constraint site_photo_imports_kind_check check (kind in ('lp-media', 'lp-logo')),
  constraint site_photo_imports_ext_check check (ext in ('jpg', 'png', 'webp')),
  constraint site_photo_imports_status_check check (status in ('na_fila', 'pronta', 'recusada')),
  constraint site_photo_imports_tries_check check (tries >= 0),
  -- Só um código curto: endereço e mensagem de erro nunca entram.
  constraint site_photo_imports_error_check check (error ~ '^[a-z0-9_]{1,40}$'),
  constraint site_photo_imports_arquivo_unique unique (tenant_id, file_id)
);

comment on table public.site_photo_imports is
  'Fila de fotos do site da própria loja a copiar para a biblioteca de mídia. Só service_role.';

create index if not exists site_photo_imports_na_fila
  on public.site_photo_imports (next_try_at, id) where status = 'na_fila';

-- Sem policy de propósito: nenhum caminho anon/authenticated lê a fila.
alter table public.site_photo_imports enable row level security;
revoke all on public.site_photo_imports from public, anon, authenticated;
grant select, insert, update, delete on public.site_photo_imports to service_role;

-- Reserva linhas para uma rodada. A reserva vale 10 minutos (next_try_at) e `tries` é a cerca: só quem segura aquele
-- número de tentativa grava o resultado.
create or replace function public.site_photo_claim(p_limite integer)
returns setof public.site_photo_imports
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- Quem segurava a linha morreu na quinta tentativa: ninguém mais a pegaria.
  update public.site_photo_imports m
     set status = 'recusada', error = coalesce(m.error, 'interrompida'), done_at = pg_catalog.now()
   where m.id in (
     select d.id from public.site_photo_imports d
      where d.status = 'na_fila' and d.tries >= 5 and d.next_try_at <= pg_catalog.now()
        for update skip locked
   );

  return query
  with pegas as (
    select q.id
      from public.site_photo_imports q
      -- A vez dentro da loja vem antes da data: uma fila longa, ou um site lento, não segura a foto das outras.
      join (
        select f.id, pg_catalog.row_number() over (partition by f.tenant_id order by f.next_try_at, f.id) as vez
          from public.site_photo_imports f
          join public.organizations o on o.id = f.tenant_id and o.status = 'active'
          join public.tenant_settings s on s.tenant_id = f.tenant_id and s.site_enabled is true
         where f.status = 'na_fila' and f.tries < 5 and f.next_try_at <= pg_catalog.now()
      ) v on v.id = q.id
     -- De novo aqui: é o que a trava confere na linha que outra rodada acabou de reservar.
     where q.status = 'na_fila' and q.tries < 5 and q.next_try_at <= pg_catalog.now()
     order by v.vez, q.next_try_at, q.id
     limit least(greatest(coalesce(p_limite, 0), 0), 50)
       for update of q skip locked
  )
  update public.site_photo_imports u
     set tries = u.tries + 1, next_try_at = pg_catalog.now() + interval '10 minutes'
    from pegas
   where u.id = pegas.id
  returning u.*;
end;
$$;

comment on function public.site_photo_claim(integer) is
  'Reserva por 10 minutos até p_limite (0 a 50) fotos da fila, só de loja ativa com o site ligado. Só service_role.';

revoke all on function public.site_photo_claim(integer) from public, anon, authenticated;
grant execute on function public.site_photo_claim(integer) to service_role;
