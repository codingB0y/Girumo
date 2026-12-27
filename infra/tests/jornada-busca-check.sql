-- Conferência do G3 da Jornada (migração 20261225100000_busca_de_graca.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-busca-check.sql
--
-- Tudo o que escreve fica entre begin e rollback, em duas lojas falsas (ids 63c70000-…). Cada bloco levanta
-- 'FALHOU: …' e o script para ali. Dado inventado. Sem erro, a última linha traz `r` = 'ok'.

begin;

-- 1) RLS ligado, nenhuma policy, nada para anon e authenticated; funções só do service_role.
do $$
declare
  v_t text;
  v_ruins text;
begin
  foreach v_t in array array['public.organic_host_owners', 'public.organic_properties'] loop
  if to_regclass(v_t) is null then raise exception 'FALHOU: tabela % ausente', v_t; end if;
  if (select c.relrowsecurity from pg_class c where c.oid = to_regclass(v_t)) is not true then raise exception 'FALHOU: RLS desligado'; end if;
  if exists (select 1 from pg_policy p where p.polrelid = to_regclass(v_t)) then raise exception 'FALHOU: tem policy'; end if;
  if has_table_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     or has_table_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     or has_any_column_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,REFERENCES')
     or has_any_column_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,REFERENCES') then
    raise exception 'FALHOU: anon ou authenticated com privilégio em %', v_t;
  end if;
  end loop;
  select string_agg(x.f, ', ') into v_ruins from unnest(array[
    'journey_search_check(uuid, text)', 'journey_search_claim(uuid, text, text)', 'journey_search_save(uuid, text, date, jsonb)']) as x(f)
   where to_regprocedure('public.' || x.f) is null;
  if v_ruins is not null then raise exception 'FALHOU: funções ausentes: %', v_ruins; end if;
  select string_agg(p.oid::regprocedure::text, ', ') into v_ruins from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('journey_search_check', 'journey_search_claim', 'journey_search_save', 'journey_clean')
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
          or not has_function_privilege('service_role', p.oid, 'execute')
          or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)
          or (p.proconfig @> array['search_path=""']) is not true);
  if v_ruins is not null then raise exception 'FALHOU: privilégio ou search_path em %', v_ruins; end if;
end $$;

-- 2) Cenário.
insert into public.organizations (id, tenant_id, name, slug) values
  ('63c70000-0000-4000-8000-00000000000a', '63c70000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-busca-63c7-a'),
  ('63c70000-0000-4000-8000-00000000000b', '63c70000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-busca-63c7-b');
create function pg_temp.ta() returns uuid language sql immutable as $$ select '63c70000-0000-4000-8000-00000000000a'::uuid $$;
create function pg_temp.tb() returns uuid language sql immutable as $$ select '63c70000-0000-4000-8000-00000000000b'::uuid $$;
create function pg_temp.igual(o_que text, veio anyelement, esperado anyelement) returns void language plpgsql as $$
begin
  if veio is distinct from esperado then raise exception 'FALHOU: %: veio %, esperado %', o_que, veio, esperado; end if;
end $$;
create function pg_temp.visita(t uuid, v uuid, host text, origem text, chave text) returns void language sql as $$
  insert into public.journey_visitors (id, tenant_id, visitor_key) values (v, t, rpad(chave, 26, 'a')) on conflict do nothing;
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, started_at, last_at, origin, surface, kind, channel, landing_host, landing_path)
  values (t, v, rpad(chave, 26, 'b'), now(), now(), origem, 'site', 'direto', 'Direto', host, '/') $$;
create function pg_temp.sites(t uuid, hosts text[]) returns void language sql as $$
  insert into public.journey_sites (tenant_id, site_key, allowed_domains)
  values (t, 'gs_63c7' || right(t::text, 12), hosts)
  on conflict (tenant_id) do update set allowed_domains = excluded.allowed_domains $$;
create function pg_temp.linha(pagina text, consulta text, cliques int) returns jsonb language sql as
  $$ select jsonb_build_object('pagina', pagina, 'consulta', consulta, 'impressoes', cliques * 10, 'cliques', cliques, 'posicao', 3.5) $$;

