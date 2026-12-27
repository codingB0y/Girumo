-- Conferência do M1 da Jornada (migração 20261224180000_modelos_paginas.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-modelos-check.sql
--
-- Existe porque o gate de drift não vê RLS, policy, ACL, CHECK, índice, trigger nem corpo de função. Tudo o que
-- escreve fica entre begin e rollback, em duas lojas falsas (TA e TB, ids 5a7e0000-…). Cada bloco levanta
-- 'FALHOU: …' e o script para ali. Sem erro, a última linha traz `r` com a assinatura dos objetos para a baseline.
-- Concorrência não cabe aqui (uma conexão só): infra/tests/jornada-modelos-concorrencia.sh, num Postgres local.
-- Dado inventado, nada de loja real.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('5a7e0000-0000-4000-8000-00000000000a', '5a7e0000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-modelos-5a7e-ta'),
  ('5a7e0000-0000-4000-8000-00000000000b', '5a7e0000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-modelos-5a7e-tb');

-- 1) Tabelas: RLS e UMA policy, só de leitura; anon sem nada; authenticated só SELECT; service_role com tudo.
do $$
declare
  v_t text;
begin
  foreach v_t in array array['site_settings', 'site_pages', 'site_page_versions', 'site_redirects'] loop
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

  if not exists (
    select 1 from pg_constraint c
     where c.conrelid = 'public.site_page_versions'::regclass and c.conname = 'site_page_versions_page_fk'
       and c.contype = 'f' and c.confrelid = 'public.site_pages'::regclass and array_length(c.conkey, 1) = 2
       and c.confdeltype = 'c') then
    raise exception 'FALHOU: site_page_versions sem FK composta (tenant_id, page_id)';
  end if;
end $$;

-- 2) Funções: só service_role executa. site_publish é security definer com search_path vazio.
do $$
declare
  v_f text;
  v_p pg_proc;
begin
  foreach v_f in array array['public.site_publish(uuid, uuid, integer, uuid)', 'public.site_redirects_guard()',
                             'public.tenant_settings_guard_site_flag()'] loop
    if to_regprocedure(v_f) is null then
      raise exception 'FALHOU: função % ausente', v_f;
    end if;
    select * into v_p from pg_proc where oid = to_regprocedure(v_f);
    if ('search_path=""' = any (v_p.proconfig)) is not true then
      raise exception 'FALHOU: % sem search_path vazio', v_f;
    end if;
    if (v_p.prosecdef <> (v_f like '%site_publish%')) is not false then
      raise exception 'FALHOU: security definer errado em %', v_f;
    end if;
    if has_function_privilege('anon', v_f, 'EXECUTE') or has_function_privilege('authenticated', v_f, 'EXECUTE')
       or exists (select 1 from aclexplode(v_p.proacl) a where a.grantee = 0)
       or v_p.proacl is null or not has_function_privilege('service_role', v_f, 'EXECUTE') then
      raise exception 'FALHOU: EXECUTE de % deve ser só de service_role', v_f;
    end if;
  end loop;
end $$;

-- 3) Padrões, CHECKs e uniques pelo insert direto: %1$L = TA, %2$L = TB, %3$L = página de TA.
do $$
declare
  ta constant uuid := '5a7e0000-0000-4000-8000-00000000000a';
  tb constant uuid := '5a7e0000-0000-4000-8000-00000000000b';
  p1 constant uuid := '5a7e0000-0000-4000-8000-0000000000e1';
  v_s public.site_settings;
  v_p public.site_pages;
  v_caso record;
  v_caminho text;
  v_estado text;
  v_constraint text;
