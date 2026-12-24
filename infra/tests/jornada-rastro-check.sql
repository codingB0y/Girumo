-- Conferência do J1 da Jornada (migração 20261224120000_jornada_rastro.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-rastro-check.sql
--
-- Existe porque o gate de drift não vê RLS, policy, ACL, CHECK, índice, trigger nem corpo de função. Tudo o que
-- escreve fica entre begin e rollback, em duas lojas falsas (TA e TB, ids 10a70000-…). Cada bloco levanta
-- 'FALHOU: …' e o script para ali. Leitura de conferência sempre em comando separado da escrita.
-- Sem erro, a última linha traz `r` com a assinatura dos objetos para a baseline.
-- Concorrência não cabe aqui (uma conexão só): infra/tests/jornada-rastro-concorrencia.sh, num Postgres local.
-- Dado inventado: chaves de telefone 11000000xx, nada de loja real.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('10a70000-0000-4000-8000-00000000000a', '10a70000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-jornada-10a7-ta'),
  ('10a70000-0000-4000-8000-00000000000b', '10a70000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-jornada-10a7-tb');

-- 1) Tabelas: RLS e UMA policy, só de leitura; anon sem nada; authenticated só SELECT; service_role com tudo.
do $$
declare
  v_t text;
  v_ruins text;