-- 3) Sem o site declarado, sem a etiqueta, com a etiqueta.
do $$
begin
  perform pg_temp.igual('sem site', public.journey_search_claim(pg_temp.ta(), 'sc-domain:loja-63c7.com.br', 'loja-63c7.com.br'), 'sem_site');
  perform pg_temp.sites(pg_temp.ta(), array['www.loja-63c7.com.br']);
  perform pg_temp.visita(pg_temp.ta(), '63c70000-0000-4000-8000-0000000000a1', 'www.loja-63c7.com.br', 'servidor', 'k1');
  perform pg_temp.igual('visita do servidor não vale', public.journey_search_check(pg_temp.ta(), 'loja-63c7.com.br'), 'sem_visita');
  perform pg_temp.visita(pg_temp.ta(), '63c70000-0000-4000-8000-0000000000a1', 'www.loja-63c7.com.br', 'etiqueta', 'k2');
  perform pg_temp.igual('com a etiqueta', public.journey_search_claim(pg_temp.ta(), 'sc-domain:loja-63c7.com.br', 'loja-63c7.com.br'), 'ok');
  begin
    perform public.journey_search_claim(pg_temp.ta(), 'sc-domain:outra-63c7.com.br', 'loja-63c7.com.br');
    raise exception 'FALHOU: propriedade de outro endereço foi aceita';
  exception when check_violation then null;
  end;
end $$;

-- 4) A loja B não alcança o endereço da A, nem acima, nem abaixo, por mais que declare e meça.
do $$
declare
  v_h text;
begin
  foreach v_h in array array['loja-63c7.com.br', 'blog.loja-63c7.com.br'] loop
    perform pg_temp.sites(pg_temp.tb(), array[v_h]);
    perform pg_temp.visita(pg_temp.tb(), '63c70000-0000-4000-8000-0000000000b1', v_h, 'etiqueta', 'b' || length(v_h));
    perform pg_temp.igual('B em ' || v_h, public.journey_search_claim(pg_temp.tb(), 'sc-domain:' || v_h, v_h), 'outra_loja');
  end loop;
  -- A tirou o endereço dos sites: a ligação gravada continua segurando.
  perform pg_temp.sites(pg_temp.ta(), '{}');
  perform pg_temp.sites(pg_temp.tb(), array['loja-63c7.com.br']);
  perform pg_temp.visita(pg_temp.tb(), '63c70000-0000-4000-8000-0000000000b1', 'loja-63c7.com.br', 'etiqueta', 'bz');
  perform pg_temp.igual('a ligação da A segura', public.journey_search_claim(pg_temp.tb(), 'sc-domain:loja-63c7.com.br', 'loja-63c7.com.br'), 'outra_loja');
  begin
    perform public.journey_search_save(pg_temp.ta(), 'sc-domain:loja-63c7.com.br', '2026-12-20', '[]');
    raise exception 'FALHOU: gravou com o endereço fora dos sites';
  exception when invalid_parameter_value then null;
  end;
  perform pg_temp.sites(pg_temp.ta(), array['loja-63c7.com.br']);
  -- A visita de B é em endereço acima do de outra: B declara o pai de um endereço da A.
  perform pg_temp.sites(pg_temp.ta(), array['loja-63c7.com.br', 'sub.pai-63c7.com.br']);
  perform pg_temp.sites(pg_temp.tb(), array['pai-63c7.com.br']);
  perform pg_temp.visita(pg_temp.tb(), '63c70000-0000-4000-8000-0000000000b1', 'pai-63c7.com.br', 'etiqueta', 'bp');
  perform pg_temp.igual('o pai de um endereço alheio', public.journey_search_check(pg_temp.tb(), 'pai-63c7.com.br'), 'outra_loja');
  perform pg_temp.igual('nada ficou com B', (select count(*) from public.organic_properties where tenant_id = pg_temp.tb()), 0::bigint);
end $$;

-- 5) Trocar o dia inteiro; propriedade velha não grava; trocar de endereço apaga a busca antiga.
do $$
begin
  perform public.journey_search_save(pg_temp.ta(), 'sc-domain:loja-63c7.com.br', '2026-12-20',
    jsonb_build_array(pg_temp.linha('loja-63c7.com.br/', 'vestido', 3), pg_temp.linha('loja-63c7.com.br/', '', 2)));
  perform public.journey_search_save(pg_temp.ta(), 'sc-domain:loja-63c7.com.br', '2026-12-20',
    jsonb_build_array(pg_temp.linha('loja-63c7.com.br/', 'saia', 1)));
  perform pg_temp.igual('o dia é trocado inteiro', (select array_agg(query) from public.organic_queries_daily where tenant_id = pg_temp.ta()), array['saia']);
  begin
    perform public.journey_search_save(pg_temp.ta(), 'https://loja-63c7.com.br/', '2026-12-21', '[]');
    raise exception 'FALHOU: gravou com propriedade que a loja não tem';
  exception when invalid_parameter_value then null;
  end;
  perform public.journey_search_claim(pg_temp.ta(), 'https://www.loja-63c7.com.br/', 'loja-63c7.com.br');
  perform pg_temp.igual('mesmo endereço mantém a busca', (select count(*) from public.organic_queries_daily where tenant_id = pg_temp.ta()), 1::bigint);
  perform pg_temp.visita(pg_temp.ta(), '63c70000-0000-4000-8000-0000000000a1', 'sub.pai-63c7.com.br', 'etiqueta', 'k4');
  perform pg_temp.sites(pg_temp.tb(), '{}');
  perform pg_temp.igual('outro endereço', public.journey_search_claim(pg_temp.ta(), 'sc-domain:sub.pai-63c7.com.br', 'sub.pai-63c7.com.br'), 'ok');
  perform pg_temp.igual('a busca do endereço antigo sai', (select count(*) from public.organic_queries_daily where tenant_id = pg_temp.ta()), 0::bigint);