begin
  insert into public.site_settings (tenant_id, slug) values (ta, 'loja-exemplo-5a7e');
  select * into v_s from public.site_settings where tenant_id = ta;
  if v_s.brand is distinct from '{}'::jsonb or v_s.menu is distinct from '[]'::jsonb or v_s.tracking is distinct from '{}'::jsonb then
    raise exception 'FALHOU: site_settings com padrão errado: %', row_to_json(v_s);
  end if;
  update public.site_settings set tracking = '{"pixel": "123456789", "ga4": "G-ABC123"}' where tenant_id = ta;
  update public.site_settings set tracking = '{"pixel": null, "ga4": null}' where tenant_id = ta;

  insert into public.site_pages (id, tenant_id, path, name, model, model_version) values (p1, ta, '/grupo-vip', 'Grupo', 'grupo-vip', 1);
  select * into v_p from public.site_pages where id = p1;
  if v_p.status is distinct from 'rascunho' or v_p.draft is distinct from '{}'::jsonb or v_p.published is not null or v_p.published_version is not null
     or v_p.published_at is not null or v_p.hidden is distinct from '{}' or v_p.confirmed is distinct from '{}' or v_p.seo is distinct from '{}'::jsonb or v_p.rev is distinct from 1 then
    raise exception 'FALHOU: site_pages com padrão errado: %', row_to_json(v_p);
  end if;

  -- O mesmo caminho em outra loja, e o que só parece reservado.
  insert into public.site_pages (tenant_id, path, name, model, model_version) values (tb, '/grupo-vip', 'Grupo', 'grupo-vip', 1);
  foreach v_caminho in array array['/', '/r-de-roupa', '/chat-da-loja', '/promo/r', '/a/b/c', '/2026', '/' || repeat('a', 119)] loop
    insert into public.site_pages (tenant_id, path, name, model, model_version) values (ta, v_caminho, 'x', 'loja', 1);
  end loop;

  foreach v_caminho in array array['/api', '/s', '/r', '/c', '/p', '/j', '/bio', '/chat', '/rastreio', '/painel', '/login',
                                   '/fonts', '/r/abc', '/api/p/site'] loop
    begin
      insert into public.site_pages (tenant_id, path, name, model, model_version) values (ta, v_caminho, 'x', 'loja', 1);
      raise exception 'FALHOU: aceitou o caminho reservado %', v_caminho;
    exception when check_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'site_pages_path_reservado' then raise exception 'FALHOU: % recusado por %', v_caminho, v_constraint; end if;
    end;
  end loop;
  foreach v_caminho in array array['', 'grupo', '/Grupo', '/a/', '//a', '/a--b', '/-a', '/a-', '/a b', '/a?b=1', '/ç', '/a.html',
                                   '/a/../b', '/a' || chr(10), '/' || repeat('a', 120)] loop
    begin
      insert into public.site_pages (tenant_id, path, name, model, model_version) values (ta, v_caminho, 'x', 'loja', 1);
      raise exception 'FALHOU: aceitou o caminho torto %', quote_literal(v_caminho);
    exception when check_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'site_pages_path_formato' then raise exception 'FALHOU: % recusado por %', v_caminho, v_constraint; end if;
    end;
  end loop;

  for v_caso in select * from (values
    ('slug torto', $q$insert into public.site_settings (tenant_id, slug) values (%2$L, 'Loja Exemplo')$q$, '23514', 'site_settings_slug_formato'),
    ('slug curto', $q$insert into public.site_settings (tenant_id, slug) values (%2$L, 'ab')$q$, '23514', 'site_settings_slug_formato'),
    ('slug repetido', $q$insert into public.site_settings (tenant_id, slug) values (%2$L, 'loja-exemplo-5a7e')$q$, '23505', 'site_settings_slug_key'),
    ('marca que não é objeto', $q$update public.site_settings set brand = '[]' where tenant_id = %1$L$q$, '23514', 'site_settings_brand_objeto'),
    ('9 itens de menu', $q$update public.site_settings set menu = '[1,2,3,4,5,6,7,8,9]' where tenant_id = %1$L$q$, '23514', 'site_settings_menu_limite'),
    ('menu que não é lista', $q$update public.site_settings set menu = '{}' where tenant_id = %1$L$q$, '23514', 'site_settings_menu_limite'),
    ('token no rastreio', $q$update public.site_settings set tracking = '{"pixel": "123456789", "token": "x"}' where tenant_id = %1$L$q$, '23514', 'site_settings_tracking_so_id'),
    ('token no lugar do pixel', $q$update public.site_settings set tracking = '{"pixel": "EAAB123"}' where tenant_id = %1$L$q$, '23514', 'site_settings_tracking_so_id'),
    ('pixel que não é texto', $q$update public.site_settings set tracking = '{"pixel": ["123456789"]}' where tenant_id = %1$L$q$, '23514', 'site_settings_tracking_so_id'),
    ('ga4 torto', $q$update public.site_settings set tracking = '{"ga4": "UA-1"}' where tenant_id = %1$L$q$, '23514', 'site_settings_tracking_so_id'),
    ('caminho repetido na loja', $q$insert into public.site_pages (tenant_id, path, name, model, model_version) values (%1$L, '/grupo-vip', 'x', 'loja', 1)$q$, '23505', 'site_pages_tenant_path_key'),
    ('no ar sem publicar', $q$update public.site_pages set status = 'no_ar' where id = %3$L$q$, '23514', 'site_pages_publicada_tem_versao'),
    ('pausada sem publicar', $q$update public.site_pages set status = 'pausada' where id = %3$L$q$, '23514', 'site_pages_publicada_tem_versao'),
    ('situação desconhecida', $q$update public.site_pages set status = 'xyz' where id = %3$L$q$, '23514', 'site_pages_status_valido'),
    ('nome vazio', $q$update public.site_pages set name = '' where id = %3$L$q$, '23514', 'site_pages_nome_tamanho'),
    ('modelo torto', $q$update public.site_pages set model = 'Loja X' where id = %3$L$q$, '23514', 'site_pages_model_formato'),
    ('rascunho que não é objeto', $q$update public.site_pages set draft = '[]' where id = %3$L$q$, '23514', 'site_pages_draft_objeto'),
    ('busca que não é objeto', $q$update public.site_pages set seo = '[]' where id = %3$L$q$, '23514', 'site_pages_seo_objeto'),
    ('versão de página de outra loja', $q$insert into public.site_page_versions (tenant_id, page_id, version, content, model_version) values (%2$L, %3$L, 1, '{}', 1)$q$, '23503', 'site_page_versions_page_fk'),
    ('etiqueta com 41', $q$insert into public.site_captures (tenant_id, whatsapp, event_id, tags) values (%1$L, '+5511900000000', 'check-m0', array[repeat('a', 41)])$q$, '23514', 'site_captures_tags_limite'),
    ('41 na segunda', $q$insert into public.site_captures (tenant_id, whatsapp, event_id, tags) values (%1$L, '+5511900000000', 'check-m0', array['a', repeat('a', 41)])$q$, '23514', 'site_captures_tags_limite'),
    ('41 com separador no meio', $q$insert into public.site_captures (tenant_id, whatsapp, event_id, tags) values (%1$L, '+5511900000000', 'check-m0', array[repeat('a', 30) || chr(31) || repeat('a', 30)])$q$, '23514', 'site_captures_tags_limite'),
    ('13 etiquetas', $q$insert into public.site_captures (tenant_id, whatsapp, event_id, tags) values (%1$L, '+5511900000000', 'check-m0', array_fill('a'::text, array[13]))$q$, '23514', 'site_captures_tags_limite'),
    ('etiqueta vazia', $q$insert into public.site_captures (tenant_id, whatsapp, event_id, tags) values (%1$L, '+5511900000000', 'check-m0', array['a', ''])$q$, '23514', 'site_captures_tags_limite'),
    ('etiqueta nula', $q$insert into public.site_captures (tenant_id, whatsapp, event_id, tags) values (%1$L, '+5511900000000', 'check-m0', array['a', null])$q$, '23514', 'site_captures_tags_limite')
  ) as t(nome, comando, estado, esperada) loop
    begin
      execute format(v_caso.comando, ta, tb, p1);
      v_estado := 'aceito';
      v_constraint := null;
    exception when others then
      get stacked diagnostics v_estado = returned_sqlstate, v_constraint = constraint_name;
    end;
    if v_estado is distinct from v_caso.estado or v_constraint is distinct from v_caso.esperada then
      raise exception 'FALHOU: % → % / %; esperado % / %', v_caso.nome, v_estado, v_constraint, v_caso.estado, v_caso.esperada;
    end if;
  end loop;

  insert into public.site_captures (tenant_id, whatsapp, event_id, tags) values
    (ta, '+5511900000000', 'check-m1', array_fill(repeat('ç', 40), array[12]));
  insert into public.site_captures (tenant_id, whatsapp, event_id) values (ta, '+5511900000000', 'check-m2');
  if (select tags from public.site_captures where tenant_id = ta and event_id = 'check-m2') is distinct from '{}' then
    raise exception 'FALHOU: cadastro sem etiqueta não ficou com lista vazia';
  end if;
