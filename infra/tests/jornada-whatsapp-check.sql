-- Conferência do W1 da Jornada (migração 20261225190000_jornada_whatsapp.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-whatsapp-check.sql
--
-- O drift não vê RLS, ACL, CHECK, índice nem gatilho. Tudo o que escreve fica entre begin e rollback, em duas lojas falsas
-- (ids 91b10000-…). Dado inventado. Sem erro, a última linha traz `r` = 'ok'. A ordem e a repetição dos avisos são provadas
-- em apps/web/src/lib/stores/jornada-whatsapp.integration.test.ts.

begin;

-- 1) RLS ligado, nenhuma policy, só service_role. O gatilho de guarda existe. Nenhuma função aberta.
do $$
declare
  v_t text;
  v_f text;
begin
  foreach v_t in array array['public.journey_whatsapp', 'public.journey_talks'] loop
    if to_regclass(v_t) is null then raise exception 'FALHOU: % ausente', v_t; end if;
    if (select c.relrowsecurity from pg_class c where c.oid = to_regclass(v_t)) is not true then raise exception 'FALHOU: % com RLS desligado', v_t; end if;
    if exists (select 1 from pg_policy p where p.polrelid = to_regclass(v_t)) then raise exception 'FALHOU: % tem policy', v_t; end if;
    if has_table_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_table_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,REFERENCES')
       or has_any_column_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: anon ou authenticated com privilégio em %', v_t;
    end if;
    if (has_table_privilege('service_role', v_t, 'SELECT') and has_table_privilege('service_role', v_t, 'INSERT')
            and has_table_privilege('service_role', v_t, 'UPDATE') and has_table_privilege('service_role', v_t, 'DELETE')) is not true then
      raise exception 'FALHOU: service_role sem SELECT/INSERT/UPDATE/DELETE em %', v_t;
    end if;
  end loop;
  foreach v_f in array array[
    'public.tenant_settings_guard_whatsapp_api_flag()', 'public.journey_talk_hit(uuid,text,text,text,timestamptz)',
    'public.journey_talk_counts(uuid)', 'public.journey_whatsapp_turn(uuid,uuid,boolean,text,timestamptz,text,text,text)', 'public.journey_merge(uuid,uuid,uuid)', 'public.journey_forget(uuid,uuid)',
    'public.journey_clean(integer,integer,integer)'] loop
    if to_regprocedure(v_f) is null then raise exception 'FALHOU: % ausente', v_f; end if;
    if has_function_privilege('anon', v_f, 'execute') or has_function_privilege('authenticated', v_f, 'execute') then
      raise exception 'FALHOU: % executável por anon ou authenticated', v_f;
    end if;
    if not has_function_privilege('service_role', v_f, 'execute') then raise exception 'FALHOU: service_role sem %', v_f; end if;
  end loop;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.tenant_settings'::regclass
                   and t.tgname = 'tenant_settings_guard_whatsapp_api_flag' and not t.tgisinternal and t.tgenabled = 'O') then
    raise exception 'FALHOU: tenant_settings sem o gatilho de guarda';
  end if;
  if (select count(*) from pg_indexes i where i.schemaname = 'public' and i.indexname in
        ('journey_whatsapp_um_dono_key', 'journey_whatsapp_conta_key', 'journey_talks_numero_idx', 'journey_talks_vencidas_idx',
         'journey_talks_pessoa_idx', 'journey_talks_visita_idx')) <> 6 then
    raise exception 'FALHOU: falta índice';
  end if;
end $$;

-- 2) Os corpos refeitos guardam o que os anteriores faziam, mais as conversas.
do $$
declare
  v_c text;
begin
  v_c := pg_get_functiondef('public.journey_merge(uuid,uuid,uuid)'::regprocedure);
  if (v_c not like '%journey_talks%' or v_c not like '%conversion_outbox%' or v_c not like '%audience_move%') is not false then
    raise exception 'FALHOU: corpo de journey_merge';
  end if;
  v_c := pg_get_functiondef('public.journey_forget(uuid,uuid)'::regprocedure);
  if (v_c not like '%journey_talks%' or v_c not like '%conversion_outbox%' or v_c not like '%audience_drop%' or v_c not like '%audience_blocks%') is not false then
    raise exception 'FALHOU: corpo de journey_forget';
  end if;
  v_c := pg_get_functiondef('public.journey_clean(integer,integer,integer)'::regprocedure);
  if (v_c not like '%journey_talks%' or v_c not like '%conversion_outbox%' or v_c not like '%organic_queries_daily%' or v_c not like '%google_click_keywords%') is not false then
    raise exception 'FALHOU: corpo de journey_clean';
  end if;
end $$;

insert into public.organizations (id, name, slug) values
  ('91b10000-0000-4000-8000-000000000001', 'Loja Exemplo W1 A', 'loja-exemplo-w1-a'),
  ('91b10000-0000-4000-8000-000000000002', 'Loja Exemplo W1 B', 'loja-exemplo-w1-b');

-- 3) authenticated não se libera sozinho, nem na linha nova nem na que existe.
do $$
begin
  grant insert, update, select on public.tenant_settings to authenticated;
  alter table public.tenant_settings disable row level security;
  insert into public.tenant_settings (tenant_id) values ('91b10000-0000-4000-8000-000000000002');
  set local role authenticated;
  begin
    insert into public.tenant_settings (tenant_id, whatsapp_api_enabled) values ('91b10000-0000-4000-8000-000000000001', true);
    raise exception 'FALHOU: authenticated inseriu whatsapp_api_enabled ligado';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.tenant_settings set whatsapp_api_enabled = true where tenant_id = '91b10000-0000-4000-8000-000000000002';
    raise exception 'FALHOU: authenticated ligou whatsapp_api_enabled';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

-- 4) Um número só entra numa loja: a pendente não segura o telefone, a ligada segura. Ligada sem conta é recusada.
do $$
declare
  v_a constant uuid := '91b10000-0000-4000-8000-000000000001';
  v_b constant uuid := '91b10000-0000-4000-8000-000000000002';
begin
  insert into public.journey_whatsapp (tenant_id, phone_key, profile_ref) values (v_b, '1100000001', 'perfil-b');
  insert into public.journey_whatsapp (tenant_id, phone_key, profile_ref, account_ref, status, connected_at)
    values (v_a, '1100000001', 'perfil-a', 'conta-a', 'ativa', now());
  begin
    update public.journey_whatsapp set status = 'ativa', account_ref = 'conta-b', connected_at = now() where tenant_id = v_b;
    raise exception 'FALHOU: o mesmo número ligado em duas lojas';
  exception when unique_violation then null;
  end;
  begin
    insert into public.journey_whatsapp (tenant_id, phone_key, profile_ref, account_ref, status, connected_at)
      values (v_b, '1100000002', 'perfil-c', 'conta-a', 'ativa', now());
    raise exception 'FALHOU: a mesma conta em duas lojas';
  exception when unique_violation then null;
  end;
  begin
    insert into public.journey_whatsapp (tenant_id, phone_key, profile_ref, status) values (v_b, '1100000003', 'perfil-d', 'ativa');
    raise exception 'FALHOU: ativa sem conta';
  exception when check_violation then null;
  end;
end $$;

select 'ok' as r;
rollback;