end $$;

-- 5b) Endereço solto não fica livre: A trocou de site, depois A foi apagada, e B não liga o antigo nem o novo.
do $$
begin
  perform pg_temp.sites(pg_temp.ta(), array['sub.pai-63c7.com.br']);
  perform pg_temp.sites(pg_temp.tb(), array['loja-63c7.com.br']);
  perform pg_temp.igual('o antigo de A', public.journey_search_check(pg_temp.tb(), 'loja-63c7.com.br'), 'outra_loja');
  insert into public.organizations (id, tenant_id, name, slug) values
    ('63c70000-0000-4000-8000-00000000000c', '63c70000-0000-4000-8000-00000000000c', 'Loja Exemplo C', 'check-busca-63c7-c');
  perform pg_temp.sites('63c70000-0000-4000-8000-00000000000c', array['saiu-63c7.com.br']);
  perform pg_temp.visita('63c70000-0000-4000-8000-00000000000c', '63c70000-0000-4000-8000-0000000000c1', 'saiu-63c7.com.br', 'etiqueta', 'c1');
  perform pg_temp.igual('C liga', public.journey_search_claim('63c70000-0000-4000-8000-00000000000c', 'sc-domain:saiu-63c7.com.br', 'saiu-63c7.com.br'), 'ok');
  delete from public.organizations where id = '63c70000-0000-4000-8000-00000000000c';
  perform pg_temp.sites(pg_temp.tb(), array['saiu-63c7.com.br']);
  perform pg_temp.igual('o de uma loja apagada', public.journey_search_check(pg_temp.tb(), 'saiu-63c7.com.br'), 'outra_loja');
end $$;

-- 5c) Sufixo ou plataforma na lista de outra loja não bloqueia ninguém.
do $$
begin
  perform pg_temp.sites(pg_temp.tb(), array['www.br', 'com.br', 'myshopify.com']);
  perform pg_temp.sites(pg_temp.ta(), array['nova-63c7.com.br', 'loja-63c7.myshopify.com']);
  perform pg_temp.visita(pg_temp.ta(), '63c70000-0000-4000-8000-0000000000a1', 'nova-63c7.com.br', 'etiqueta', 'k5');
  perform pg_temp.visita(pg_temp.ta(), '63c70000-0000-4000-8000-0000000000a1', 'loja-63c7.myshopify.com', 'etiqueta', 'k6');
  perform pg_temp.igual('sufixo alheio não bloqueia', public.journey_search_check(pg_temp.ta(), 'nova-63c7.com.br'), 'ok');
  perform pg_temp.igual('plataforma alheia não bloqueia', public.journey_search_check(pg_temp.ta(), 'loja-63c7.myshopify.com'), 'ok');
end $$;

-- 6) A faxina apaga a busca com mais de 16 meses (e só ela) e a conversão vencida.
do $$
declare
  v_r jsonb;
begin
  insert into public.organic_queries_daily (tenant_id, day, page, query, clicks)
  select pg_temp.ta(), d, 'loja-63c7.com.br/', 'vestido', 1 from unnest(array[
    (current_date - interval '17 months')::date, (current_date - interval '15 months')::date]) as d;
  -- A mesma chamada faz a faxina das conversões (C2a).
  insert into public.conversion_outbox (tenant_id, event, platform, event_key, dest_ref, occurred_at, status)
  values (pg_temp.ta(), 'venda', 'meta', 'velha-63c7', 'pixel-de-teste', now() - interval '500 days', 'enviado');
  v_r := public.journey_clean(90, 400, 100000);
  if (coalesce((v_r ->> 'buscas')::int, 0) < 1) is not false then raise exception 'FALHOU: a faxina não contou a busca: %', v_r; end if;
  if (coalesce((v_r ->> 'conversoes')::int, 0) < 1) is not false then raise exception 'FALHOU: a faxina não apagou a conversão: %', v_r; end if;
  perform pg_temp.igual('ficou a de 15 meses', (select count(*) from public.organic_queries_daily where tenant_id = pg_temp.ta()), 1::bigint);
end $$;

select 'ok' as r;
rollback;