end $$;

-- 4) site_publish: grava a versão, recusa rev velho e outra loja sem gravar nada, guarda as 20 últimas.
do $$
declare
  ta constant uuid := '5a7e0000-0000-4000-8000-00000000000a';
  tb constant uuid := '5a7e0000-0000-4000-8000-00000000000b';
  p1 constant uuid := '5a7e0000-0000-4000-8000-0000000000e1';
  por constant uuid := '5a7e0000-0000-4000-8000-0000000000d1';
  v_p public.site_pages;
  v_v public.site_page_versions;
  v_foto text;
  v_erro text;
  v_caso record;
  v_n integer;
  v_esperado constant jsonb := '{"conteudo": {"titulo": "Um"}, "escondidas": ["prova"], "versao_do_modelo": 1}';
begin
  update public.site_pages set draft = '{"titulo": "Um"}', hidden = '{prova}', rev = 2 where id = p1;
  if public.site_publish(ta, p1, 2, por) is distinct from 1 then raise exception 'FALHOU: a primeira versão não é 1'; end if;
  select * into v_p from public.site_pages where id = p1;
  if (v_p.status <> 'no_ar' or v_p.published <> v_esperado or v_p.published_version <> 1 or v_p.published_at is null
     or v_p.rev <> 3 or v_p.draft <> '{"titulo": "Um"}'::jsonb) is not false then
    raise exception 'FALHOU: página publicada errada: %', row_to_json(v_p);
  end if;
  select * into v_v from public.site_page_versions where page_id = p1 and version = 1;
  if (v_v.tenant_id <> ta or v_v.content <> v_esperado or v_v.model_version <> 1 or v_v.published_by <> por) is not false then
    raise exception 'FALHOU: versão gravada errada: %', row_to_json(v_v);
  end if;

  update public.site_pages set draft = '{"titulo": "Dois"}', hidden = '{}' where id = p1;
  if ((select published from public.site_pages where id = p1) <> v_esperado) is not false then
    raise exception 'FALHOU: mexer no rascunho mudou o que está no ar';
  end if;

  select md5(p::text) || (select count(*) from public.site_page_versions) into v_foto from public.site_pages p where id = p1;
  for v_caso in select * from (values
    ('rev velho', ta, p1, 2, 'versao'), ('rev do futuro', ta, p1, 4, 'versao'), ('rev nulo', ta, p1, null, 'versao'),
    ('página de outra loja', tb, p1, 3, 'pagina_nao_encontrada'), ('página que não existe', ta, tb, 3, 'pagina_nao_encontrada')
  ) as t(nome, tenant, pagina, rev, erro) loop
    begin
      perform public.site_publish(v_caso.tenant, v_caso.pagina, v_caso.rev, por);
      v_erro := 'aceito';
    exception when raise_exception then v_erro := sqlerrm;
    end;
    if (v_erro <> v_caso.erro) is not false then raise exception 'FALHOU: % → %', v_caso.nome, v_erro; end if;
  end loop;
  if (v_foto <> (select md5(p::text) || (select count(*) from public.site_page_versions) from public.site_pages p where id = p1)) is not false then
    raise exception 'FALHOU: publicar recusado gravou alguma coisa';
  end if;

  -- Pausada volta ao ar ao publicar; e a 21ª versão apaga a primeira (só dela: a de outra página fica).
  update public.site_pages set status = 'pausada' where id = p1;
  select id into v_v.page_id from public.site_pages where tenant_id = tb;
  perform public.site_publish(tb, v_v.page_id, 1, null);
  for v_n in 2..20 loop
    if (public.site_publish(ta, p1, v_n + 1, null) <> v_n) is not false then raise exception 'FALHOU: versão fora de ordem em %', v_n; end if;
  end loop;
  if (select status from public.site_pages where id = p1) is distinct from 'no_ar' then raise exception 'FALHOU: publicar não tirou da pausa'; end if;
  if ((select array[count(*), min(version)] from public.site_page_versions where page_id = p1) <> array[20, 1]::bigint[]) is not false then
    raise exception 'FALHOU: com 20 versões, já apagou';
  end if;
  perform public.site_publish(ta, p1, 22, null);
  if ((select array[count(*), min(version), max(version)] from public.site_page_versions where page_id = p1) <> array[20, 2, 21]::bigint[]) is not false then
    raise exception 'FALHOU: a 21ª versão não apagou (só) a primeira';
  end if;
  if (select count(*) from public.site_page_versions where tenant_id = tb) is distinct from 1 then
    raise exception 'FALHOU: a faxina de versões tocou em outra página';
  end if;