begin
  foreach v_t in array array['journey_sites', 'journey_visitors', 'journey_visits', 'journey_events',
                             'journey_people', 'journey_keys', 'journey_pages'] loop
    v_t := 'public.' || v_t;
    if to_regclass(v_t) is null then
      raise exception 'FALHOU: tabela % ausente', v_t;
    end if;
    if not (select c.relrowsecurity from pg_class c where c.oid = to_regclass(v_t)) then
      raise exception 'FALHOU: RLS desligado em %', v_t;
    end if;
    if (select count(*) from pg_policy p where p.polrelid = to_regclass(v_t)) <> 1
       or not exists (
         select 1 from pg_policy p
          where p.polrelid = to_regclass(v_t) and p.polcmd = 'r' and p.polpermissive
            and p.polroles = array[(select r.oid from pg_roles r where r.rolname = 'authenticated')]
            and pg_get_expr(p.polqual, p.polrelid) = 'app.has_membership(tenant_id)'
            and p.polwithcheck is null) then
      raise exception 'FALHOU: % precisa de UMA policy, de SELECT, para authenticated, por app.has_membership(tenant_id)', v_t;
    end if;
    if has_table_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: anon com privilégio em %', v_t;
    end if;
    if not has_table_privilege('authenticated', v_t, 'SELECT')
       or has_table_privilege('authenticated', v_t, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('authenticated', v_t, 'INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: authenticated deve ter só SELECT em %', v_t;
    end if;
    if not (has_table_privilege('service_role', v_t, 'SELECT') and has_table_privilege('service_role', v_t, 'INSERT')
            and has_table_privilege('service_role', v_t, 'UPDATE') and has_table_privilege('service_role', v_t, 'DELETE')) then
      raise exception 'FALHOU: service_role sem SELECT/INSERT/UPDATE/DELETE em %', v_t;
    end if;
    if not exists (
      select 1 from pg_constraint c
       where c.conrelid = to_regclass(v_t) and c.contype = 'f' and c.confdeltype = 'c'
         and c.confrelid = 'public.organizations'::regclass) then
      raise exception 'FALHOU: % sem FK de tenant_id para organizations com cascade', v_t;
    end if;
  end loop;

  if has_sequence_privilege('anon', 'public.journey_events_id_seq', 'USAGE,SELECT,UPDATE')
     or has_sequence_privilege('authenticated', 'public.journey_events_id_seq', 'USAGE,SELECT,UPDATE') then
    raise exception 'FALHOU: anon/authenticated com privilégio na sequência de journey_events';
  end if;

  -- FKs entre as tabelas: compostas, e as que só soltam a ligação anulam uma coluna, nunca o tenant_id.
  select string_agg(x.nome, ', ') into v_ruins
    from (values
      ('journey_visitors', 'journey_visitors_person_fk', 'journey_people', 2, 'n', 'person_id'),
      ('journey_visits', 'journey_visits_visitor_fk', 'journey_visitors', 2, 'c', null),
      ('journey_visits', 'journey_visits_person_fk', 'journey_people', 2, 'n', 'person_id'),
      ('journey_events', 'journey_events_visit_fk', 'journey_visits', 2, 'c', null),
      ('journey_people', 'journey_people_merged_fk', 'journey_people', 2, 'c', null),
      ('journey_people', 'journey_people_lead_fk', 'leads', 1, 'n', null),
      ('journey_keys', 'journey_keys_person_fk', 'journey_people', 2, 'c', null)
    ) as x(tabela, nome, alvo, colunas, no_delete, anula)
   where not exists (
     select 1 from pg_constraint c
      where c.conrelid = to_regclass('public.' || x.tabela) and c.conname = x.nome and c.contype = 'f'
        and c.confrelid = to_regclass('public.' || x.alvo) and array_length(c.conkey, 1) = x.colunas
        and c.confdeltype::text = x.no_delete
        and (x.anula is null or c.confdelsetcols = array[(
              select a.attnum from pg_attribute a where a.attrelid = c.conrelid and a.attname = x.anula)]));
  if v_ruins is not null then
    raise exception 'FALHOU: FKs fora do contrato: %', v_ruins;
  end if;

  select string_agg(i.def, ' | ') into v_ruins
    from unnest(array[
      '%public.journey_visitors USING btree (tenant_id, visitor_key)',
      '%public.journey_visitors USING btree (tenant_id, code)',
      '%public.journey_visits USING btree (tenant_id, visit_key)',
      '%public.journey_visits USING btree (tenant_id, started_at DESC)',
      '%public.journey_visits USING btree (tenant_id, person_id, started_at)',
      '%public.journey_visits USING btree (tenant_id, visitor_id, started_at)',
      '%public.journey_visits USING btree (tenant_id, gclid) WHERE (gclid IS NOT NULL)',
      '%public.journey_visits USING btree (tenant_id, fbp) WHERE (fbp IS NOT NULL)',
      '%public.journey_events USING btree (tenant_id, event_key)',
      '%public.journey_events USING btree (tenant_id, at DESC)',
      '%public.journey_events USING btree (tenant_id, visit_id)',
      '%public.journey_events USING btree (tenant_id, product, at) WHERE (product IS NOT NULL)'
    ]) as i(def)
   where not exists (select 1 from pg_indexes x where x.schemaname = 'public' and x.indexdef like i.def);
  if v_ruins is not null then
    raise exception 'FALHOU: índices ausentes: %', v_ruins;
  end if;
end $$;

-- 2) CHECKs e uniques pelo insert direto: %1$L = TA, %2$L = TB, %3$L = visitante de TA.
do $$
declare
  ta constant uuid := '10a70000-0000-4000-8000-00000000000a';
  tb constant uuid := '10a70000-0000-4000-8000-00000000000b';
  v1 constant uuid := '10a70000-0000-4000-8000-0000000000e1';
  v_site public.journey_sites;
  v_caso record;
  v_estado text;
  v_constraint text;
begin
  insert into public.journey_sites (tenant_id, site_key) values (ta, 'gs_10a7000000000000');
  select * into v_site from public.journey_sites where tenant_id = ta;
  if v_site.window_days <> 90 or v_site.allowed_domains <> '{}' or v_site.checkout_hosts <> '{}'
     or v_site.own_keys <> '{}' or v_site.custom_funnels <> '[]'::jsonb or v_site.muted_alerts <> '{}'::jsonb
     or v_site.consent <> '{"modo": "sem_aviso", "versao": 1, "texto": null, "link": null, "sem_visita": true, "declarado_em": null, "declarado_por": null}'::jsonb then
    raise exception 'FALHOU: journey_sites com padrão errado: %', row_to_json(v_site);
  end if;

  insert into public.journey_visitors (id, tenant_id, visitor_key) values (v1, ta, '7k3f2000000000000000000000');
  if (select code from public.journey_visitors where id = v1) <> '7K3F2' then
    raise exception 'FALHOU: code não é o começo da chave em maiúsculas';
  end if;

  for v_caso in select * from (values
    ('site_key torta', $q$insert into public.journey_sites (tenant_id, site_key) values (%2$L, 'gs_X')$q$, '23514', 'journey_sites_site_key_formato'),
    ('site_key repetida', $q$insert into public.journey_sites (tenant_id, site_key) values (%2$L, 'gs_10a7000000000000')$q$, '23505', 'journey_sites_site_key_key'),
    ('21 domínios', $q$update public.journey_sites set allowed_domains = array_fill('a'::text, array[21]) where tenant_id = %1$L$q$, '23514', 'journey_sites_dominios_limite'),
    ('6 checkouts', $q$update public.journey_sites set checkout_hosts = array_fill('a'::text, array[6]) where tenant_id = %1$L$q$, '23514', 'journey_sites_checkout_limite'),
    ('janela de 6 dias', $q$update public.journey_sites set window_days = 6 where tenant_id = %1$L$q$, '23514', 'journey_sites_janela'),
    ('janela de 181 dias', $q$update public.journey_sites set window_days = 181 where tenant_id = %1$L$q$, '23514', 'journey_sites_janela'),
    ('6 funis próprios', $q$update public.journey_sites set custom_funnels = '[1,2,3,4,5,6]' where tenant_id = %1$L$q$, '23514', 'journey_sites_funis_limite'),
    ('consentimento que não é objeto', $q$update public.journey_sites set consent = '[]' where tenant_id = %1$L$q$, '23514', 'journey_sites_consent_objeto'),
    ('chave com letra proibida', $q$insert into public.journey_visitors (tenant_id, visitor_key) values (%1$L, 'i0000000000000000000000000')$q$, '23514', 'journey_visitors_chave_formato'),
    ('visitante repetido', $q$insert into public.journey_visitors (tenant_id, visitor_key) values (%1$L, '7k3f2000000000000000000000')$q$, '23505', 'journey_visitors_tenant_key'),
    ('via desconhecida', $q$update public.journey_visitors set person_via = 'palpite' where id = %3$L$q$, '23514', 'journey_visitors_via_valida'),
    ('resposta desconhecida', $q$update public.journey_visitors set consent = 'talvez' where id = %3$L$q$, '23514', 'journey_visitors_consent_valido'),
    ('visita com visitante de outra loja', $q$insert into public.journey_visits (tenant_id, visitor_id, visit_key, surface, origin) values (%2$L, %3$L, '00000000000000000000000001', 'site', 'etiqueta')$q$, '23503', 'journey_visits_visitor_fk'),
    ('página com funil desconhecido', $q$insert into public.journey_pages (tenant_id, host, path, funnel) values (%1$L, 'loja-exemplo.com.br', '/', 'xyz')$q$, '23514', 'journey_pages_funil_valido'),
    ('cadastro: source desconhecido', $q$insert into public.site_captures (tenant_id, whatsapp, event_id, source) values (%1$L, '+5511900000000', 'check-j0', 'xyz')$q$, '23514', 'site_captures_source_valido')
  ) as t(nome, comando, estado, esperada) loop
    begin
      execute format(v_caso.comando, ta, tb, v1);
      v_estado := 'aceito';
      v_constraint := null;
    exception when others then
      get stacked diagnostics v_estado = returned_sqlstate, v_constraint = constraint_name;
    end;
    if v_estado is distinct from v_caso.estado or v_constraint is distinct from v_caso.esperada then
      raise exception 'FALHOU: % → % / %; esperado % / %', v_caso.nome, v_estado, v_constraint, v_caso.estado, v_caso.esperada;
    end if;
  end loop;

  insert into public.site_captures (tenant_id, whatsapp, event_id, source) values
    (ta, '+5511900000000', 'check-j1', 'site'), (ta, '+5511900000000', 'check-j2', 'chat'),
    (ta, '+5511900000000', 'check-j3', 'form'), (ta, '+5511900000000', 'check-j4', 'pagina');

  -- O CHECK da chave recusa telefone inteiro e e-mail em texto, mas a mensagem traria o valor: a função valida antes.
  delete from public.journey_visitors where id = v1;
end $$;

-- 3) A liberação por loja: nasce desligada, o servidor liga, authenticated não (nem com grant por coluna).
do $$
declare
  ta constant uuid := '10a70000-0000-4000-8000-00000000000a';
