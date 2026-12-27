-- Conferência do M14a da Jornada (20261225020000_dominio_do_site.sql), nos DOIS bancos.
-- O que escreve fica entre begin e rollback, com duas lojas falsas (ids d0a10000-…) e domínios `.exemplo.com.br`.
-- Cada bloco levanta 'FALHOU: …' e o script para ali; sem erro, a última linha traz `r` = ok.
-- Existe porque o gate de drift não vê RLS, ACL, CHECK nem índice.

begin;

-- 1) Unicidade, índices, RLS e privilégio.
do $$
declare v text;
begin
  if exists (select 1 from pg_constraint where conrelid = 'public.custom_domains'::regclass and conname = 'custom_domains_tenant_unique') then
    raise exception 'FALHOU: a unicidade por loja ainda existe';
  end if;
  select pg_get_constraintdef(oid) into v from pg_constraint
    where conrelid = 'public.custom_domains'::regclass and conname = 'custom_domains_tenant_purpose_unique';
  if v is distinct from 'UNIQUE (tenant_id, purpose)' then raise exception 'FALHOU: unicidade (loja, uso): %', v; end if;
  if (select count(*) from pg_indexes where schemaname = 'public'
      and indexname in ('custom_domains_hostname_ativo', 'custom_domains_endereco_ativo') and indexdef like 'CREATE UNIQUE%') is distinct from 2 then
    raise exception 'FALHOU: índices de endereço ativo';
  end if;
  if (select relrowsecurity from pg_class where oid = 'public.custom_domains'::regclass) is not true then raise exception 'FALHOU: RLS'; end if;
  if (select string_agg(cmd || ' ' || qual, ';') from pg_policies where schemaname = 'public' and tablename = 'custom_domains')
     is distinct from 'SELECT app.has_membership(tenant_id)' then
    raise exception 'FALHOU: policies';
  end if;
  if has_table_privilege('anon', 'public.custom_domains', 'SELECT')
     or has_any_column_privilege('authenticated', 'public.custom_domains', 'INSERT')
     or has_any_column_privilege('authenticated', 'public.custom_domains', 'UPDATE')
     or has_table_privilege('authenticated', 'public.custom_domains', 'DELETE') then
    raise exception 'FALHOU: privilégio';
  end if;
end $$;

insert into public.organizations (id, tenant_id, name, slug) values
  ('d0a10000-0000-4000-8000-00000000000a', 'd0a10000-0000-4000-8000-00000000000a', 'Check domínio A', 'check-dominio-d0a1-a'),
  ('d0a10000-0000-4000-8000-00000000000b', 'd0a10000-0000-4000-8000-00000000000b', 'Check domínio B', 'check-dominio-d0a1-b');

create function pg_temp.recusa(p_sql text, p_regra text, p_nome text) returns void language plpgsql as $$
declare v text;
begin
  begin
    execute p_sql;
  exception when unique_violation or check_violation then
    get stacked diagnostics v = constraint_name;
    if v is distinct from p_regra then raise exception 'FALHOU: % recusado por %', p_nome, v; end if;
    return;
  end;
  raise exception 'FALHOU: % foi aceito', p_nome;
end $$;

-- 2) Sem dizer o uso é `links`; um de cada por loja.
insert into public.custom_domains (tenant_id, hostname, verification_token, status)
  values ('d0a10000-0000-4000-8000-00000000000a', 'links.loja-a.exemplo.com.br', 't', 'active');
insert into public.custom_domains (tenant_id, hostname, alias_hostname, verification_token, status, purpose)
  values ('d0a10000-0000-4000-8000-00000000000a', 'loja-a.exemplo.com.br', 'www.loja-a.exemplo.com.br', 't', 'active', 'site');
do $$ begin
  if (select purpose from public.custom_domains where hostname = 'links.loja-a.exemplo.com.br') is distinct from 'links' then
    raise exception 'FALHOU: o padrão não é links';
  end if;
end $$;
select pg_temp.recusa($q$insert into public.custom_domains (tenant_id, hostname, verification_token)
  values ('d0a10000-0000-4000-8000-00000000000a', 'outro.loja-a.exemplo.com.br', 't')$q$, 'custom_domains_tenant_purpose_unique', 'segundo de links');