end $$;

-- 5) Redirecionamentos: só dentro da loja, sem círculo, até 500.
do $$
declare
  ta constant uuid := '5a7e0000-0000-4000-8000-00000000000a';
  tb constant uuid := '5a7e0000-0000-4000-8000-00000000000b';
  v_caso record;
  v_erro text;
  v_constraint text;
begin
  insert into public.site_redirects (tenant_id, from_path, to_path) values
    (ta, '/a', '/b'), (ta, '/b', '/d'), (ta, '/Produto_Antigo.html', '/produto/vestido'), (ta, '/produtos/x%20y', '/');
  -- O mesmo par ao contrário em outra loja não é círculo.
  insert into public.site_redirects (tenant_id, from_path, to_path) values (tb, '/b', '/a');

  for v_caso in select * from (values
    ('para ele mesmo', '/x', '/x', '23514', 'site_redirects_outro_caminho'),
    ('círculo de dois', '/d', '/b', 'P0001', 'redirecionamento_em_circulo'),
    ('círculo de três', '/d', '/a', 'P0001', 'redirecionamento_em_circulo'),
    ('para outro site', '/x', 'https://exemplo.com', '23514', 'site_redirects_to_formato'),
    ('para outro site sem protocolo', '/x', '//exemplo.com', '23514', 'site_redirects_to_formato'),
    ('para outro site com barra invertida', '/x', '/\exemplo.com', '23514', 'site_redirects_to_formato'),
    ('com quebra de linha', '/x', '/a' || chr(13) || chr(10) || 'Location: x', '23514', 'site_redirects_to_formato'),
    ('para caminho reservado', '/x', '/api/p/j', '23514', 'site_redirects_to_reservado'),
    ('origem sem barra', 'x', '/a', '23514', 'site_redirects_from_formato'),
    ('origem com duas barras', '//x', '/a', '23514', 'site_redirects_from_formato'),
    ('origem com pergunta', '/x?a=1', '/a', '23514', 'site_redirects_from_formato'),
    ('origem com espaço', '/x y', '/a', '23514', 'site_redirects_from_formato'),
    ('origem repetida', '/a', '/e', '23505', 'site_redirects_pkey')
  ) as t(nome, de, para, estado, motivo) loop
    begin
      insert into public.site_redirects (tenant_id, from_path, to_path) values (ta, v_caso.de, v_caso.para);
      raise exception 'aceito';
    exception when others then
      get stacked diagnostics v_constraint = constraint_name;
      v_erro := sqlstate || ' ' || coalesce(nullif(v_constraint, ''), sqlerrm);
    end;
    if (v_erro <> v_caso.estado || ' ' || v_caso.motivo) is not false then raise exception 'FALHOU: % → %', v_caso.nome, v_erro; end if;
  end loop;

  begin
    update public.site_redirects set to_path = '/a' where tenant_id = ta and from_path = '/b';
    raise exception 'FALHOU: o UPDATE fechou um círculo';
  exception when raise_exception then
    if sqlerrm <> 'redirecionamento_em_circulo' then raise; end if;
  end;
  -- Dois que só fecham o círculo juntos, no mesmo comando.
  begin
    insert into public.site_redirects (tenant_id, from_path, to_path) values (ta, '/m', '/n'), (ta, '/n', '/m');
    raise exception 'FALHOU: aceitou um círculo num comando só';
  exception when raise_exception then
    if sqlerrm <> 'redirecionamento_em_circulo' then raise; end if;
  end;

  insert into public.site_redirects (tenant_id, from_path, to_path)
    select ta, '/antigo-' || n, '/b' from generate_series(1, 496) n;
  begin
    insert into public.site_redirects (tenant_id, from_path, to_path) values (ta, '/mais-um', '/b');
    raise exception 'FALHOU: aceitou o 501º redirecionamento';
  exception when raise_exception then
    if sqlerrm <> 'limite_de_redirecionamentos' then raise; end if;
  end;
  -- No teto, ainda dá para corrigir um que já existe, e outra loja não é afetada.
  insert into public.site_redirects (tenant_id, from_path, to_path) values (ta, '/a', '/d')
    on conflict (tenant_id, from_path) do update set to_path = excluded.to_path;
  insert into public.site_redirects (tenant_id, from_path, to_path) values (tb, '/z', '/a');
  -- Mudar de loja por UPDATE não fura o teto.
  begin
    update public.site_redirects set tenant_id = ta where tenant_id = tb and from_path = '/z';
    raise exception 'FALHOU: o UPDATE passou do teto';
  exception when raise_exception then
    if sqlerrm <> 'limite_de_redirecionamentos' then raise; end if;
  end;
