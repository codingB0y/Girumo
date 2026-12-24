-- Conferência do C4 da Jornada (migração 20261225130000_publicos_da_meta.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-publicos-meta-check.sql
--
-- O drift não vê ACL, CHECK, gatilho nem corpo de função. Tudo o que escreve fica entre begin e rollback, em duas lojas falsas
-- (ids c4000000-…). Cada bloco levanta 'FALHOU: …'. Dado inventado: telefones 11 90000-00xx.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('c4000000-0000-4000-8000-00000000000a', 'c4000000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-publicos-c4-ta'),
  ('c4000000-0000-4000-8000-00000000000b', 'c4000000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-publicos-c4-tb');

create function pg_temp.espera(p boolean, p_msg text) returns void language plpgsql as $$
begin
  if p is not true then raise exception 'FALHOU: %', p_msg; end if;
end $$;
create function pg_temp.igual(p_tem anyelement, p_quer anyelement, p_msg text) returns void language plpgsql as $$
begin
  if p_tem is distinct from p_quer then raise exception 'FALHOU: % (veio %, era %)', p_msg, p_tem, p_quer; end if;
end $$;
create function pg_temp.recusa(p_sql text, p_msg text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when check_violation then return; end;
  raise exception 'FALHOU: %', p_msg;
end $$;

-- 1) Forma: nasce só lendo, ninguém além do service_role executa, e o catálogo está certo.
do $$
declare v_f text;
begin
  foreach v_f in array array['audience_meta_hashes(text)', 'audience_contact(uuid, uuid)', 'audience_leave(uuid, uuid, text[], text)', 'audience_phones(uuid, text[])',
                             'audience_seal_expire(uuid)', 'audience_removals_unseal()'] loop
    perform pg_temp.espera(has_function_privilege('service_role', 'public.' || v_f, 'execute'), v_f || ' sem service_role');
    perform pg_temp.espera(not has_function_privilege('anon', 'public.' || v_f, 'execute'), v_f || ' executável por anon');
    perform pg_temp.espera(not has_function_privilege('authenticated', 'public.' || v_f, 'execute'), v_f || ' executável por authenticated');
    perform pg_temp.espera((select p.proconfig is not null and 'search_path=""' = any (p.proconfig) from pg_proc p where p.oid = ('public.' || v_f)::regprocedure), v_f || ' sem search_path');
  end loop;
  perform pg_temp.espera(not has_table_privilege('authenticated', 'public.meta_ads_connections', 'select'), 'conexão legível por authenticated');
  perform pg_temp.espera(not has_table_privilege('authenticated', 'public.audience_removals', 'select'), 'fila legível por authenticated');
  perform pg_temp.espera((select c.relrowsecurity from pg_class c where c.oid = 'public.audience_removals'::regclass), 'RLS desligado na fila');
end $$;
insert into public.meta_ads_connections (tenant_id, profile_id) values ('c4000000-0000-4000-8000-00000000000a', 'perfil-exemplo');
select pg_temp.igual((select can_write::text || coalesce(audience_account, '-') from public.meta_ads_connections where tenant_id = 'c4000000-0000-4000-8000-00000000000a'), 'false-', 'a conexão nasce só lendo');
select pg_temp.recusa($$update public.meta_ads_connections set audience_account = 'act 1; x' where tenant_id = 'c4000000-0000-4000-8000-00000000000a'$$, 'conta com formato torto');

-- 2) O hash da Meta: sem o +, com e sem o nono dígito, igual ao do app (SHA-256 de 551190000001 e 5511990000001).
select pg_temp.igual(public.audience_meta_hashes('1190000001'),
  array['ph:' || encode(sha256('551190000001'), 'hex'), 'ph:' || encode(sha256('5511990000001'), 'hex')], 'hash da Meta');
select pg_temp.igual(public.audience_meta_hashes('123'), '{}'::text[], 'chave torta não vira hash');

-- 3) Esquecer com o contato selado.
create temp table t (k text primary key, id uuid);
do $$
declare
  ta constant uuid := 'c4000000-0000-4000-8000-00000000000a';
  tb constant uuid := 'c4000000-0000-4000-8000-00000000000b';
  v_selo constant text := 'v1.' || repeat('A', 16) || '.' || repeat('B', 22) || '.Q2lmcmE';
  v_l uuid; v_lb uuid; v_p uuid; v_q uuid; v_pb uuid; v_juntada uuid;