select pg_temp.recusa($q$insert into public.custom_domains (tenant_id, hostname, alias_hostname, verification_token, purpose)
  values ('d0a10000-0000-4000-8000-00000000000a', 'x.exemplo.com.br', 'www.x.exemplo.com.br', 't', 'site')$q$, 'custom_domains_tenant_purpose_unique', 'segundo do site');

-- 3) O par tem de ser o par.
select pg_temp.recusa($q$insert into public.custom_domains (tenant_id, hostname, verification_token, purpose)
  values ('d0a10000-0000-4000-8000-00000000000b', 'b.exemplo.com.br', 't', 'site')$q$, 'custom_domains_alias_check', 'site sem par');
select pg_temp.recusa($q$insert into public.custom_domains (tenant_id, hostname, alias_hostname, verification_token, purpose)
  values ('d0a10000-0000-4000-8000-00000000000b', 'b.exemplo.com.br', 'loja-a.exemplo.com.br', 't', 'site')$q$, 'custom_domains_alias_check', 'par de outro endereço');
select pg_temp.recusa($q$insert into public.custom_domains (tenant_id, hostname, alias_hostname, verification_token, purpose)
  values ('d0a10000-0000-4000-8000-00000000000b', 'www.www.b.exemplo.com.br', 'www.b.exemplo.com.br', 't', 'site')$q$, 'custom_domains_alias_check', 'www em dobro');
select pg_temp.recusa($q$insert into public.custom_domains (tenant_id, hostname, alias_hostname, verification_token)
  values ('d0a10000-0000-4000-8000-00000000000b', 'b.exemplo.com.br', 'www.b.exemplo.com.br', 't')$q$, 'custom_domains_alias_check', 'links com par');
select pg_temp.recusa($q$insert into public.custom_domains (tenant_id, hostname, verification_token, purpose)
  values ('d0a10000-0000-4000-8000-00000000000b', 'b.exemplo.com.br', 't', 'blog')$q$, 'custom_domains_purpose_check', 'uso desconhecido');

-- 4) Endereço ativo na loja A: a B pode cadastrar (pendente), mas não ativa, nem pelo par, nem no outro uso.
insert into public.custom_domains (tenant_id, hostname, alias_hostname, verification_token, purpose)
  values ('d0a10000-0000-4000-8000-00000000000b', 'www.loja-a.exemplo.com.br', 'loja-a.exemplo.com.br', 't', 'site');
insert into public.custom_domains (tenant_id, hostname, verification_token)
  values ('d0a10000-0000-4000-8000-00000000000b', 'www.links.loja-a.exemplo.com.br', 't');
select pg_temp.recusa($q$update public.custom_domains set status = 'active'
  where tenant_id = 'd0a10000-0000-4000-8000-00000000000b' and purpose = 'site'$q$, 'custom_domains_endereco_ativo', 'par ativo em duas lojas');
select pg_temp.recusa($q$update public.custom_domains set status = 'active'
  where tenant_id = 'd0a10000-0000-4000-8000-00000000000b' and purpose = 'links'$q$, 'custom_domains_endereco_ativo', 'www do domínio de links de outra loja');

-- 5) O site da loja na frente (20261227060000_site_na_frente.sql): só no do site, e só endereço de página, com ou sem /*.
update public.custom_domains set front_paths = '{}' where hostname = 'loja-a.exemplo.com.br';
update public.custom_domains set front_paths = '{/,/*,/comprar,/comprar/*,/a-1/b-2,/a-1/b-2/*}' where hostname = 'loja-a.exemplo.com.br';
select pg_temp.recusa($q$update public.custom_domains set front_paths = '{}' where hostname = 'links.loja-a.exemplo.com.br'$q$,
  'custom_domains_front_paths_check', 'site na frente do domínio de links');
select pg_temp.recusa(format('update public.custom_domains set front_paths = %L where hostname = %L', v, 'loja-a.exemplo.com.br'),
  'custom_domains_front_paths_check', 'front_paths ' || v)
from unnest(array['{comprar}', '{/Comprar}', '{/comprar/}', '{//comprar}', '{/comprar*}', '{/*/comprar}', '{/comprar?a=1}', '{/a /b}', '{/a|/b}', '{/a,null}', '{""}',
                  '{https://x.com/a}', '{/a.html}', (select '{' || string_agg('/a' || n, ',') || '}' from generate_series(1, 101) n)]) v;

rollback;

select 'ok' as r;