end $$;

-- 5b) Endereço mantido (keep, F16): só com cara de página, e um por destino em cada loja.
do $$
declare
  ta constant uuid := '5a7e0000-0000-4000-8000-00000000000a';
  tb constant uuid := '5a7e0000-0000-4000-8000-00000000000b';
  v_caso record;
  v_erro text;
  v_constraint text;
begin
  if (select keep from public.site_redirects where tenant_id = tb and from_path = '/z') is distinct from false then
    raise exception 'FALHOU: keep não nasce false';
  end if;
  insert into public.site_redirects (tenant_id, from_path, to_path, keep) values
    (tb, '/comprar/kit-exemplo', '/produto/kit-exemplo', true), (tb, '/r-de-roupa', '/produto/kit-roupa', true),
    -- Comum para o mesmo destino pode, e quantos forem.
    (tb, '/Kit_Velho.html', '/produto/kit-exemplo', false), (tb, '/kit-velho', '/produto/kit-exemplo', false);
  -- O mesmo destino em outra loja não disputa. A loja A está no teto: abre uma vaga.
  delete from public.site_redirects where tenant_id = ta and from_path = '/antigo-1';
  insert into public.site_redirects (tenant_id, from_path, to_path, keep) values (ta, '/comprar/kit-exemplo', '/produto/kit-exemplo', true);

  for v_caso in select * from (values
    ('mantida com maiúscula e ponto', '/Kit.html', '/produto/a', '23514', 'site_redirects_keep_formato'),
    ('mantida com acento', '/cole%C3%A7ao', '/produto/a', '23514', 'site_redirects_keep_formato'),
    ('mantida com barra no fim', '/kit/', '/produto/a', '23514', 'site_redirects_keep_formato'),
    ('mantida na página inicial', '/', '/produto/a', '23514', 'site_redirects_keep_formato'),
    ('mantida em caminho reservado', '/api/kit', '/produto/a', '23514', 'site_redirects_keep_formato'),
    ('mantida no reservado sozinho', '/chat', '/produto/a', '23514', 'site_redirects_keep_formato'),
    ('mantida com 121 caracteres', '/' || repeat('a', 120), '/produto/a', '23514', 'site_redirects_keep_formato'),
    ('segunda mantida do mesmo destino', '/comprar/outro', '/produto/kit-exemplo', '23505', 'site_redirects_keep_to_key'),
    ('mantida que fecha um círculo', '/produto/kit-exemplo', '/comprar/kit-exemplo', 'P0001', 'redirecionamento_em_circulo')
  ) as t(nome, de, para, estado, motivo) loop
    begin
      insert into public.site_redirects (tenant_id, from_path, to_path, keep) values (tb, v_caso.de, v_caso.para, true);
      raise exception 'aceito';
    exception when others then
      get stacked diagnostics v_constraint = constraint_name;
      v_erro := sqlstate || ' ' || coalesce(nullif(v_constraint, ''), sqlerrm);
    end;
    if (v_erro <> v_caso.estado || ' ' || v_caso.motivo) is not false then raise exception 'FALHOU: % → %', v_caso.nome, v_erro; end if;
  end loop;
  insert into public.site_redirects (tenant_id, from_path, to_path, keep) values (tb, '/' || repeat('a', 119), '/produto/cabe', true);

  -- Ligar por UPDATE passa pelo mesmo CHECK.
  begin
    update public.site_redirects set keep = true where tenant_id = tb and from_path = '/Kit_Velho.html';
    raise exception 'FALHOU: ligou keep num endereço que não é de página';
  exception when check_violation then null;
  end;
