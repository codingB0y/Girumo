-- Conferência do W2 da Jornada (migração 20261225200000_jornada_conversa.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-conversa-check.sql
--
-- O drift não vê RLS, ACL, CHECK, índice, gatilho nem corpo de função. Tudo o que escreve fica entre begin e rollback, em lojas
-- falsas (ids 91b20000-…). Dado inventado. Sem erro, a última linha traz `r` = 'ok'. Os caminhos até a venda são provados em
-- apps/web/src/lib/jornada/conversa/conversa.integration.test.ts.

begin;

-- 1) RLS ligado sem policy, só service_role; nenhuma função aberta; os três gatilhos; os índices.
do $$
declare
  v_f text;
begin
  if (select count(*) from pg_class c where c.oid in ('public.journey_whatsapp_full'::regclass, 'public.journey_talk_blocks'::regclass) and c.relrowsecurity) is distinct from 2
     or exists (select 1 from pg_policy p where p.polrelid in ('public.journey_whatsapp_full'::regclass, 'public.journey_talk_blocks'::regclass)) then
    raise exception 'FALHOU: journey_whatsapp_full ou journey_talk_blocks sem RLS ou com policy';
  end if;
  foreach v_f in array array['anon', 'authenticated'] loop
    if has_table_privilege(v_f, 'public.journey_talk_blocks', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_table_privilege(v_f, 'public.journey_whatsapp_full', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege(v_f, 'public.journey_whatsapp_full', 'SELECT,INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: % com privilégio em journey_whatsapp_full', v_f;
    end if;
  end loop;
  foreach v_f in array array[
    'public.journey_whatsapp_cover(uuid,timestamptz)', 'public.journey_whatsapp_cover_number()', 'public.journey_whatsapp_cover_store()',
    'public.journey_talk_absorb(uuid,uuid,uuid)', 'public.journey_talk_hash(uuid,text)', 'public.journey_forget(uuid,uuid)', 'public.journey_talk_hit(uuid,text,text,text,timestamptz)',
    'public.journey_talk_link(uuid,text,timestamptz,text,jsonb,text,text,text)', 'public.journey_rel_talks(uuid,timestamptz,timestamptz)',
    'public.journey_rel_cone(uuid,timestamptz,timestamptz,text[],text[],text)', 'public.journey_report(uuid,date,date,text,text[],text,text)',
    'public.journey_people_page(uuid,date,date,text,text[],text,text,text,integer)', 'public.journey_person(uuid,uuid)',
    'public.conversion_collect(uuid,timestamptz,text[],boolean,uuid,integer)', 'public.audience_page(uuid,uuid,text,text,integer)'] loop
    if to_regprocedure(v_f) is null then raise exception 'FALHOU: % ausente', v_f; end if;
    if has_function_privilege('anon', v_f, 'execute') or has_function_privilege('authenticated', v_f, 'execute') then
      raise exception 'FALHOU: % executável por anon ou authenticated', v_f;
    end if;
    if not has_function_privilege('service_role', v_f, 'execute') then raise exception 'FALHOU: service_role sem %', v_f; end if;
    if not exists (select 1 from pg_proc p where p.oid = to_regprocedure(v_f) and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')) then
      raise exception 'FALHOU: % sem search_path', v_f;
    end if;
  end loop;
  if (select count(*) from pg_trigger t where not t.tgisinternal and t.tgenabled = 'O' and (t.tgrelid::regclass::text, t.tgname) in (
        ('journey_whatsapp', 'journey_whatsapp_cover_number'), ('journey_sites', 'journey_whatsapp_cover_keys'), ('tenant_settings', 'journey_whatsapp_cover_flags'),
        ('public.journey_whatsapp', 'journey_whatsapp_cover_number'), ('public.journey_sites', 'journey_whatsapp_cover_keys'), ('public.tenant_settings', 'journey_whatsapp_cover_flags'))) <> 3 then
    raise exception 'FALHOU: falta gatilho';
  end if;
  if not exists (select 1 from pg_indexes i where i.schemaname = 'public' and i.indexname = 'journey_whatsapp_full_aberto_key') then
    raise exception 'FALHOU: falta índice';
  end if;
end $$;

-- 2) A conversa fica fora da conversão e da permissão de anúncio, e esquecer guarda o hash do contato. Quem reescrever estas três
--    funções leva a condição junto.
do $$
declare
  v_c text := pg_get_functiondef('public.conversion_collect(uuid,timestamptz,text[],boolean,uuid,integer)'::regprocedure);
begin
  if (v_c not like '%v.surface <> ''whatsapp''%' or v_c not like '%a.surface <> ''whatsapp''%') is not false then
    raise exception 'FALHOU: conversion_collect conta conversa como visita ao site';
  end if;
  if (pg_get_functiondef('public.audience_page(uuid,uuid,text,text,integer)'::regprocedure) not like '%v.surface <> ''whatsapp''%') is not false then
    raise exception 'FALHOU: audience_page conta conversa como visita ao site';
  end if;
  v_c := pg_get_functiondef('public.journey_forget(uuid,uuid)'::regprocedure);
  if (v_c not like '%journey_talk_blocks%' or v_c not like '%v.surface <> ''whatsapp''%' or v_c not like '%audience_blocks%') is not false then
    raise exception 'FALHOU: corpo de journey_forget';
  end if;
end $$;

insert into public.organizations (id, name, slug) values
  ('91b20000-0000-4000-8000-000000000001', 'Loja Exemplo W2 A', 'loja-exemplo-w2-a'),
  ('91b20000-0000-4000-8000-000000000002', 'Loja Exemplo W2 B', 'loja-exemplo-w2-b');
insert into public.tenant_settings (tenant_id, journey_enabled, whatsapp_api_enabled) values
  ('91b20000-0000-4000-8000-000000000001', true, true), ('91b20000-0000-4000-8000-000000000002', true, true)
  on conflict (tenant_id) do update set journey_enabled = true, whatsapp_api_enabled = true;
insert into public.journey_sites (tenant_id, site_key, own_keys) values
  ('91b20000-0000-4000-8000-000000000001', 'gs_00000000000w2aaa', array['1100000001', '1100000002']),
  ('91b20000-0000-4000-8000-000000000002', 'gs_00000000000w2bbb', array['1100000003']);

-- 3) O período só abre com todos os números ligados, e fecha na última mensagem ouvida de quem caiu.
do $$
declare
  v_a constant uuid := '91b20000-0000-4000-8000-000000000001';
begin
  insert into public.journey_whatsapp (tenant_id, phone_key, profile_ref, account_ref, status, connected_at)
    values (v_a, '1100000001', 'p1', 'w2-c1', 'ativa', now() - interval '9 days');
  if exists (select 1 from public.journey_whatsapp_full f where f.tenant_id = v_a) then raise exception 'FALHOU: abriu com um de dois'; end if;
  insert into public.journey_whatsapp (tenant_id, phone_key, profile_ref, account_ref, status, connected_at)
    values (v_a, '1100000002', 'p2', 'w2-c2', 'ativa', now() - interval '9 days');
  if (select count(*) from public.journey_whatsapp_full f where f.tenant_id = v_a and f.to_at is null and f.from_at = now()) <> 1 then
    raise exception 'FALHOU: não abriu com os dois';
  end if;
  update public.journey_whatsapp_full set from_at = now() - interval '9 days' where tenant_id = v_a;
  update public.journey_whatsapp set last_signal_at = now() - interval '2 days' where tenant_id = v_a and phone_key = '1100000001';
  update public.journey_whatsapp set status = 'caiu', status_at = now() where tenant_id = v_a and phone_key = '1100000001';
  if (select f.to_at from public.journey_whatsapp_full f where f.tenant_id = v_a) is distinct from now() - interval '2 days' then
    raise exception 'FALHOU: a queda não fecha na última mensagem ouvida';
  end if;
  -- A segunda queda, descoberta depois e mais antiga, recua o fim.
  update public.journey_whatsapp set last_signal_at = now() - interval '5 days' where tenant_id = v_a and phone_key = '1100000002';
  update public.journey_whatsapp set status = 'caiu', status_at = now() where tenant_id = v_a and phone_key = '1100000002';
  if (select f.to_at from public.journey_whatsapp_full f where f.tenant_id = v_a) is distinct from now() - interval '5 days' then
    raise exception 'FALHOU: a segunda queda não recua o fim';
  end if;
  update public.journey_whatsapp set status = 'ativa', status_at = now() where tenant_id = v_a;
  if (select count(*) from public.journey_whatsapp_full f where f.tenant_id = v_a) is distinct from 2 then raise exception 'FALHOU: voltar não abre outro período'; end if;
  delete from public.journey_whatsapp where tenant_id = v_a and phone_key = '1100000002';
  if exists (select 1 from public.journey_whatsapp_full f where f.tenant_id = v_a and f.to_at is null) then raise exception 'FALHOU: aberto sem um dos números'; end if;
  if exists (select 1 from public.journey_whatsapp_full f where f.tenant_id <> v_a and f.tenant_id::text like '91b20000%') then
    raise exception 'FALHOU: mexeu em outra loja';
  end if;
end $$;

-- 4) journey_talk_link não atravessa lojas: o mesmo contato, o mesmo telefone e a visita da outra.
do $$
declare
  v_a constant uuid := '91b20000-0000-4000-8000-000000000001';
  v_b constant uuid := '91b20000-0000-4000-8000-000000000002';
  v_dona uuid;
  v_visitante uuid;
begin
  insert into public.journey_whatsapp (tenant_id, phone_key, profile_ref, account_ref, status, connected_at)
    values (v_b, '1100000003', 'p3', 'w2-c3', 'ativa', now() - interval '9 days');
  insert into public.journey_people (tenant_id) values (v_a) returning id into v_dona;
  insert into public.journey_keys (tenant_id, kind, value, person_id, source) values (v_a, 'telefone', '1100000009', v_dona, 'bling');
  insert into public.journey_visitors (tenant_id, visitor_key) values (v_a, '7k3f2000000000000000000001') returning id into v_visitante;
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, surface, origin) values (v_a, v_visitante, '7k3f2000000000000000000001', 'site', 'etiqueta');
  if public.journey_talk_hit(v_b, 'w2-c3', 'contato', 'chegou', now()) is not true then raise exception 'FALHOU: não contou'; end if;
  if public.journey_talk_link(v_b, 'contato', now(), '1100000009', null, null, '7k3f2000000000000000000001', '7k3f2000000000000000000001') is distinct from 'desconhecida' then
    raise exception 'FALHOU: ligou com a pessoa ou a visita de outra loja';
  end if;
  if exists (select 1 from public.journey_visits v where v.tenant_id = v_a and ('conversa' = any (v.did) or v.person_id is not null))
     or exists (select 1 from public.journey_people p where p.tenant_id = v_b) then
    raise exception 'FALHOU: escreveu na outra loja';
  end if;
  -- Contato que a loja não tem, ou que foi esquecido no meio.
  if public.journey_talk_link(v_a, 'contato', now(), '1100000009', null, null, null, null) is distinct from 'sem_conversa' then raise exception 'FALHOU: ligou sem conversa'; end if;
  -- A liberação tirada entre contar e ligar.
  update public.tenant_settings set whatsapp_api_enabled = false where tenant_id = v_b;
  if public.journey_talk_link(v_b, 'contato', now(), '1100000008', '{"channel":"Meta","ad_id":"1"}', null, null, null) is distinct from 'sem_conversa' then
    raise exception 'FALHOU: ligou com a loja desligada';
  end if;
end $$;

-- 5) Loja sem número ligado: o relatório não ganha campo nenhum.
do $$
begin
  delete from public.journey_whatsapp where tenant_id = '91b20000-0000-4000-8000-000000000001';
  delete from public.journey_whatsapp_full where tenant_id = '91b20000-0000-4000-8000-000000000001';
  if (public.journey_report('91b20000-0000-4000-8000-000000000001', current_date - 5, current_date, 'x1',
       array['visita', 'chat', 'whatsapp', 'pedido', 'pago'], 'ultimo', 'todas') ? 'conversas') is not false then
    raise exception 'FALHOU: relatório de loja sem número mudou';
  end if;
end $$;

rollback;
select 'ok' as r;