begin
  insert into public.audiences (tenant_id, name, rule, use) values (ta, 'Lista', '{"base":"no_grupo","dias":1}', 'fora') returning id into v_l;
  insert into public.audiences (tenant_id, name, rule, use) values (tb, 'Lista', '{"base":"no_grupo","dias":1}', 'fora') returning id into v_lb;
  insert into public.audience_syncs (tenant_id, audience_id, platform, enabled, external_id) values
    (ta, v_l, 'meta', true, 'zer1'), (ta, v_l, 'google', true, '1'), (tb, v_lb, 'meta', true, 'zer2');
  insert into public.journey_people (tenant_id) values (ta) returning id into v_p;
  insert into public.journey_people (tenant_id) values (ta) returning id into v_q;
  insert into public.journey_people (tenant_id, merged_into) values (ta, v_p) returning id into v_juntada;
  insert into public.journey_people (tenant_id) values (tb) returning id into v_pb;
  insert into public.journey_keys (tenant_id, kind, value, person_id, source) values
    (ta, 'telefone', '1190000001', v_p, 'cadastro'), (ta, 'telefone', '1190000002', v_q, 'cadastro'), (tb, 'telefone', '1190000001', v_pb, 'cadastro');
  -- Fora de qualquer público: nada a selar.
  perform pg_temp.igual(public.audience_contact(ta, v_p), '{}'::text[], 'pessoa fora da Meta não entrega telefone');
  insert into public.audience_members (tenant_id, audience_id, platform, member, person_id, sent_hashes, sent_at) values
    (ta, v_l, 'meta', v_p::text, v_p, public.audience_meta_hashes('1190000001'), now()),
    (ta, v_l, 'google', v_p::text, v_p, public.audience_meta_hashes('1190000001'), now()),
    (ta, v_l, 'meta', v_q::text, v_q, public.audience_meta_hashes('1190000002'), now()),
    (tb, v_lb, 'meta', v_pb::text, v_pb, public.audience_meta_hashes('1190000001'), now());
  perform pg_temp.igual(public.audience_contact(ta, v_p), array['1190000001'], 'o telefone de quem está na Meta');
  perform pg_temp.igual(public.audience_contact(ta, v_juntada), array['1190000001'], 'a juntada leva à que ficou');
  perform pg_temp.igual(public.audience_contact(tb, v_p), '{}'::text[], 'pessoa de outra loja');
  perform pg_temp.igual(public.audience_leave(tb, v_p, array['1190000001'], v_selo), 0, 'tirar pessoa de outra loja');
  begin
    perform public.audience_leave(ta, v_p, array['1190000002'], v_selo);
    raise exception 'FALHOU: aceitou telefone que não é dela';
  exception when raise_exception then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;

  -- Uma saída que já esperava (saiu da lista ontem) também ganha o contato.
  insert into public.audience_removals (tenant_id, audience_id, platform, hashes) values (ta, v_l, 'meta', (public.audience_meta_hashes('1190000001'))[1:1]);
  perform pg_temp.igual(public.audience_leave(ta, v_juntada, array['1190000001'], v_selo), 2, 'as duas saídas dela com contato');
  perform pg_temp.igual((select count(*)::int from public.audience_members where tenant_id = ta and platform = 'meta'), 1, 'só ela saiu da Meta');
  perform pg_temp.igual((select count(*)::int from public.audience_members where tenant_id = ta and platform = 'google'), 1, 'o Google fica para journey_forget');
  perform pg_temp.igual((select count(*)::int from public.audience_members where tenant_id = tb), 1, 'a outra loja não muda');
  perform pg_temp.espera(public.journey_forget(ta, v_p), 'esquecer');
  perform pg_temp.igual((select string_agg(platform || ' ' || (contact_sealed is not null), ', ' order by platform, asked_at) from public.audience_removals where tenant_id = ta),
    'google false, meta true, meta true', 'uma saída por plataforma e a que já esperava');
  perform pg_temp.igual((select count(*)::int from public.audience_removals r where r.tenant_id = ta and to_jsonb(r)::text ~ '1190000001'), 0, 'telefone aberto na fila');

  -- Confirmada: some na mesma escrita. Lista trocada: também.
  perform public.audience_removals_sent(ta, array(select id from public.audience_removals where tenant_id = ta and platform = 'meta' order by asked_at, id limit 1), 'meta/zer1/x');
  perform public.audience_settle(ta, 'meta', 'meta/zer1/x', false, true, '{}', null);
  perform pg_temp.igual((select count(*)::int from public.audience_removals where tenant_id = ta and done_at is not null and contact_sealed is null and contact_sealed_at is null), 1, 'confirmada sem contato');
  -- O prazo: sete dias do selo, e a saída continua.
  perform pg_temp.igual(public.audience_seal_expire(ta), 0, 'antes do prazo nada some');
  update public.audience_removals set contact_sealed_at = now() - interval '7 days 1 minute' where tenant_id = ta and contact_sealed is not null;
  perform pg_temp.igual(public.audience_seal_expire(tb), 0, 'a faxina de outra loja');
  perform pg_temp.igual(public.audience_seal_expire(ta), 1, 'venceu');
  perform pg_temp.igual((select count(*)::int from public.audience_removals where tenant_id = ta and platform = 'meta' and done_at is null and contact_sealed is null), 1, 'a saída continua na fila');
  insert into t values ('lista', v_l), ('lista_b', v_lb);
end $$;
select pg_temp.recusa(format($$insert into public.audience_removals (tenant_id, audience_id, platform, hashes, contact_sealed, contact_sealed_at)
  values ('c4000000-0000-4000-8000-00000000000a', %L, 'meta', public.audience_meta_hashes('1190000003'), '+5511990000003', now())$$, (select id from t where k = 'lista')), 'contato aberto na coluna');

-- 4) De quem são os hashes: a pessoa, o cadastro que não foi esquecido e o participante de grupo, só desta loja.
insert into public.group_participants (tenant_id, whatsapp_group_id, participant_lid, phone, is_admin, last_seen_at)
  values ('c4000000-0000-4000-8000-00000000000a', 'g', 'l5', '5511990000005@s.whatsapp.net', false, now());
select pg_temp.igual(public.audience_phones('c4000000-0000-4000-8000-00000000000a',
    public.audience_meta_hashes('1190000002') || (public.audience_meta_hashes('1190000005'))[2:2] || public.audience_meta_hashes('1190000001')),
  jsonb_build_object((public.audience_meta_hashes('1190000002'))[1], '1190000002', (public.audience_meta_hashes('1190000002'))[2], '1190000002',
                     (public.audience_meta_hashes('1190000005'))[2], '1190000005'), 'os telefones por trás dos hashes');
select pg_temp.igual(public.audience_phones('c4000000-0000-4000-8000-00000000000b', public.audience_meta_hashes('1190000002')), '{}'::jsonb, 'a loja B não acha os da A');

rollback;
select 'ok' as jornada_publicos_meta;