end $$;

-- 6) A liberação por loja: nasce desligada, o servidor liga, authenticated não (nem com grant por coluna).
do $$
declare
  ta constant uuid := '5a7e0000-0000-4000-8000-00000000000a';
begin
  if not exists (
    select 1 from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = 'tenant_settings' and c.column_name = 'site_enabled'
       and c.data_type = 'boolean' and c.is_nullable = 'NO' and c.column_default = 'false') then
    raise exception 'FALHOU: tenant_settings.site_enabled não é boolean not null default false';
  end if;
  if not exists (
    select 1 from pg_trigger t
     where t.tgrelid = 'public.tenant_settings'::regclass and t.tgname = 'tenant_settings_guard_site_flag'
       and t.tgenabled = 'O' and (t.tgtype & 23) = 23
       and t.tgfoid = to_regprocedure('public.tenant_settings_guard_site_flag()')) then
    raise exception 'FALHOU: tenant_settings sem o gatilho tenant_settings_guard_site_flag';
  end if;
  insert into public.tenant_settings (tenant_id, site_enabled) values (ta, true);
end $$;

grant insert (tenant_id, site_enabled) on public.tenant_settings to authenticated;
set local role authenticated;
do $$
begin
  insert into public.tenant_settings (tenant_id, site_enabled) values ('5a7e0000-0000-4000-8000-00000000000b', true);
  raise exception 'FALHOU: authenticated ligou site_enabled';
