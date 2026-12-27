-- Conferência do J1 e do J1b da Jornada (migrações 20261224120000_jornada_rastro.sql e
-- 20261225000000_jornada_ingest_ordem.sql), nos DOIS bancos, depois de aplicar.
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
    if (select c.relrowsecurity from pg_class c where c.oid = to_regclass(v_t)) is not true then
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
    if (has_table_privilege('service_role', v_t, 'SELECT') and has_table_privilege('service_role', v_t, 'INSERT')
            and has_table_privilege('service_role', v_t, 'UPDATE') and has_table_privilege('service_role', v_t, 'DELETE')) is not true then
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
  if v_site.window_days is distinct from 90 or v_site.allowed_domains is distinct from '{}' or v_site.checkout_hosts is distinct from '{}'
     or v_site.own_keys is distinct from '{}' or v_site.custom_funnels is distinct from '[]'::jsonb or v_site.muted_alerts is distinct from '{}'::jsonb
     or v_site.consent is distinct from '{"modo": "sem_aviso", "versao": 1, "texto": null, "link": null, "sem_visita": true, "declarado_em": null, "declarado_por": null}'::jsonb then
    raise exception 'FALHOU: journey_sites com padrão errado: %', row_to_json(v_site);
  end if;

  insert into public.journey_visitors (id, tenant_id, visitor_key) values (v1, ta, '7k3f2000000000000000000000');
  if (select code from public.journey_visitors where id = v1) is distinct from '7K3F2' then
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

