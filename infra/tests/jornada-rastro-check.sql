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