exception when insufficient_privilege then
  if sqlerrm not like '%site_enabled so pode ser alterado pelo servidor%' then
    raise exception 'FALHOU: recusado por outro motivo, não pela trava: %', sqlerrm;
  end if;
end $$;
reset role;
revoke insert (tenant_id, site_enabled) on public.tenant_settings from authenticated;

-- 7) Leitura de verdade como authenticated: o membro de A lê só A; quem não é membro não lê nada.
insert into auth.users (id) values ('5a7e0000-0000-4000-8000-0000000000d1');
insert into public.memberships (tenant_id, user_id, accepted_at)
values ('5a7e0000-0000-4000-8000-00000000000a', '5a7e0000-0000-4000-8000-0000000000d1', now());
insert into public.site_settings (tenant_id, slug) values ('5a7e0000-0000-4000-8000-00000000000b', 'loja-exemplo-5a7e-b');
do $$
declare
  ta constant uuid := '5a7e0000-0000-4000-8000-00000000000a';
  tb constant uuid := '5a7e0000-0000-4000-8000-00000000000b';
  v_t text;
  v_a bigint;
  v_b bigint;
  v_user text;
begin
  foreach v_user in array array['5a7e0000-0000-4000-8000-0000000000d1', '5a7e0000-0000-4000-8000-0000000000d2'] loop
    perform set_config('request.jwt.claim.sub', v_user, true),
            set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    foreach v_t in array array['site_settings', 'site_pages', 'site_page_versions', 'site_redirects'] loop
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

-- 8) Apagar a loja leva tudo dela.
delete from public.organizations where id = '5a7e0000-0000-4000-8000-00000000000b';
do $$
begin
  if exists (select 1 from public.site_pages where tenant_id = '5a7e0000-0000-4000-8000-00000000000b')
     or exists (select 1 from public.site_page_versions where tenant_id = '5a7e0000-0000-4000-8000-00000000000b')
     or exists (select 1 from public.site_redirects where tenant_id = '5a7e0000-0000-4000-8000-00000000000b')
     or exists (select 1 from public.site_settings where tenant_id = '5a7e0000-0000-4000-8000-00000000000b') then
    raise exception 'FALHOU: sobrou linha da loja apagada';
  end if;
end $$;

-- Assinaturas para a baseline (dentro da transação, para aparecer também no dry-run).
select json_object_agg(kind || '|' || nome, sig order by kind || '|' || nome collate "C") as r
  from public.schema_signature()
 where nome in ('site_settings', 'site_pages', 'site_page_versions', 'site_redirects', 'site_redirects_guard()',
                'site_captures', 'tenant_settings', 'tenant_settings_guard_site_flag()')
    or nome like 'site\_publish(%';
rollback;
