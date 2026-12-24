-- Jornada M14a: a loja pode ter dois domínios, o de links (o de hoje) e o do site.
--
-- Não apaga nem reescreve dado: as linhas que existem ganham `purpose = 'links'` pelo padrão da coluna. Idempotente.
-- Vai nos DOIS bancos pelo CI e muda deploy/supabase/schema-baseline.json (t|custom_domains).
-- RLS, privilégio, CHECK e índice: infra/tests/jornada-dominio-check.sql.

begin;

-- A tabela é lida a cada clique em link de anúncio: se a trava não vier logo, a migração desiste em vez de segurar a fila.
set local lock_timeout = '5s';

alter table public.custom_domains
  add column if not exists purpose text not null default 'links',
  add column if not exists alias_hostname text;

-- A unicidade nova entra ANTES de a velha sair, na mesma transação: em nenhum momento a tabela fica sem proteção.
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.custom_domains'::regclass and conname = 'custom_domains_tenant_purpose_unique') then
    alter table public.custom_domains add constraint custom_domains_tenant_purpose_unique unique (tenant_id, purpose);
  end if;
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.custom_domains'::regclass and conname = 'custom_domains_purpose_check') then
    alter table public.custom_domains add constraint custom_domains_purpose_check check (purpose in ('links', 'site'));
  end if;
  -- O par é sempre o mesmo endereço com ou sem `www.`, e só o domínio do site tem um.
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.custom_domains'::regclass and conname = 'custom_domains_alias_check') then
    alter table public.custom_domains add constraint custom_domains_alias_check check (
      case purpose
        when 'site' then alias_hostname is not null
          -- `www.www.x` escaparia do índice abaixo, que tira um `www.` só.
          and hostname !~ '^www\.www\.' and alias_hostname !~ '^www\.www\.'
          and (alias_hostname = 'www.' || hostname or hostname = 'www.' || alias_hostname)
        else alias_hostname is null
      end);
  end if;
end $$;

alter table public.custom_domains drop constraint if exists custom_domains_tenant_unique;

-- `loja.com.br` e `www.loja.com.br` são o mesmo endereço: ativo numa loja, ou num uso, não ativa em mais nenhum.
-- O índice `custom_domains_hostname_ativo` fica: é o da consulta "de quem é este host", que roda a cada clique.
create unique index if not exists custom_domains_endereco_ativo
  on public.custom_domains ((regexp_replace(hostname, '^www\.', ''))) where status = 'active';

comment on column public.custom_domains.purpose is
  'links = subdomínio dos links de campanha; site = domínio principal da loja. Um de cada por loja.';
comment on column public.custom_domains.alias_hostname is
  'Só no uso site: o par com ou sem www, que a Vercel redireciona (308) para hostname.';

commit;