-- Montadores de dado: chave de 26 caracteres, corpo de journey_ingest, chaves de pessoa, e a foto de uma loja inteira
-- (para provar "não muda nada").
create function pg_temp.k(p text) returns text language sql as $$ select rpad(p, 26, '0') $$;
create function pg_temp.corpo(p_visitante text, p_visita text, p_at timestamptz, p_mais jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object(
    'visitor_key', pg_temp.k(p_visitante), 'visit_key', pg_temp.k(p_visita), 'at', p_at, 'device', 'celular',
    'consent', 'sem_resposta', 'consent_version', null, 'origin', 'etiqueta', 'surface', 'site', 'entry', null,
    'city', null, 'region', null, 'events', '[]'::jsonb, 'pages', '[]'::jsonb) || p_mais
$$;
create function pg_temp.ev(p_chave text, p_tipo text, p_at timestamptz, p_caminho text default '/', p_produto text default null)
returns jsonb language sql as $$
  select jsonb_build_object('event_key', p_chave, 'kind', p_tipo, 'at', p_at, 'host', 'loja-exemplo.com.br',
                            'path', p_caminho, 'label', null, 'product', p_produto, 'value', null)
$$;
create function pg_temp.tel(p text) returns jsonb language sql as $$
  select jsonb_build_object('tipo', 'telefone', 'valor', '11000000' || p) $$;
create function pg_temp.mail(p text) returns jsonb language sql as $$
  select jsonb_build_object('tipo', 'email', 'valor', rpad(p, 64, '0')) $$;
create function pg_temp.prov(p_tipo text, p text) returns jsonb language sql as $$
  select jsonb_build_object('tipo', p_tipo, 'valor', p) $$;
create function pg_temp.foto(p_tenant uuid) returns text language plpgsql as $$
declare
  v_t text;
  v_um text;
  v text := '';
begin
  foreach v_t in array array['journey_people', 'journey_keys', 'journey_visitors', 'journey_visits', 'journey_events', 'journey_pages'] loop
    execute format('select md5(coalesce(string_agg(t::text, chr(10) order by t::text), '''')) from public.%I t where tenant_id = $1', v_t)
      into v_um using p_tenant;
    v := v || v_um;
  end loop;
  return v;
end $$;
create function pg_temp.espera(p_ok boolean, p_nome text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FALHOU: %', p_nome; end if;
end $$;

-- 4) journey_ingest.
do $$
declare
  ta constant uuid := '10a70000-0000-4000-8000-00000000000a';
  tb constant uuid := '10a70000-0000-4000-8000-00000000000b';
  t0 constant timestamptz := now() - interval '2 days';
  v_c jsonb;
  v_r record;
  v_r2 record;
  v public.journey_visits;
  v_p public.journey_pages;
  v_g public.journey_visitors;
  v_foto text;
  v_pessoa uuid;
  v_caso record;
  v_msg text;
begin
  v_c := pg_temp.corpo('7k3f2a', 'a1', t0, jsonb_build_object(
    'city', 'São Paulo', 'region', 'SP',
    'entry', jsonb_build_object('landing_host', 'loja-exemplo.com.br', 'landing_path', '/', 'referrer_host', 'l.instagram.com',
      'utm_source', 'ig', 'utm_medium', 'paid', 'utm_campaign', 'c1', 'utm_term', 'conj', 'utm_content', null,
      'channel', 'Instagram (pago)', 'kind', 'pago', 'campaign', 'c1', 'adset', 'conj', 'ad', null, 'ad_id', null,
      'keyword', null, 'fbclid', 'fb-1', 'gclid', null, 'gbraid', null, 'wbraid', null, 'ttclid', null, 'fbc', null, 'fbp', null),
    'events', jsonb_build_array(
      pg_temp.ev('ev-a1-3', 'whatsapp', t0 + interval '3 minutes', '/p/1'),
      pg_temp.ev('ev-a1-1', 'pagina', t0),
      pg_temp.ev('ev-a1-2', 'produto', t0 + interval '1 minute', '/p/1', 'sku-1')),
    'pages', jsonb_build_array(
      jsonb_build_object('host', 'loja-exemplo.com.br', 'path', '/', 'funnel', 'loja', 'source', 'auto'),
      jsonb_build_object('host', 'loja-exemplo.com.br', 'path', '/p/1', 'funnel', null, 'source', 'auto'))));
  select * into v_r from public.journey_ingest(ta, v_c);
  select * into v from public.journey_visits where tenant_id = ta and id = v_r.visit_id;
  perform pg_temp.espera(v.visitor_id = v_r.visitor_id and v_r.person_id is null, 'ingest: devolve visita e visitante, sem pessoa');
  perform pg_temp.espera(v.started_at = t0 and v.last_at = t0 + interval '3 minutes', 'ingest: começo e fim da visita');
  perform pg_temp.espera(v.did = array['pagina', 'produto', 'whatsapp'], 'ingest: did em ordem alfabética');
  perform pg_temp.espera(v.pages @> array['loja-exemplo.com.br/', 'loja-exemplo.com.br/p/1'] and cardinality(v.pages) = 2, 'ingest: pages sem repetir');
  perform pg_temp.espera(v.products = array['sku-1'] and v.whatsapp_at = t0 + interval '3 minutes', 'ingest: produto e whatsapp_at');
  perform pg_temp.espera(v.kind = 'pago' and v.utm_campaign = 'c1' and v.fbclid = 'fb-1' and v.city = 'São Paulo'
    and v.surface = 'site' and v.origin = 'etiqueta', 'ingest: origem gravada');
  perform pg_temp.espera((select count(*) from public.journey_events where tenant_id = ta) = 3
    and (select funnel from public.journey_pages where tenant_id = ta and path = '/') = 'loja', 'ingest: eventos e páginas');

  v_foto := pg_temp.foto(ta);
  select * into v_r2 from public.journey_ingest(ta, v_c);
  perform pg_temp.espera(v_r2 = v_r and pg_temp.foto(ta) = v_foto, 'ingest: o mesmo pacote de novo mudou alguma coisa');

  -- Sem entrada não apaga; entrada repetida só completa o vazio; *_at guarda o menor.
  perform public.journey_ingest(ta, pg_temp.corpo('7k3f2a', 'a1', t0 + interval '5 minutes', jsonb_build_object(
    'events', jsonb_build_array(pg_temp.ev('ev-a1-4', 'whatsapp', t0 + interval '5 minutes'),
                                pg_temp.ev('ev-a1-5', 'sacola', t0 + interval '5 minutes')))));
  perform public.journey_ingest(ta, pg_temp.corpo('7k3f2a', 'a1', t0 + interval '6 minutes', jsonb_build_object(
    'entry', (v_c -> 'entry') || '{"utm_campaign": "outra", "fbp": "fb.1.2.3", "landing_path": "/outra"}',
    'events', jsonb_build_array(pg_temp.ev('ev-a1-6', 'sacola', t0 + interval '2 minutes')))));
  select * into v from public.journey_visits where tenant_id = ta and id = v_r.visit_id;
  perform pg_temp.espera(v.utm_campaign = 'c1' and v.landing_path = '/' and v.fbp = 'fb.1.2.3' and v.city = 'São Paulo',
    'ingest: entrada repetida só completa campo vazio');
  perform pg_temp.espera(v.whatsapp_at = t0 + interval '3 minutes' and v.cart_at = t0 + interval '2 minutes', 'ingest: *_at guarda o menor');

  -- did continua certo depois que os eventos somem.
  delete from public.journey_events where tenant_id = ta;
  perform public.journey_ingest(ta, pg_temp.corpo('7k3f2a', 'a1', t0 + interval '7 minutes', jsonb_build_object(
    'events', jsonb_build_array(pg_temp.ev('ev-a1-7', 'checkout', t0 + interval '7 minutes'),
                                pg_temp.ev('ev-a1-8', 'form', t0 + interval '8 minutes')))));
  select * into v from public.journey_visits where tenant_id = ta and id = v_r.visit_id;
  perform pg_temp.espera(v.did = array['checkout', 'form', 'pagina', 'produto', 'sacola', 'whatsapp'], 'ingest: did depois da faxina');
  perform pg_temp.espera(v.checkout_at = t0 + interval '7 minutes' and v.contact_at = t0 + interval '8 minutes', 'ingest: checkout_at e contact_at');

  -- Tetos: 40 páginas, 40 produtos, 200 eventos.
  perform public.journey_ingest(ta, pg_temp.corpo('7k3f2a', 'a2', t0, jsonb_build_object('events',
    (select jsonb_agg(pg_temp.ev('ev-a2-' || n, 'produto', t0 + n * interval '1 second', '/p/' || n, 'sku-' || n)) from generate_series(1, 199) n))));
  perform public.journey_ingest(ta, pg_temp.corpo('7k3f2a', 'a2', t0, jsonb_build_object('events',
    (select jsonb_agg(pg_temp.ev('ev-a2-' || n, 'video', t0 + n * interval '1 second')) from generate_series(198, 202) n))));
  select * into v from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('a2');
  perform pg_temp.espera((select count(*) from public.journey_events where tenant_id = ta and visit_id = v.id) = 200, 'ingest: o 201º evento entrou');
  perform pg_temp.espera(cardinality(v.pages) = 40 and cardinality(v.products) = 40, 'ingest: listas acima do teto');

  -- Páginas: funil corrigido não volta ao palpite; form marca achado, menos quando a loja desligou.
  update public.journey_pages set funnel = 'x1', source = 'manual' where tenant_id = ta and path = '/';
  perform public.journey_ingest(ta, pg_temp.corpo('7k3f2a', 'a3', t0, jsonb_build_object(
    'events', jsonb_build_array(pg_temp.ev('ev-a3-1', 'form_inicio', t0, '/cadastro'), pg_temp.ev('ev-a3-2', 'form', t0, '/')),
    'pages', jsonb_build_array(
      jsonb_build_object('host', 'loja-exemplo.com.br', 'path', '/', 'funnel', 'loja', 'source', 'auto'),
      jsonb_build_object('host', 'loja-exemplo.com.br', 'path', '/cadastro', 'funnel', 'vip', 'source', 'auto')))));
  select * into v_p from public.journey_pages where tenant_id = ta and path = '/';
  perform pg_temp.espera(v_p.funnel = 'x1' and v_p.source = 'manual' and v_p.form = 'achado', 'ingest: página corrigida voltou ao palpite');
  perform pg_temp.espera((select form from public.journey_pages where tenant_id = ta and path = '/cadastro') = 'achado', 'ingest: form em página nova');
  update public.journey_pages set form = 'desligado' where tenant_id = ta and path = '/';
  perform public.journey_ingest(ta, pg_temp.corpo('7k3f2a', 'a3', t0, jsonb_build_object(
    'events', jsonb_build_array(pg_temp.ev('ev-a3-3', 'form', t0, '/')))));
  perform pg_temp.espera((select form from public.journey_pages where tenant_id = ta and path = '/') = 'desligado', 'ingest: religou formulário desligado');

  insert into public.journey_pages (tenant_id, host, path)
    select ta, 'cheio.exemplo.com.br', '/' || n
      from generate_series(1, 500 - (select count(*)::int from public.journey_pages where tenant_id = ta)) n;
  perform public.journey_ingest(ta, pg_temp.corpo('7k3f2a', 'a3', t0, jsonb_build_object(
    'pages', jsonb_build_array(jsonb_build_object('host', 'loja-exemplo.com.br', 'path', '/501', 'funnel', null, 'source', 'auto')))));
  perform pg_temp.espera((select count(*) from public.journey_pages where tenant_id = ta) = 500, 'ingest: a 501ª página entrou');
  delete from public.journey_pages where tenant_id = ta and host = 'cheio.exemplo.com.br';

  -- Visitante com pessoa: a visita nova nasce com ela e com a mesma via.
  insert into public.journey_people (tenant_id) values (ta) returning id into v_pessoa;
  update public.journey_visitors set person_id = v_pessoa, person_via = 'codigo', person_at = t0 where tenant_id = ta;
  select * into v_r from public.journey_ingest(ta, pg_temp.corpo('7k3f2a', 'a4', t0 + interval '1 day'));
  select * into v from public.journey_visits where id = v_r.visit_id;
  perform pg_temp.espera(v_r.person_id = v_pessoa and v.person_id = v_pessoa and v.person_via = 'codigo' and v.person_at = t0,
    'ingest: visita nova sem a pessoa do visitante');

  -- Visita nunca muda de visitante: chave de visita de outro visitante não grava nada e devolve a linha com nulos.
  v_foto := pg_temp.foto(ta);
  select * into v_r from public.journey_ingest(ta, pg_temp.corpo('zzzzz', 'a1', t0 + interval '1 day', jsonb_build_object(
    'events', jsonb_build_array(pg_temp.ev('ev-z-1', 'form', t0)),
    'pages', jsonb_build_array(jsonb_build_object('host', 'loja-exemplo.com.br', 'path', '/z', 'funnel', null, 'source', 'auto')))));
  perform pg_temp.espera(found and v_r.visit_id is null and v_r.visitor_id is null and v_r.person_id is null,
    'ingest: visita de outro visitante deveria devolver uma linha com nulos');
  perform pg_temp.espera(pg_temp.foto(ta) = v_foto, 'ingest: visita de outro visitante gravou alguma coisa');

  -- Resposta ao aviso: silêncio não apaga; resposta nova vale; pacote atrasado com "pode" não desfaz "só medir".
  perform public.journey_ingest(ta, pg_temp.corpo('c0c0c', 'c1', t0, '{"consent": "pode", "consent_version": 1}'));
  perform public.journey_ingest(ta, pg_temp.corpo('c0c0c', 'c1', t0 + interval '1 hour'));
  select * into v_g from public.journey_visitors where tenant_id = ta and visitor_key = pg_temp.k('c0c0c');
  perform pg_temp.espera(v_g.consent = 'pode' and v_g.consent_at = t0 and v_g.consent_version = 1, 'ingest: silêncio apagou a resposta');
  perform public.journey_ingest(ta, pg_temp.corpo('c0c0c', 'c1', t0 + interval '2 hours', '{"consent": "so_medir", "consent_version": 1}'));
  perform public.journey_ingest(ta, pg_temp.corpo('c0c0c', 'c1', t0 + interval '90 minutes', '{"consent": "pode", "consent_version": 1}'));
  select * into v_g from public.journey_visitors where tenant_id = ta and visitor_key = pg_temp.k('c0c0c');
  select * into v from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('c1');
  perform pg_temp.espera(v_g.consent = 'so_medir' and v.consent = 'so_medir', 'ingest: pacote atrasado desfez "só medir"');

  -- Outra loja: mesma chave de visitante, de visita e de evento não se encontram.
  v_foto := pg_temp.foto(ta);
  select * into v_r from public.journey_ingest(tb, v_c);
  perform pg_temp.espera(v_r.person_id is null and v_r.visit_id is not null and pg_temp.foto(ta) = v_foto
    and (select count(*) from public.journey_events where tenant_id = tb) = 3
    and (select count(*) from public.journey_visits where tenant_id = tb) = 1, 'ingest: a loja B se misturou com a A');

  -- Corpo torto: recusado com mensagem fixa, sem o conteúdo.
  for v_caso in select * from (values
    ('chave de visitante', '{"visitor_key": "segredo@exemplo.com.br"}'::jsonb), ('chave de visita', '{"visit_key": null}'),
    ('superfície', '{"surface": "segredo"}'), ('origem', '{"origin": null}'), ('resposta', '{"consent": "segredo"}'),
    ('aparelho', '{"device": "segredo"}'), ('data', '{"at": null}'), ('data com texto', '{"at": "segredo"}'),
    ('versão com texto', '{"consent_version": "segredo"}'),
    ('evento desconhecido', jsonb_build_object('events', jsonb_build_array(pg_temp.ev('x', 'segredo', now())))),
    ('evento sem chave', jsonb_build_object('events', jsonb_build_array(pg_temp.ev(null, 'pagina', now())))),
    ('funil desconhecido', '{"pages": [{"host": "a.com", "path": "/", "funnel": "segredo", "source": "auto"}]}'),
    ('tipo de entrada', '{"entry": {"kind": "segredo"}}')) as t(nome, muda) loop
    begin
      perform public.journey_ingest(ta, pg_temp.corpo('d0d0d', 'd1', t0, v_caso.muda));
      v_msg := 'aceito';
    exception when others then
      v_msg := sqlerrm;
    end;
    perform pg_temp.espera(v_msg = 'corpo_invalido', format('ingest: %s torto → %s', v_caso.nome, v_msg));
  end loop;

  -- Texto gigante e valor fora da coluna não derrubam o pacote.
  select * into v_r from public.journey_ingest(ta, pg_temp.corpo('e0e0e', 'e1', t0, jsonb_build_object(
    'entry', jsonb_build_object('landing_host', 'loja-exemplo.com.br', 'landing_path', '/', 'gclid', repeat('é', 9000), 'fbp', repeat('é', 9000)),
    'events', jsonb_build_array(pg_temp.ev('ev-e1', 'produto', t0, '/' || repeat('é', 9000), repeat('é', 9000))
                                || jsonb_build_object('value', 1e30, 'label', repeat('x', 9000))),
    'pages', jsonb_build_array(jsonb_build_object('host', 'loja-exemplo.com.br', 'path', '/' || repeat('é', 9000), 'funnel', null, 'source', 'auto')))));
  perform pg_temp.espera(v_r.visit_id is not null, 'ingest: texto gigante derrubou o pacote');
end $$;

-- 4b) A ordem de chegada não importa (J1b). Cada caso é um grupo de pacotes da mesma visita, gravado em todas as ordens,
--     cada ordem num navegador novo: a linha do visitante e a da visita saem iguais, e com o que se espera. `pages` e
--     `products` são conjuntos: a ordem deles é a de chegada.
create function pg_temp.entrada(p_tipo text, p_mais jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('entry', jsonb_build_object('landing_host', 'loja-exemplo.com.br', 'landing_path', '/',
    'channel', case p_tipo when 'direto' then 'Direto' else 'Instagram' end, 'kind', p_tipo) || p_mais) $$;
create function pg_temp.resp(p_resposta text, p_versao int, p_hora timestamptz default null) returns jsonb language sql as $$
  select jsonb_build_object('consent', p_resposta, 'consent_version', p_versao)
         || case when p_hora is null then '{}' else jsonb_build_object('consent_at', p_hora) end $$;
create function pg_temp.conjunto(p jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_agg(x order by x), '[]') from jsonb_array_elements(p) x $$;

do $$
declare
  ta constant uuid := '10a70000-0000-4000-8000-00000000000a';
  -- Segundo cheio: os casos de "mesmo segundo" somam frações.
  t0 constant timestamptz := date_trunc('second', now()) - interval '2 days';
  t1 constant timestamptz := t0 + interval '1 minute';
  t2 constant timestamptz := t0 + interval '2 minutes';
  t3 constant timestamptz := t0 + interval '3 minutes';
  futuro constant timestamptz := now() + interval '3 days';
  origem constant jsonb := pg_temp.entrada('pago', '{"landing_path": "/vip", "referrer_host": "l.instagram.com",
    "utm_source": "ig", "utm_medium": "paid", "utm_campaign": "c1", "campaign": "c1", "adset": "conj", "fbclid": "fb-1"}');
  direta constant jsonb := pg_temp.entrada('direto', '{"utm_content": "sobra", "fbp": "fb.1.direto", "gclid": null}');
  so_origem constant jsonb := '{"landing_path": "/vip", "referrer_host": "l.instagram.com", "channel": "Instagram", "kind": "pago",
    "utm_source": "ig", "utm_medium": "paid", "utm_campaign": "c1", "utm_term": null, "utm_content": null, "campaign": "c1",
    "adset": "conj", "ad": null, "ad_id": null, "keyword": null, "fbclid": "fb-1", "gclid": null, "gbraid": null,
    "wbraid": null, "ttclid": null, "fbc": null}';
  v_caso record;
  v_ordem record;
  v_chave text;
  v_n integer := 0;
  v_i integer;
  v_r record;
  v_g jsonb;
  v_v jsonb;
  v_um jsonb;
begin
  for v_caso in select * from (values
    -- nome, pacotes (hora + o que muda), o que se espera do visitante, o que se espera da visita
    ('aparelho: servidor sem e etiqueta com',
      jsonb_build_array(jsonb_build_object('at', t2, 'device', null), jsonb_build_object('at', t1)),
      '{"device": "celular"}'::jsonb, '{}'::jsonb),
    ('aparelho: dois no mesmo instante',
      jsonb_build_array(jsonb_build_object('at', t1, 'device', 'tablet'), jsonb_build_object('at', t1)),
      '{}', '{}'),
    ('entrada: direto e com origem',
      jsonb_build_array(jsonb_build_object('at', t1) || direta, jsonb_build_object('at', t2) || origem),
      '{}', so_origem || '{"fbp": "fb.1.direto", "pages": ["loja-exemplo.com.br/", "loja-exemplo.com.br/vip"]}'),
    ('entrada: com origem e direto depois',
      jsonb_build_array(jsonb_build_object('at', t1) || origem, jsonb_build_object('at', t2) || direta),
      '{}', so_origem),
    ('entrada: o servidor abre com origem, e a etiqueta traz fbp e o fbc do mesmo clique',
      jsonb_build_array(jsonb_build_object('at', t1) || origem,
                        jsonb_build_object('at', t2) || pg_temp.entrada('direto', '{"fbp": "fb.1.2", "fbc": "fb.1.3.fb-1"}')),
      '{}', so_origem || '{"fbp": "fb.1.2", "fbc": "fb.1.3.fb-1"}'),
    ('entrada: fbc de outro clique não entra na origem',
      jsonb_build_array(jsonb_build_object('at', t1) || origem,
                        jsonb_build_object('at', t2) || pg_temp.entrada('direto', '{"fbp": "fb.1.2", "fbc": "fb.1.3.velho"}')),
      '{}', so_origem || '{"fbp": "fb.1.2"}'),
    ('entrada: cada uma com o seu fbp, vale o da que tem origem',
      jsonb_build_array(jsonb_build_object('at', t1) || direta,
                        jsonb_build_object('at', t2) || pg_temp.entrada('grupo', '{"fbp": "fb.1.grupo"}')),
      '{}', '{"kind": "grupo", "fbp": "fb.1.grupo", "utm_content": null}'),
    ('entrada: vazia e com origem',
      jsonb_build_array(jsonb_build_object('at', t1), jsonb_build_object('at', t2) || origem), '{}', so_origem),
    ('entrada: vazia e direto',
      jsonb_build_array(jsonb_build_object('at', t1), jsonb_build_object('at', t2) || direta), '{}',
      '{"kind": "direto", "landing_path": "/", "fbp": "fb.1.direto"}'),
    ('entrada: indefinido (só fbclid) é origem',
      jsonb_build_array(jsonb_build_object('at', t1) || direta, jsonb_build_object('at', t2) || pg_temp.entrada('indefinido', '{"fbclid": "fb-2"}')),
      '{}', '{"kind": "indefinido", "fbclid": "fb-2", "fbp": "fb.1.direto", "utm_content": null}'),
    ('entrada: vazia, direto e com origem',
      jsonb_build_array(jsonb_build_object('at', t1), jsonb_build_object('at', t2) || direta, jsonb_build_object('at', t3) || origem),
      '{}', so_origem),
    ('resposta: velha em pacote novo não desfaz a nova',
      jsonb_build_array(jsonb_build_object('at', t3) || pg_temp.resp('pode', 1, t0), jsonb_build_object('at', t2) || pg_temp.resp('so_medir', 1, t1)),
      jsonb_build_object('consent', 'so_medir', 'consent_at', t1, 'consent_version', 1), '{"consent": "so_medir"}'),
    ('resposta: "pode" mais novo vence o "só medir"',
      jsonb_build_array(jsonb_build_object('at', t3) || pg_temp.resp('so_medir', 1, t0), jsonb_build_object('at', t2) || pg_temp.resp('pode', 2, t1)),
      jsonb_build_object('consent', 'pode', 'consent_at', t1, 'consent_version', 2), '{"consent": "pode"}'),
    ('resposta: o silêncio mais novo não tira a vez do "pode"',
      jsonb_build_array(jsonb_build_object('at', t0) || pg_temp.resp('so_medir', 1), jsonb_build_object('at', t1) || pg_temp.resp('pode', 1),
                        jsonb_build_object('at', t3)),
      jsonb_build_object('consent', 'pode', 'consent_at', t1), '{"consent": "pode"}'),
    ('resposta: empate vale "só medir"',
      jsonb_build_array(jsonb_build_object('at', t3) || pg_temp.resp('pode', 1, t1), jsonb_build_object('at', t2) || pg_temp.resp('so_medir', 1, t1)),
      jsonb_build_object('consent', 'so_medir', 'consent_at', t1), '{"consent": "so_medir"}'),
    ('resposta: mesmo segundo, um com fração (sem ct) e outro sem',
      jsonb_build_array(jsonb_build_object('at', t1 + interval '900 milliseconds') || pg_temp.resp('pode', 1),
                        jsonb_build_object('at', t2) || pg_temp.resp('so_medir', 1, t1)),
      jsonb_build_object('consent', 'so_medir', 'consent_at', t1), '{"consent": "so_medir"}'),
    ('resposta: futuro vale agora, e aí empata',
      jsonb_build_array(jsonb_build_object('at', t1) || pg_temp.resp('pode', 1, futuro), jsonb_build_object('at', t2) || pg_temp.resp('so_medir', 1, now())),
      jsonb_build_object('consent', 'so_medir', 'consent_at', now()), '{"consent": "so_medir"}'),
    ('resposta: sem ct vale a hora do pacote',
      jsonb_build_array(jsonb_build_object('at', t1) || pg_temp.resp('so_medir', 1), jsonb_build_object('at', t2) || pg_temp.resp('pode', 1)),
      jsonb_build_object('consent', 'pode', 'consent_at', t2), '{"consent": "pode"}'),
    ('resposta: a mesma, repetida sem ct',
      jsonb_build_array(jsonb_build_object('at', t1) || pg_temp.resp('pode', 1), jsonb_build_object('at', t2) || pg_temp.resp('pode', 1)),
      jsonb_build_object('consent', 'pode', 'consent_at', t2, 'consent_version', 1), '{"consent": "pode"}'),
    ('resposta: "só medir" sem versão (GPC) e "pode" com versão, mais velho',
      jsonb_build_array(jsonb_build_object('at', t2) || pg_temp.resp('so_medir', null), jsonb_build_object('at', t1) || pg_temp.resp('pode', 3)),
      jsonb_build_object('consent', 'so_medir', 'consent_at', t2, 'consent_version', 3), '{"consent": "so_medir"}'),
    ('resposta: "pode" de duas versões e o GPC por cima',
      jsonb_build_array(jsonb_build_object('at', t1) || pg_temp.resp('pode', 3), jsonb_build_object('at', t2) || pg_temp.resp('pode', 4),
                        jsonb_build_object('at', t3) || pg_temp.resp('so_medir', null)),
      jsonb_build_object('consent', 'so_medir', 'consent_at', t3, 'consent_version', 4), '{"consent": "so_medir"}'),
    ('resposta: "pode" sem versão não herda a de outro',
      jsonb_build_array(jsonb_build_object('at', t2) || pg_temp.resp('pode', null), jsonb_build_object('at', t1) || pg_temp.resp('pode', 3)),
      '{"consent": "pode", "consent_version": null}', '{"consent": "pode"}'),
    ('resposta: "pode" na mesma hora com duas versões vale a menor',
      jsonb_build_array(jsonb_build_object('at', t1) || pg_temp.resp('pode', 4, t1), jsonb_build_object('at', t2) || pg_temp.resp('pode', 3, t1)),
      '{"consent": "pode", "consent_version": 3}', '{"consent": "pode"}'),
    ('resposta e silêncio',
      jsonb_build_array(jsonb_build_object('at', t2), jsonb_build_object('at', t1) || pg_temp.resp('so_medir', 1, t0)),
      jsonb_build_object('consent', 'so_medir', 'consent_at', t0), '{"consent": "so_medir"}')
  ) as t(nome, pacotes, visitante, visita) loop
    v_um := null;
    for v_ordem in
      with recursive o(caminho) as (
        select array[]::integer[]
        union all
        select o.caminho || n from o, generate_series(0, jsonb_array_length(v_caso.pacotes) - 1) n where n <> all (o.caminho))
      select caminho from o where cardinality(caminho) = jsonb_array_length(v_caso.pacotes) order by caminho
    loop
      v_n := v_n + 1;
      v_chave := 'b1b' || lpad(v_n::text, 4, '0');
      foreach v_i in array v_ordem.caminho loop
        select * into v_r from public.journey_ingest(ta, pg_temp.corpo(v_chave, v_chave, t0, v_caso.pacotes -> v_i));
        perform pg_temp.espera(v_r.visit_id is not null, format('ordem: %s: pacote %s não gravou', v_caso.nome, v_i));
      end loop;
      select to_jsonb(g) - array['id', 'visitor_key', 'code'] into v_g from public.journey_visitors g where g.id = v_r.visitor_id;
      select to_jsonb(v) - array['id', 'visitor_id', 'visit_key']
             || jsonb_build_object('pages', pg_temp.conjunto(to_jsonb(v.pages)), 'products', pg_temp.conjunto(to_jsonb(v.products)))
        into v_v from public.journey_visits v where v.id = v_r.visit_id;
      perform pg_temp.espera(v_g @> v_caso.visitante and v_v @> v_caso.visita,
        format('ordem: %s, em %s → %s %s', v_caso.nome, v_ordem.caminho, v_g, v_v));
      perform pg_temp.espera(v_um is null or v_um = v_g || jsonb_build_object('visita', v_v),
        format('ordem: %s: em %s a linha é outra: %s / %s', v_caso.nome, v_ordem.caminho, v_um, v_g || jsonb_build_object('visita', v_v)));
      v_um := v_g || jsonb_build_object('visita', v_v);
    end loop;
  end loop;

  -- Duas entradas com origem: vale a primeira que chegou, e a segunda só completa (como no J1).
  perform public.journey_ingest(ta, pg_temp.corpo('b1bx', 'b1bx', t1, origem));
  select * into v_r from public.journey_ingest(ta, pg_temp.corpo('b1bx', 'b1bx', t2,
    pg_temp.entrada('organico', '{"channel": "Google", "utm_source": "google", "fbp": "fb.1.2"}')));
  select to_jsonb(v) into v_v from public.journey_visits v where v.id = v_r.visit_id;
  perform pg_temp.espera(v_v @> (so_origem || '{"fbp": "fb.1.2"}'), 'ordem: a segunda entrada com origem trocou a primeira');

  -- Hora da resposta que o banco não entende: corpo torto, como as outras datas (o coletor já a deixou de fora).
  for v_caso in select * from (values ('segredo'), ('infinity'), ('-infinity')) as t(hora) loop
    begin
      perform public.journey_ingest(ta, pg_temp.corpo('b1by', 'b1by', t1, pg_temp.resp('pode', 1) || jsonb_build_object('consent_at', v_caso.hora)));
      raise exception 'FALHOU: consent_at % aceito', v_caso.hora;
    exception when others then
      if sqlerrm <> 'corpo_invalido' then raise; end if;
    end;
  end loop;
end $$;

-- 5) journey_merge e journey_identify. ident() poupa os argumentos que quase nunca mudam; dono() diz de quem é a chave.
create function pg_temp.ident(p_tenant uuid, p_via text, p_chaves jsonb, p_quando timestamptz default now(),
                              p_visitante text default null, p_visita text default null, p_lead uuid default null)
returns uuid language sql as $$
  select public.journey_identify(p_tenant, pg_temp.k(p_visitante), pg_temp.k(p_visita), p_chaves, p_via, p_lead, p_quando) $$;
create function pg_temp.dono(p_tenant uuid, p_chave jsonb) returns uuid language sql as $$
  select person_id from public.journey_keys
   where tenant_id = p_tenant and kind = p_chave ->> 'tipo' and value = p_chave ->> 'valor' $$;
create function pg_temp.dividida(p_tenant uuid, p_chave jsonb) returns boolean language sql as $$
  select shared from public.journey_keys
   where tenant_id = p_tenant and kind = p_chave ->> 'tipo' and value = p_chave ->> 'valor' $$;

do $$
declare
  ta constant uuid := '10a70000-0000-4000-8000-00000000000a';
  tb constant uuid := '10a70000-0000-4000-8000-00000000000b';
  t0 constant timestamptz := now() - interval '1 day';
  h constant interval := interval '1 hour';
  v_porta text;
  v_n integer := 0;
  v_foto text;
  v_fotob text;
  v_msg text;
  v_lead uuid;
  v_leadb uuid;
  v public.journey_visits;
  v_g public.journey_visitors;
  a uuid; b uuid; c uuid; d uuid; x uuid;
begin
  -- Regra 3: ninguém com a chave forte cria; uma, é ela; mais de uma, junta, e a mais antiga fica.
  a := pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('01'), pg_temp.prov('bling', 'b-1')), t0);
  perform pg_temp.espera(a is not null and pg_temp.dono(ta, pg_temp.tel('01')) = a, 'identify: chave nova cria a pessoa');
  perform pg_temp.espera(pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.prov('bling', 'b-1')), t0) = a, 'identify: a mesma chave é a mesma pessoa');
  b := pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.tel('02'), pg_temp.prov('yampi', 'y-1')), t0 + h);
  perform pg_temp.espera(b <> a, 'identify: outro telefone é outra pessoa');
  c := pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.prov('yampi', 'y-1'), pg_temp.prov('bling', 'b-1')), t0 + 2 * h);
  perform pg_temp.espera(c = a and (select merged_into from public.journey_people where id = b) = a
    and pg_temp.dono(ta, pg_temp.tel('02')) = a and pg_temp.dono(ta, pg_temp.prov('yampi', 'y-1')) = a, 'identify: duas chaves fortes juntam na mais antiga');

  -- Regra 8: repetir não muda nada.
  v_foto := pg_temp.foto(ta);
  perform pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.prov('yampi', 'y-1'), pg_temp.prov('bling', 'b-1')), t0 + 2 * h);
  perform pg_temp.espera(pg_temp.foto(ta) = v_foto, 'identify: repetir mudou alguma coisa');

  -- Regra 2: telefone da própria loja não vira pessoa e não atrapalha a outra chave.
  update public.journey_sites set own_keys = array['1100000099'] where tenant_id = ta;
  perform pg_temp.espera(pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('99')), t0) is null
    and pg_temp.dono(ta, pg_temp.tel('99')) is null, 'identify: telefone da loja virou pessoa');
  perform pg_temp.espera(pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('99'), pg_temp.tel('01')), t0) = a, 'identify: telefone da loja atrapalhou');

  -- Regra 4: e-mail livre fica; de pessoa sem telefone junta; de pessoa com outro telefone vira shared.
  c := pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.mail('e1')), t0);
  d := pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('03'), pg_temp.mail('e1')), t0 + h);
  perform pg_temp.espera(d = c and pg_temp.dono(ta, pg_temp.tel('03')) = c and not pg_temp.dividida(ta, pg_temp.mail('e1')),
    'identify: e-mail de pessoa sem telefone deveria juntar');
  d := pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('04')), t0);
  x := pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('04'), pg_temp.mail('e1')), t0 + h);
  perform pg_temp.espera(x = d and d <> c and pg_temp.dividida(ta, pg_temp.mail('e1')) and pg_temp.dono(ta, pg_temp.tel('03')) = c,
    'identify: e-mail de quem tem outro telefone deveria virar shared');
  perform pg_temp.espera(pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.mail('e1')), t0 + h) is null, 'identify: e-mail shared identificou alguém');

  -- Regra 5: porta em que a pessoa digita não junta, não toma e não marca.
  foreach v_porta in array array['cadastro', 'formulario', 'chat'] loop
    v_n := v_n + 1;
    -- (i) e-mail de pessoa sem telefone, com telefone de outra pessoa.
    a := pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.mail('f' || v_n)), t0);
    b := pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('1' || v_n)), t0);
    x := pg_temp.ident(ta, v_porta, jsonb_build_array(pg_temp.tel('1' || v_n), pg_temp.mail('f' || v_n)), t0 + h);
    perform pg_temp.espera(x = b and a <> b and pg_temp.dono(ta, pg_temp.mail('f' || v_n)) = a
      and not pg_temp.dividida(ta, pg_temp.mail('f' || v_n))
      and (select count(*) from public.journey_people where id in (a, b) and merged_into is null) = 2, v_porta || ': juntou ou tomou o e-mail');
    -- (ii) e-mail de quem tem outro telefone.
    c := pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('2' || v_n), pg_temp.mail('d' || v_n)), t0);
    x := pg_temp.ident(ta, v_porta, jsonb_build_array(pg_temp.tel('1' || v_n), pg_temp.mail('d' || v_n)), t0 + h);
    perform pg_temp.espera(x = b and pg_temp.dono(ta, pg_temp.mail('d' || v_n)) = c and not pg_temp.dividida(ta, pg_temp.mail('d' || v_n)),
      v_porta || ': marcou shared ou trocou de dono');
    -- (iii) telefone novo com e-mail alheio: pessoa nova, e o e-mail fica onde está. Só o e-mail: a pessoa dele.
    x := pg_temp.ident(ta, v_porta, jsonb_build_array(pg_temp.tel('3' || v_n), pg_temp.mail('d' || v_n)), t0 + h);
    perform pg_temp.espera(x not in (a, b, c) and pg_temp.dono(ta, pg_temp.mail('d' || v_n)) = c, v_porta || ': telefone novo entrou na pessoa do e-mail');
    perform pg_temp.espera(pg_temp.ident(ta, v_porta, jsonb_build_array(pg_temp.mail('d' || v_n)), t0 + h) = c, v_porta || ': só o e-mail');
    -- (iv) dois telefones com dono, na mesma chamada.
    x := pg_temp.ident(ta, v_porta, jsonb_build_array(pg_temp.tel('1' || v_n), pg_temp.tel('2' || v_n)), t0 + h);
    perform pg_temp.espera(x in (b, c) and pg_temp.dono(ta, pg_temp.tel('1' || v_n)) = b and pg_temp.dono(ta, pg_temp.tel('2' || v_n)) = c,
      v_porta || ': dois telefones juntaram');
  end loop;

  -- Regra 6: a sexta chave não junta e marca shared a chave de provedor.
  for v_n in 1..5 loop
    a := pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.prov('bling', 'loja'), pg_temp.tel('4' || v_n)), t0);
  end loop;
  perform pg_temp.espera((select count(*) from public.journey_keys where person_id = a and kind = 'telefone') = 5, 'identify: cinco telefones cabem');
  b := pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.prov('bling', 'loja'), pg_temp.tel('46')), t0);
  perform pg_temp.espera(b <> a and pg_temp.dono(ta, pg_temp.tel('46')) = b and pg_temp.dividida(ta, pg_temp.prov('bling', 'loja'))
    and pg_temp.dono(ta, pg_temp.tel('41')) = a, 'identify: o sexto telefone entrou');
  perform pg_temp.espera(pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.prov('bling', 'loja'), pg_temp.tel('46')), t0) = b, 'identify: repetir a sexta');
  -- Duas pessoas que somam seis: não se juntam, e o provedor que as ligou não liga mais.
  c := pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.prov('yampi', 'y-6'), pg_temp.tel('41')), t0);
  x := pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.prov('yampi', 'y-6'), pg_temp.tel('46')), t0);
  perform pg_temp.espera(c = a and x = b and pg_temp.dividida(ta, pg_temp.prov('yampi', 'y-6')), 'identify: junção acima do teto');
  -- Seis e-mails, idem.
  for v_n in 1..5 loop
    a := pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.prov('yampi', 'y-7'), pg_temp.mail('a' || v_n)), t0);
  end loop;
  b := pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.prov('yampi', 'y-7'), pg_temp.mail('a6')), t0);
  perform pg_temp.espera(b <> a and pg_temp.dividida(ta, pg_temp.prov('yampi', 'y-7'))
    and (select count(*) from public.journey_keys where person_id = a and kind = 'email') = 5, 'identify: o sexto e-mail entrou');

  -- Regra 7: duas clientes no mesmo celular. Ana se cadastra na visita v1; Bia, na v2.
  perform public.journey_ingest(ta, pg_temp.corpo('ccccc', 'v0', t0));
  perform public.journey_ingest(ta, pg_temp.corpo('ccccc', 'v1', t0 + h));
  a := pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('51')), t0 + h, 'ccccc', 'v1');
  perform pg_temp.espera((select count(*) from public.journey_visits where tenant_id = ta and person_id = a and person_via = 'cadastro'
    and visit_key in (pg_temp.k('v0'), pg_temp.k('v1'))) = 2, 'identify: a visita anterior sem pessoa deveria virar dela');
  perform public.journey_ingest(ta, pg_temp.corpo('ccccc', 'v2', t0 + 2 * h));
  b := pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('52')), t0 + 2 * h, 'ccccc', 'v2');
  select * into v_g from public.journey_visitors where tenant_id = ta and visitor_key = pg_temp.k('ccccc');
  perform pg_temp.espera(a <> b and v_g.person_id = b
    and (select count(*) from public.journey_visits where tenant_id = ta and person_id = a) = 2
    and (select person_id from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('v2')) = b, 'identify: duas clientes no mesmo celular');
  -- Chamada velha repetida depois da nova não desfaz.
  v_foto := pg_temp.foto(ta);
  perform pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('51')), t0 + h, 'ccccc', 'v1');
  perform pg_temp.espera(pg_temp.foto(ta) = v_foto, 'identify: chamada velha desfez a nova');
  -- Prova melhor da mesma pessoa sobe, só nas visitas dela; pior não desce.
  perform pg_temp.ident(ta, 'codigo', jsonb_build_array(pg_temp.tel('52')), t0 + 3 * h, 'ccccc', 'v2');
  select * into v_g from public.journey_visitors where tenant_id = ta and visitor_key = pg_temp.k('ccccc');
  perform pg_temp.espera(v_g.person_via = 'codigo'
    and (select person_via from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('v2')) = 'codigo'
    and (select person_via from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('v1')) = 'cadastro', 'identify: o código deveria subir a via');
  perform pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('52')), t0 + 4 * h, 'ccccc', 'v2');
  select * into v_g from public.journey_visitors where tenant_id = ta and visitor_key = pg_temp.k('ccccc');
  select * into v from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('v2');
  perform pg_temp.espera(v_g.person_via = 'codigo' and v.person_via = 'codigo' and v_g.person_at = t0 + 4 * h, 'identify: o cadastro desceu a via');
  -- Telefone digitado errado na primeira vez, na mesma visita: a última prova conserta.
  x := pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('53')), t0 + 5 * h, 'ccccc', 'v2');
  perform pg_temp.espera((select person_id from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('v2')) = x, 'identify: a última prova vale');
  -- Visita de outro visitante não muda de pessoa; visitante que não existe não derruba.
  perform pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('54')), t0 + 6 * h, 'c0c0c', 'v2');
  perform pg_temp.espera((select person_id from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('v2')) = x, 'identify: mexeu na visita de outro visitante');
  perform pg_temp.espera(pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('54')), t0 + 6 * h, 'nnnnn', 'n1') is not null, 'identify: visitante desconhecido');

  -- Lead: só o da loja, e o primeiro fica.
  insert into public.leads (tenant_id, phone) values (ta, '+5511900000000') returning id into v_lead;
  insert into public.leads (tenant_id, phone) values (tb, '+5511900000000') returning id into v_leadb;
  x := pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('55')), t0, null, null, v_leadb);
  perform pg_temp.espera((select lead_id from public.journey_people where id = x) is null, 'identify: gravou lead de outra loja');
  perform pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('55')), t0, null, null, v_lead);
  perform pg_temp.espera((select lead_id from public.journey_people where id = x) = v_lead, 'identify: não gravou o lead');

  -- Loja B com o mesmo telefone, o mesmo provedor e a mesma chave de visitante: nada da A aparece nem muda.
  v_foto := pg_temp.foto(ta);
  x := pg_temp.ident(tb, 'bling', jsonb_build_array(pg_temp.tel('52'), pg_temp.prov('bling', 'b-1')), now(), 'ccccc', 'v2');
  perform pg_temp.espera(pg_temp.foto(ta) = v_foto and (select tenant_id from public.journey_people where id = x) = tb
    and not exists (select 1 from public.journey_keys where tenant_id = ta and person_id = x), 'identify: a loja B mexeu na A');

  -- Chave ou via torta: recusada sem repetir o valor.
  foreach v_msg in array array['[{"tipo": "telefone", "valor": "+5511900000000"}]', '[{"tipo": "email", "valor": "ana@exemplo.com.br"}]',
                               '[{"tipo": "cpf", "valor": "1"}]', '[{"tipo": "telefone"}]', '{"tipo": "telefone"}'] loop
    begin
      perform pg_temp.ident(ta, 'bling', v_msg::jsonb);
      v_msg := 'aceito';
    exception when others then
      v_msg := sqlerrm;
    end;
    perform pg_temp.espera(v_msg = 'chave_invalida', 'identify: chave torta → ' || v_msg);
  end loop;
  begin
    perform pg_temp.ident(ta, 'palpite', jsonb_build_array(pg_temp.tel('01')));
    v_msg := 'aceito';
  exception when others then
    v_msg := sqlerrm;
  end;
  perform pg_temp.espera(v_msg = 'via_invalida', 'identify: via torta → ' || v_msg);

  -- journey_merge direto: nada se perde, trocadas, a mesma dos dois lados, já junta antes, e de outra loja.
  a := pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('61')), t0 + h);
  b := pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('62')), t0, null, null, v_lead);
  c := pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('63')), t0);
  perform public.journey_ingest(ta, pg_temp.corpo('mmmmm', 'm1', t0));
  perform pg_temp.ident(ta, 'codigo', jsonb_build_array(pg_temp.tel('62')), t0, 'mmmmm', 'm1');
  perform pg_temp.espera(public.journey_merge(ta, a, b) = a, 'merge: devolve quem ficou');
  select * into v from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('m1');
  select * into v_g from public.journey_visitors where tenant_id = ta and visitor_key = pg_temp.k('mmmmm');
  perform pg_temp.espera(v.person_id = a and v.person_via = 'codigo' and v_g.person_id = a and pg_temp.dono(ta, pg_temp.tel('62')) = a
    and (select first_seen_at = t0 and lead_id = v_lead from public.journey_people where id = a), 'merge: perdeu visita, chave, lead ou data');
  v_foto := pg_temp.foto(ta);
  perform pg_temp.espera(public.journey_merge(ta, b, a) = a and public.journey_merge(ta, a, a) = a and public.journey_merge(ta, a, b) = a
    and public.journey_merge(ta, b, b) = a and pg_temp.foto(ta) = v_foto, 'merge: trocadas ou repetidas mudaram alguma coisa');
  perform pg_temp.espera(public.journey_merge(ta, c, b) = c and pg_temp.dono(ta, pg_temp.tel('61')) = c
    and pg_temp.dono(ta, pg_temp.tel('62')) = c, 'merge: quem já foi juntada leva a pessoa inteira');
  perform pg_temp.espera(public.journey_merge(ta, b, a) = c, 'merge: a corrente chega em quem ficou');
  v_foto := pg_temp.foto(ta);
  v_fotob := pg_temp.foto(tb);
  foreach d in array array[x, gen_random_uuid()] loop
    begin
      perform public.journey_merge(ta, c, d);
      v_msg := 'aceito';
    exception when others then
      v_msg := sqlerrm;
    end;
    perform pg_temp.espera(v_msg = 'pessoa_nao_encontrada', 'merge: pessoa de outra loja → ' || v_msg);
  end loop;
  perform pg_temp.espera(pg_temp.foto(ta) = v_foto and pg_temp.foto(tb) = v_fotob, 'merge: recusa mudou alguma coisa');

  -- Quem foi juntada não tem mais nada, e toda corrente termina.
  perform pg_temp.espera(not exists (
    select 1 from public.journey_people p where p.tenant_id = ta and p.merged_into is not null and (
      exists (select 1 from public.journey_keys k where k.person_id = p.id)
      or exists (select 1 from public.journey_visitors g where g.person_id = p.id)
      or exists (select 1 from public.journey_visits w where w.person_id = p.id))), 'merge: sobrou coisa em quem saiu');
end $$;

-- 6) journey_forget e journey_clean.
do $$
declare
  ta constant uuid := '10a70000-0000-4000-8000-00000000000a';
  tb constant uuid := '10a70000-0000-4000-8000-00000000000b';
  t0 constant timestamptz := now() - interval '1 hour';
  velho constant timestamptz := now() - interval '500 days';
  v_foto text;
  v_msg text;
  v_n integer;
  v_r jsonb;
  v public.journey_visits;
  v_g public.journey_visitors;
  a uuid; b uuid; c uuid;
begin
  -- Esquecer pela pessoa que já tinha sido juntada: vai a corrente inteira.
  perform public.journey_ingest(ta, pg_temp.corpo('fffff', 'f1', t0, jsonb_build_object('city', 'São Paulo', 'region', 'SP',
    'entry', jsonb_build_object('utm_campaign', 'c9', 'fbclid', 'x', 'gclid', 'x', 'gbraid', 'x', 'wbraid', 'x', 'ttclid', 'x', 'fbc', 'x', 'fbp', 'x'),
    'events', jsonb_build_array(pg_temp.ev('ev-f1', 'pagina', t0)))));
  a := pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('71'), pg_temp.mail('c7')), t0, 'fffff', 'f1');
  b := pg_temp.ident(ta, 'bling', jsonb_build_array(pg_temp.tel('72')), t0);
  perform public.journey_merge(ta, b, a);
  c := pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('73')), t0);
  v_foto := pg_temp.foto(ta);
  perform pg_temp.espera(not public.journey_forget(tb, a) and pg_temp.foto(ta) = v_foto, 'forget: a loja B esqueceu pessoa da A');
  perform pg_temp.espera(public.journey_forget(ta, a), 'forget: devolve verdadeiro');
  perform pg_temp.espera(not exists (select 1 from public.journey_people where id in (a, b))
    and not exists (select 1 from public.journey_keys where person_id in (a, b))
    and pg_temp.dono(ta, pg_temp.tel('71')) is null and pg_temp.dono(ta, pg_temp.tel('72')) is null, 'forget: sobrou pessoa ou chave');
  select * into v from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('f1');
  select * into v_g from public.journey_visitors where id = v.visitor_id;
  perform pg_temp.espera(v.person_id is null and v.person_via is null and v.person_at is null
    and num_nonnulls(v.fbclid, v.gclid, v.gbraid, v.wbraid, v.ttclid, v.fbc, v.fbp, v.city, v.region) = 0, 'forget: sobrou clique, cidade ou ligação na visita');
  perform pg_temp.espera(v.utm_campaign = 'c9' and v.did = array['pagina'], 'forget: a visita tinha de continuar contando');
  perform pg_temp.espera(v_g.visitor_key <> pg_temp.k('fffff') and v_g.person_id is null and v_g.person_via is null and v_g.person_at is null
    and v_g.code = upper(left(v_g.visitor_key, 5)), 'forget: a chave do navegador não mudou');
  perform pg_temp.espera(exists (select 1 from public.journey_people where id = c), 'forget: levou outra pessoa junto');
  v_foto := pg_temp.foto(ta);
  perform pg_temp.espera(not public.journey_forget(ta, a) and not public.journey_forget(ta, b) and pg_temp.foto(ta) = v_foto, 'forget: a segunda vez devolve falso');

  -- Faxina. O banco pode ter dado de verdade das outras lojas: conta só o que é daqui.
  delete from public.journey_visitors where tenant_id in (ta, tb);
  perform public.journey_ingest(ta, pg_temp.corpo('aaaaa', 'g1', velho, jsonb_build_object('events', jsonb_build_array(pg_temp.ev('ev-g1', 'pagina', velho)))));
  perform public.journey_ingest(ta, pg_temp.corpo('bbbbb', 'g2', velho, '{"consent": "so_medir", "consent_version": 1}'));
  perform public.journey_ingest(ta, pg_temp.corpo('ddddd', 'g3', now() - interval '100 days', jsonb_build_object('events', jsonb_build_array(
    pg_temp.ev('ev-g3', 'produto', now() - interval '100 days'), pg_temp.ev('ev-g4', 'sacola', now() - interval '89 days')))));
  perform pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('81')), velho, 'bbbbb', 'g2');
  v_r := public.journey_clean(90, 400, 100000);
  perform pg_temp.espera((v_r ->> 'eventos')::int >= 2 and (v_r ->> 'visitas')::int >= 2 and (v_r ->> 'visitantes')::int >= 1, 'clean: devolve o que apagou: ' || v_r::text);
  perform pg_temp.espera(not exists (select 1 from public.journey_visitors where tenant_id = ta and visitor_key = pg_temp.k('aaaaa'))
    and not exists (select 1 from public.journey_visits where tenant_id = ta and visit_key in (pg_temp.k('g1'), pg_temp.k('g2'))), 'clean: sobrou visita velha');
  perform pg_temp.espera((select consent from public.journey_visitors where tenant_id = ta and visitor_key = pg_temp.k('bbbbb')) = 'so_medir'
    and pg_temp.dono(ta, pg_temp.tel('81')) is not null, 'clean: apagou quem respondeu "só medir"');
  select * into v from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('g3');
  perform pg_temp.espera(v.did = array['produto', 'sacola']
    and (select array_agg(event_key) from public.journey_events where tenant_id = ta) = array['ev-g4'], 'clean: visita nova ou evento novo sumiu, ou did mudou');
  perform pg_temp.espera(public.journey_clean(90, 400, 100000) = '{"eventos": 0, "visitas": 0, "visitantes": 0, "vendas": 0, "paginas": 0, "termos": 0, "cliques": 0, "conversoes": 0, "buscas": 0, "conversas": 0}', 'clean: a segunda vez devolve zero');

  -- O limite vale por tipo; prazo torto não apaga tudo.
  perform public.journey_ingest(ta, pg_temp.corpo('h' || n, 'h' || n, velho)) from generate_series(1, 3) n;
  v_r := public.journey_clean(90, 400, 2);
  perform pg_temp.espera((v_r ->> 'visitas')::int = 2 and (select count(*) from public.journey_visits where tenant_id = ta and visit_key like 'h%') = 1, 'clean: limite');
  for v_n in 1..3 loop
    begin
      perform public.journey_clean(case v_n when 1 then 0 when 2 then null else 90 end, case v_n when 3 then 0 else 400 end, 10);
      v_msg := 'aceito';
    exception when others then
      v_msg := sqlerrm;
    end;
    perform pg_temp.espera(v_msg = 'prazo_invalido', 'clean: prazo torto → ' || v_msg);
  end loop;
end $$;

-- 7) Casos que a revisão do PR achou: cada um já falhou ou já passou sem prova.
do $$
declare
  ta constant uuid := '10a70000-0000-4000-8000-00000000000a';
  t0 constant timestamptz := now() - interval '1 day';
  h constant interval := interval '1 hour';
  v_foto text;
  v_msg text;
  v_n integer;
  v_c jsonb;
  v_r record;
  v public.journey_visits;
  v_g public.journey_visitors;
  a uuid; b uuid; c uuid;
begin
  -- Pessoa unida à mão acima do teto continua sendo reconhecida pelo provedor; o telefone a mais é que não entra.
  for v_n in 1..3 loop
    a := pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.prov('yampi', 'z-1'), jsonb_build_object('tipo', 'telefone', 'valor', '110000020' || v_n)), t0);
    b := pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.prov('yampi', 'z-2'), jsonb_build_object('tipo', 'telefone', 'valor', '110000021' || v_n)), t0 + h);
  end loop;
  perform public.journey_merge(ta, a, b);
  v_foto := pg_temp.foto(ta);
  perform pg_temp.espera(pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.prov('yampi', 'z-1')), t0) = a and pg_temp.foto(ta) = v_foto,
    'identify: seis telefones unidos à mão queimaram a chave de provedor');
  b := pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.prov('yampi', 'z-1'), jsonb_build_object('tipo', 'telefone', 'valor', '1100000220')), t0);
  perform pg_temp.espera(b <> a and pg_temp.dividida(ta, pg_temp.prov('yampi', 'z-1')), 'identify: o sétimo telefone entrou');

  -- Regra 8 com o teto: a mesma chamada duas vezes, com telefone ou e-mail sobrando.
  v_c := (select jsonb_agg(jsonb_build_object('tipo', 'telefone', 'valor', '110000030' || n)) from generate_series(1, 6) n) || pg_temp.prov('yampi', 'z-3');
  a := pg_temp.ident(ta, 'yampi', v_c, t0);
  v_foto := pg_temp.foto(ta);
  perform pg_temp.espera(pg_temp.ident(ta, 'yampi', v_c, t0) = a and pg_temp.foto(ta) = v_foto, 'identify: repetir com seis telefones mudou');
  a := pg_temp.ident(ta, 'yampi', (select jsonb_agg(pg_temp.mail('b' || n)) from generate_series(1, 5) n), t0);
  v_c := jsonb_build_array(pg_temp.prov('yampi', 'z-4'), jsonb_build_object('tipo', 'telefone', 'valor', '1100000401'), pg_temp.mail('b1'), pg_temp.mail('b9'));
  b := pg_temp.ident(ta, 'yampi', v_c, t0 + h);
  v_foto := pg_temp.foto(ta);
  perform pg_temp.espera(b = a and pg_temp.ident(ta, 'yampi', v_c, t0 + h) = a and pg_temp.foto(ta) = v_foto, 'identify: repetir com e-mail sobrando mudou');

  -- E-mail só digitado num formulário aberto não é prova: não junta duas pessoas nem depois, por uma porta forte.
  a := pg_temp.ident(ta, 'yampi', jsonb_build_array(jsonb_build_object('tipo', 'telefone', 'valor', '1100000501'), pg_temp.prov('yampi', 'x-1')), t0);
  perform pg_temp.ident(ta, 'formulario', jsonb_build_array(jsonb_build_object('tipo', 'telefone', 'valor', '1100000501'), pg_temp.mail('ab1')), t0);
  b := pg_temp.ident(ta, 'instagram', jsonb_build_array(pg_temp.prov('instagram', 'x-2')), t0);
  c := pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.prov('instagram', 'x-2'), pg_temp.mail('ab1')), t0 + h);
  perform pg_temp.espera(c = b and a <> b and pg_temp.dividida(ta, pg_temp.mail('ab1'))
    and (select count(*) from public.journey_people where id in (a, b) and merged_into is null) = 2, 'identify: e-mail plantado em formulário juntou duas pessoas');
  -- Quem só deixou o e-mail e depois comprou com ele é a mesma pessoa; e a prova forte confirma o que foi digitado.
  a := pg_temp.ident(ta, 'formulario', jsonb_build_array(pg_temp.mail('ab2')), t0);
  b := pg_temp.ident(ta, 'bling', jsonb_build_array(jsonb_build_object('tipo', 'telefone', 'valor', '1100000502'), pg_temp.mail('ab2')), t0 + h);
  perform pg_temp.espera(a = b and (select source from public.journey_keys where tenant_id = ta and kind = 'email' and value = pg_temp.mail('ab2') ->> 'valor') = 'bling',
    'identify: só o e-mail no formulário e depois a compra');
  -- Cinco e-mails inventados no telefone de alguém não ocupam o lugar da prova forte.
  for v_n in 1..6 loop
    a := pg_temp.ident(ta, 'formulario', jsonb_build_array(jsonb_build_object('tipo', 'telefone', 'valor', '1100000503'), pg_temp.mail('ac' || v_n)), t0);
  end loop;
  perform pg_temp.espera((select count(*) from public.journey_keys where person_id = a and kind = 'email') = 5, 'identify: e-mails digitados sem teto');
  b := pg_temp.ident(ta, 'yampi', jsonb_build_array(jsonb_build_object('tipo', 'telefone', 'valor', '1100000503'), pg_temp.prov('yampi', 'x-3'), pg_temp.mail('ad1')), t0 + h);
  perform pg_temp.espera(b = a and pg_temp.ident(ta, 'yampi', jsonb_build_array(pg_temp.prov('yampi', 'x-3')), t0 + h) = a
    and pg_temp.dono(ta, pg_temp.mail('ad1')) = a, 'identify: e-mails digitados queimaram a chave de provedor');

  -- Teto na junção por e-mail: quatro e-mails sem telefone, com dois de quem tem telefone.
  a := pg_temp.ident(ta, 'yampi', (select jsonb_agg(pg_temp.mail('c' || n)) from generate_series(1, 4) n), t0);
  b := pg_temp.ident(ta, 'bling', jsonb_build_array(jsonb_build_object('tipo', 'telefone', 'valor', '1100000402'), pg_temp.mail('d8'), pg_temp.mail('d9')), t0);
  c := pg_temp.ident(ta, 'bling', jsonb_build_array(jsonb_build_object('tipo', 'telefone', 'valor', '1100000402'), pg_temp.mail('c1')), t0);
  perform pg_temp.espera(c = b and a <> b and pg_temp.dono(ta, pg_temp.mail('c1')) = a, 'identify: junção por e-mail passou do teto');

  -- Empate de data: a prova que chega depois vale. Data no futuro vira agora e não ganha de tudo para sempre.
  perform public.journey_ingest(ta, pg_temp.corpo('77777', 'p1', t0));
  a := pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('91')), t0, '77777', 'p1');
  b := pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('92')), t0, '77777', 'p1');
  perform pg_temp.espera((select person_id from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('p1')) = b, 'identify: empate de data');
  perform pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('91')), now() + interval '1 year', '77777', 'p1');
  perform pg_temp.espera((select person_at from public.journey_visitors where tenant_id = ta and visitor_key = pg_temp.k('77777')) = now(), 'identify: data no futuro');

  -- Esquecer a Ana num celular que hoje é da Bia: a visita da Ana não volta para ninguém.
  perform public.journey_ingest(ta, pg_temp.corpo('88888', 'q1', t0, jsonb_build_object('events', jsonb_build_array(pg_temp.ev('ev-q1', 'pagina', t0)))));
  a := pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('93')), t0, '88888', 'q1');
  perform public.journey_ingest(ta, pg_temp.corpo('88888', 'q2', t0 + h));
  b := pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('94')), t0 + h, '88888', 'q2');
  perform pg_temp.espera(public.journey_forget(ta, a), 'forget: celular dividido');
  perform pg_temp.ident(ta, 'cadastro', jsonb_build_array(pg_temp.tel('94')), t0 + 2 * h, '88888', 'q2');
  select * into v from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('q1');
  select * into v_g from public.journey_visitors where tenant_id = ta and visitor_key = pg_temp.k('88888');
  perform pg_temp.espera(v.person_id is null and v.visitor_id <> v_g.id and v_g.person_id = b
    and (select count(*) from public.journey_events where visit_id = v.id) = 1, 'forget: a visita esquecida virou de quem divide o celular');

  -- *_at guarda o menor nos quatro; pacote atrasado recua o começo; "só medir" atrasado vale.
  perform public.journey_ingest(ta, pg_temp.corpo('99999', 'r1', t0, jsonb_build_object('consent', 'pode', 'consent_version', 1, 'events', jsonb_build_array(
    pg_temp.ev('ev-r1', 'form', t0 + h), pg_temp.ev('ev-r2', 'checkout', t0 + h)))));
  perform public.journey_ingest(ta, pg_temp.corpo('99999', 'r1', t0 + 2 * h, jsonb_build_object('events', jsonb_build_array(
    pg_temp.ev('ev-r3', 'form', t0 + 2 * h), pg_temp.ev('ev-r4', 'checkout', t0 + 2 * h)))));
  perform public.journey_ingest(ta, pg_temp.corpo('99999', 'r1', t0 - h));
  select * into v from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('r1');
  perform pg_temp.espera(v.contact_at = t0 + h and v.checkout_at = t0 + h and v.started_at = t0 - h and v.last_at = t0 + 2 * h, 'ingest: *_at, começo ou fim');
  perform public.journey_ingest(ta, pg_temp.corpo('99999', 'r1', t0 + h, '{"consent": "so_medir", "consent_version": 1}'));
  perform public.journey_ingest(ta, pg_temp.corpo('99999', 'r1', t0 + h, '{"consent": "pode", "consent_version": 1}'));
  perform pg_temp.espera((select consent from public.journey_visitors where tenant_id = ta and visitor_key = pg_temp.k('99999')) = 'so_medir', 'ingest: "só medir" atrasado');

  -- Evento que já é de outra visita não conta; entrada repetida com outro endereço não entra na lista de páginas.
  v_c := jsonb_build_object('landing_host', 'loja-exemplo.com.br', 'landing_path', '/um');
  perform public.journey_ingest(ta, pg_temp.corpo('99999', 'r2', t0, jsonb_build_object('entry', v_c, 'events', jsonb_build_array(pg_temp.ev('ev-r1', 'form', t0, '/um')))));
  perform public.journey_ingest(ta, pg_temp.corpo('99999', 'r2', t0, jsonb_build_object('entry', v_c || '{"landing_path": "/dois"}')));
  select * into v from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('r2');
  perform pg_temp.espera(v.did = '{}' and v.contact_at is null and v.pages = array['loja-exemplo.com.br/um'], 'ingest: evento de outra visita ou endereço repetido');

  -- Mais corpo torto, com a mesma mensagem fixa.
  foreach v_c in array array['{"at": "2026-01-01T00:00:00+99:00"}'::jsonb, '{"at": "-infinity"}',
      jsonb_build_object('events', jsonb_build_array(pg_temp.ev('ev-nulo', 'form', null))),
      jsonb_build_object('events', jsonb_build_array(pg_temp.ev('ev-inf', 'form', '-infinity'))),
      jsonb_build_object('events', jsonb_build_array(pg_temp.ev(repeat('k', 65), 'form', t0)))] loop
    begin
      perform public.journey_ingest(ta, pg_temp.corpo('d0d0d', 'd1', t0, v_c));
      v_msg := 'aceito';
    exception when others then
      v_msg := sqlerrm;
    end;
    perform pg_temp.espera(v_msg = 'corpo_invalido', 'ingest: data ou chave torta → ' || left(v_msg, 80));
  end loop;

  -- Visita que começou há muito e continuou até ontem fica.
  perform public.journey_ingest(ta, pg_temp.corpo('66666', 's1', now() - interval '500 days'));
  perform public.journey_ingest(ta, pg_temp.corpo('66666', 's1', t0));
  perform public.journey_clean(90, 400, 100000);
  perform pg_temp.espera(exists (select 1 from public.journey_visits where tenant_id = ta and visit_key = pg_temp.k('s1')), 'clean: apagou visita com last_at novo');
end $$;

-- 8) As funções: assinatura, search_path vazio, EXECUTE só do service_role.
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

-- 9) Membro da loja A lê a A e não vê a B; quem não é membro de nenhuma não lê nada.
insert into auth.users (id) values ('10a70000-0000-4000-8000-0000000000d1');
insert into public.memberships (tenant_id, user_id, accepted_at)
values ('10a70000-0000-4000-8000-00000000000a', '10a70000-0000-4000-8000-0000000000d1', now());
insert into public.journey_sites (tenant_id, site_key) values ('10a70000-0000-4000-8000-00000000000b', 'gs_10a7000000000001');
do $$
declare
  ta constant uuid := '10a70000-0000-4000-8000-00000000000a';
  tb constant uuid := '10a70000-0000-4000-8000-00000000000b';
  v_t text;
  v_a bigint;
  v_b bigint;
  v_user text;
begin
  perform pg_temp.ident(tb, 'bling', jsonb_build_array(pg_temp.tel('01')));
  perform public.journey_ingest(tb, pg_temp.corpo('55555', 'x1', now(), jsonb_build_object(
    'events', jsonb_build_array(pg_temp.ev('ev-u1', 'pagina', now())),
    'pages', jsonb_build_array(jsonb_build_object('host', 'loja-exemplo.com.br', 'path', '/', 'funnel', null, 'source', 'auto')))));
  foreach v_user in array array['10a70000-0000-4000-8000-0000000000d1', '10a70000-0000-4000-8000-0000000000d2'] loop
    perform set_config('request.jwt.claim.sub', v_user, true),
            set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    foreach v_t in array array['journey_sites', 'journey_visitors', 'journey_visits', 'journey_events', 'journey_people', 'journey_keys', 'journey_pages'] loop
      execute format('select count(*) from public.%I where tenant_id = $1', v_t) into v_b using tb;
      if (v_b = 0) is not false then raise exception 'FALHOU: a prova de leitura precisa de linha da loja B em %', v_t; end if;
      set local role authenticated;
      execute format('select count(*) filter (where tenant_id = $1), count(*) filter (where tenant_id <> $1) from public.%I', v_t)
        into v_a, v_b using ta;
      reset role;
      if (v_b <> 0 or (v_a > 0) <> (v_user like '%d1')) is not false then
        raise exception 'FALHOU: leitura de %: % linha(s) da loja A e % de outra', v_t, v_a, v_b;
      end if;
    end loop;
  end loop;
end $$;

-- Assinaturas para a baseline (dentro da transação, para aparecer também no dry-run).
select json_object_agg(kind || '|' || nome, sig order by kind || '|' || nome collate "C") as r
  from public.schema_signature()
 where nome like 'journey\_%' or nome in ('site_captures', 'tenant_settings', 'tenant_settings_guard_journey_flag()');
rollback;