begin
  if not exists (
    select 1 from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = 'tenant_settings' and c.column_name = 'journey_enabled'
       and c.data_type = 'boolean' and c.is_nullable = 'NO' and c.column_default = 'false') then
    raise exception 'FALHOU: tenant_settings.journey_enabled não é boolean not null default false';
  end if;
  if not exists (
    select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
     where t.tgrelid = 'public.tenant_settings'::regclass and t.tgname = 'tenant_settings_guard_journey_flag'
       and t.tgenabled = 'O' and (t.tgtype & 23) = 23 and not p.prosecdef
       and 'search_path=""' = any (p.proconfig)
       and p.oid = to_regprocedure('public.tenant_settings_guard_journey_flag()')) then
    raise exception 'FALHOU: tenant_settings sem o gatilho tenant_settings_guard_journey_flag';
  end if;
  insert into public.tenant_settings (tenant_id, journey_enabled) values (ta, true);
end $$;

grant insert (tenant_id, journey_enabled) on public.tenant_settings to authenticated;
set local role authenticated;
do $$
begin
  insert into public.tenant_settings (tenant_id, journey_enabled) values ('10a70000-0000-4000-8000-00000000000b', true);
  raise exception 'FALHOU: authenticated ligou journey_enabled';
exception when insufficient_privilege then
  if sqlerrm not like '%journey_enabled so pode ser alterado pelo servidor%' then
    raise exception 'FALHOU: recusado por outro motivo, não pela trava: %', sqlerrm;
  end if;
end $$;
reset role;
revoke insert (tenant_id, journey_enabled) on public.tenant_settings from authenticated;

-- 4) As funções: assinatura, search_path vazio, EXECUTE só do service_role.
do $$
declare
  v_ruins text;
begin
  select string_agg(f.sig, ', ') into v_ruins
    from (values
      ('public.journey_ingest(uuid,jsonb)', true, 'TABLE(visit_id uuid, visitor_id uuid, person_id uuid)'),
      ('public.journey_identify(uuid,text,text,jsonb,text,uuid,timestamp with time zone)', true, 'uuid'),
      ('public.journey_merge(uuid,uuid,uuid)', true, 'uuid'),
      ('public.journey_forget(uuid,uuid)', true, 'boolean'),
      ('public.journey_clean(integer,integer,integer)', true, 'jsonb'),
      ('public.tenant_settings_guard_journey_flag()', false, 'trigger')) as f(sig, definer, devolve)
    left join pg_proc p on p.oid = to_regprocedure(f.sig)
   where p.oid is null or p.prosecdef <> f.definer
      or not coalesce('search_path=""' = any (p.proconfig), false)
      or pg_get_function_result(p.oid) <> f.devolve
      or has_function_privilege('anon', p.oid, 'EXECUTE')
      or has_function_privilege('authenticated', p.oid, 'EXECUTE')
      or (f.definer and not has_function_privilege('service_role', p.oid, 'EXECUTE'));
  if v_ruins is not null then
    raise exception 'FALHOU: funções fora do contrato: %', v_ruins;
  end if;
end $$;

