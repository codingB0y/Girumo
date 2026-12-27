-- Conferência da loja encerrada (20261225310000_loja_encerrada.sql e 20261225320000_loja_em_exclusao.sql): a data, os registros
-- de acesso, o que cada loja guarda e a exclusão que não cruza com a reativação.
--
-- O gate de drift não vê ACL, trigger nem corpo de função. Tudo o que escreve fica entre begin e rollback, em lojas e logins
-- falsos. Sem erro, a última linha traz `r`. Dado inventado.

begin;
-- O banco dos testes é UTC, e os de verdade também: fora dele aparece a conta de fuso esquecida.
set local timezone = 'America/Sao_Paulo';

insert into auth.users (id, email) values
  ('e2000000-0000-4000-8000-000000000001', 'dona@loja-encerrada.invalid'),
  ('e2000000-0000-4000-8000-000000000002', 'vendedora@loja-encerrada.invalid'),
  ('e2000000-0000-4000-8000-000000000003', 'duas-lojas@loja-encerrada.invalid'),
  ('e2000000-0000-4000-8000-000000000004', 'plataforma@loja-encerrada.invalid'),
  ('e2000000-0000-4000-8000-000000000005', 'criou-e-saiu@loja-encerrada.invalid'),
  ('e2000000-0000-4000-8000-000000000006', 'criou-as-duas@loja-encerrada.invalid'),
  ('e2000000-0000-4000-8000-000000000007', 'convidada@loja-encerrada.invalid'),
  ('e2000000-0000-4000-8000-000000000008', 'cadastro-na-outra@loja-encerrada.invalid');

insert into public.organizations (id, tenant_id, name, slug, created_by) values
  ('e1000000-0000-4000-8000-0000000000a1', 'e1000000-0000-4000-8000-0000000000a1', 'Loja Exemplo', 'check-encerrada-a1', 'e2000000-0000-4000-8000-000000000005'),
  ('e1000000-0000-4000-8000-0000000000a2', 'e1000000-0000-4000-8000-0000000000a2', 'Loja Vizinha', 'check-encerrada-a2', 'e2000000-0000-4000-8000-000000000006');

-- Tabela e função só do servidor; a prova da exclusão ninguém apaga.
do $$
declare
  v_nome text;
  v_p text;
  v_r text;
begin
  foreach v_nome in array array['public.access_records', 'public.store_deletions', 'public.store_deletion_settings'] loop
    if (select relrowsecurity from pg_class where oid = to_regclass(v_nome)) is not true then
      raise exception 'FALHOU: RLS desligado em %', v_nome;
    end if;
    if exists (select 1 from pg_policy where polrelid = to_regclass(v_nome)) then
      raise exception 'FALHOU: % não tem policy', v_nome;
    end if;
    foreach v_r in array array['anon', 'authenticated'] loop
      foreach v_p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
        if has_table_privilege(v_r, v_nome, v_p) then raise exception 'FALHOU: % tem % em %', v_r, v_p, v_nome; end if;
      end loop;
    end loop;
    foreach v_p in array array['SELECT', 'INSERT', 'UPDATE'] loop
      if not has_table_privilege('service_role', v_nome, v_p) then raise exception 'FALHOU: service_role sem % em %', v_p, v_nome; end if;
    end loop;
  end loop;
  if has_table_privilege('service_role', 'public.store_deletions', 'DELETE') or has_table_privilege('service_role', 'public.store_deletions', 'TRUNCATE') then
    raise exception 'FALHOU: o servidor apaga a prova da exclusão';
  end if;
  if not has_table_privilege('service_role', 'public.access_records', 'DELETE') then
    raise exception 'FALHOU: o servidor não apaga registro de acesso vencido';
  end if;
  foreach v_nome in array array['public.store_contents(uuid[])', 'public.store_file_paths(uuid)', 'public.store_only_logins(uuid)',
                                'public.keep_access_records(uuid,uuid[],text)'] loop
    if has_function_privilege('anon', v_nome, 'EXECUTE') or has_function_privilege('authenticated', v_nome, 'EXECUTE') then
      raise exception 'FALHOU: anon ou authenticated executa %', v_nome;
    end if;
    if not has_function_privilege('service_role', v_nome, 'EXECUTE') then
      raise exception 'FALHOU: service_role não executa %', v_nome;
    end if;
    if (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = to_regprocedure(v_nome)) is not true then
      raise exception 'FALHOU: % sem security definer com search_path vazio', v_nome;
    end if;
  end loop;
  -- As dos gatilhos ninguém chama. Leem tabela fechada, e por isso rodam como o dono, seja quem for que grava.
  foreach v_nome in array array['public.store_deletions_guard_active()', 'public.organizations_guard_deletion()'] loop
    if has_function_privilege('anon', v_nome, 'EXECUTE') or has_function_privilege('authenticated', v_nome, 'EXECUTE') then
      raise exception 'FALHOU: anon ou authenticated executa %', v_nome;
    end if;
    if (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = to_regprocedure(v_nome)) is not true then
      raise exception 'FALHOU: % sem security definer com search_path vazio', v_nome;
    end if;
  end loop;
  if (select p.proconfig @> array['statement_timeout=60s'] from pg_proc p where p.oid = 'public.store_contents(uuid[])'::regprocedure) is not true then
    raise exception 'FALHOU: store_contents voltou ao corte de 8 s do PostgREST';
  end if;
end $$;

-- A data: grava ao sair de active, não anda ao trocar de suspended para canceled, e limpa ao reativar.
do $$
declare
  c_loja constant uuid := 'e1000000-0000-4000-8000-0000000000a1';
  v_em timestamptz;
begin
  if (select closed_at from public.organizations where id = c_loja) is not null then raise exception 'FALHOU: loja nova nasceu encerrada'; end if;
  update public.organizations set closed_at = now() where id = c_loja returning closed_at into v_em;
  if v_em is not null then raise exception 'FALHOU: loja ativa ficou com data de encerramento'; end if;

  update public.organizations set status = 'suspended' where id = c_loja returning closed_at into v_em;
  if v_em is distinct from now() then raise exception 'FALHOU: suspender não gravou a data: %', v_em; end if;
  update public.organizations set closed_at = now() - interval '40 days' where id = c_loja;
  update public.organizations set status = 'canceled' where id = c_loja returning closed_at into v_em;
  if v_em is distinct from now() - interval '40 days' then raise exception 'FALHOU: a data andou de suspended para canceled: %', v_em; end if;
  update public.organizations set closed_at = null where id = c_loja returning closed_at into v_em;
  if v_em is null then raise exception 'FALHOU: loja encerrada ficou sem data'; end if;
  update public.organizations set status = 'active' where id = c_loja returning closed_at into v_em;
  if v_em is not null then raise exception 'FALHOU: reativar não limpou a data'; end if;

  insert into public.organizations (id, tenant_id, name, slug, status)
  values ('e1000000-0000-4000-8000-0000000000a3', 'e1000000-0000-4000-8000-0000000000a3', 'Loja Cancelada', 'check-encerrada-a3', 'canceled')
  returning closed_at into v_em;
  if v_em is null then raise exception 'FALHOU: loja que nasce encerrada ficou sem data'; end if;
  if exists (select 1 from public.organizations where (status = 'active') <> (closed_at is null)) then
    raise exception 'FALHOU: há loja com a data trocada';
  end if;
end $$;

-- Quem sai com a loja: só quem não serve a mais nada.
insert into public.memberships (tenant_id, user_id, invited_email, role, accepted_at) values
  ('e1000000-0000-4000-8000-0000000000a1', 'e2000000-0000-4000-8000-000000000001', null, 'owner', now()),
  ('e1000000-0000-4000-8000-0000000000a1', 'e2000000-0000-4000-8000-000000000003', null, 'seller', now()),
  ('e1000000-0000-4000-8000-0000000000a1', 'e2000000-0000-4000-8000-000000000004', null, 'admin', now()),
  ('e1000000-0000-4000-8000-0000000000a1', 'e2000000-0000-4000-8000-000000000006', null, 'admin', now()),
  ('e1000000-0000-4000-8000-0000000000a1', 'e2000000-0000-4000-8000-000000000007', null, 'seller', now()),
  ('e1000000-0000-4000-8000-0000000000a1', 'e2000000-0000-4000-8000-000000000008', null, 'seller', now()),
  ('e1000000-0000-4000-8000-0000000000a2', 'e2000000-0000-4000-8000-000000000003', null, 'seller', now()),
  -- O convite de outra loja, como o app grava: só o e-mail, sem login, até a pessoa aceitar.
  ('e1000000-0000-4000-8000-0000000000a2', null, 'Convidada@Loja-Encerrada.invalid', 'seller', null);
insert into public.users (tenant_id, auth_user_id, email) values
  ('e1000000-0000-4000-8000-0000000000a1', 'e2000000-0000-4000-8000-000000000002', 'vendedora@loja-encerrada.invalid'),
  ('e1000000-0000-4000-8000-0000000000a2', 'e2000000-0000-4000-8000-000000000008', 'cadastro-na-outra@loja-encerrada.invalid');
insert into public.platform_admins (auth_user_id, email) values
  ('e2000000-0000-4000-8000-000000000004', 'plataforma@loja-encerrada.invalid');

do $$
declare
  v_saem uuid[] := public.store_only_logins('e1000000-0000-4000-8000-0000000000a1');
begin
  if v_saem is distinct from array['e2000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000002',
                                   'e2000000-0000-4000-8000-000000000005']::uuid[] then
    raise exception 'FALHOU: logins que saem com a loja: %', v_saem;
  end if;
  if public.store_only_logins(gen_random_uuid()) is distinct from '{}' then raise exception 'FALHOU: loja que não existe tem login'; end if;
end $$;

-- Registros de acesso: a hora é a da última renovação, só os últimos 6 meses, e repetir não duplica.
insert into auth.sessions (id, user_id, created_at, refreshed_at, ip, user_agent) values
  (gen_random_uuid(), 'e2000000-0000-4000-8000-000000000001', now() - interval '300 days', (now() - interval '10 days') at time zone 'utc', '203.0.113.7', 'node'),
  (gen_random_uuid(), 'e2000000-0000-4000-8000-000000000001', now() - interval '20 days', null, '203.0.113.8', 'Mozilla/5.0'),
  (gen_random_uuid(), 'e2000000-0000-4000-8000-000000000001', now() - interval '5 months 25 days', null, '203.0.113.6', null),
  (gen_random_uuid(), 'e2000000-0000-4000-8000-000000000001', now() - interval '6 months 5 days', null, '203.0.113.9', null),
  (gen_random_uuid(), 'e2000000-0000-4000-8000-000000000001', now() - interval '30 days', null, null, null),
  -- Login por senha que ninguém renovou: o IP é o do nosso servidor.
  (gen_random_uuid(), 'e2000000-0000-4000-8000-000000000001', now() - interval '1 day', null, '198.51.100.1', 'node'),
  (gen_random_uuid(), 'e2000000-0000-4000-8000-000000000003', now() - interval '5 days', null, '203.0.113.10', null);
insert into public.legal_acceptances (auth_user_id, tenant_id, document, version, ip, accepted_at) values
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-0000000000a1', 'terms', 'check-1', '2001:db8::1', now() - interval '3 days'),
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-0000000000a1', 'privacy', 'check-1', '2001:db8::1', now() - interval '3 days'),
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-0000000000a1', 'terms', 'check-2', 'desconhecido', now() - interval '2 days');

do $$
declare
  c_loja constant uuid := 'e1000000-0000-4000-8000-0000000000a1';
  c_dona constant uuid := 'e2000000-0000-4000-8000-000000000001';
  v_n integer;
  v_lista text;
begin
  v_n := public.keep_access_records(c_loja, array[c_dona]);
  if v_n is distinct from 4 then raise exception 'FALHOU: guardou % acessos, eram 4', v_n; end if;
  select string_agg(host(ip) || ' ' || source || ' ' || case when accessed_at = now() - interval '5 months 25 days' then 'antigo' else (extract(epoch from now() - accessed_at) / 86400)::numeric(6, 2)::text end, ', ' order by accessed_at)
    into v_lista from public.access_records where tenant_id = c_loja and auth_user_id = c_dona;
  if v_lista is distinct from '203.0.113.6 sessao antigo, 203.0.113.8 sessao 20.00, 203.0.113.7 sessao 10.00, 2001:db8::1 aceite 3.00' then
    raise exception 'FALHOU: acessos guardados: %', v_lista;
  end if;
  if exists (select 1 from public.access_records where auth_user_id <> c_dona and tenant_id = c_loja) then
    raise exception 'FALHOU: guardou acesso de quem não foi pedido';
  end if;
  if public.keep_access_records(c_loja, array[c_dona]) is distinct from 0 then raise exception 'FALHOU: repetir duplicou'; end if;
  if public.keep_access_records(c_loja, '{}', '203.0.113.11') is distinct from 0 then raise exception 'FALHOU: sem login, guardou alguma coisa'; end if;
  -- O acesso de quem pede a exclusão agora, com o IP que a rota viu. IP que não é IP não entra.
  if public.keep_access_records(c_loja, array[c_dona], 'desconhecido') is distinct from 0 then raise exception 'FALHOU: guardou IP inválido'; end if;
  v_n := public.keep_access_records(c_loja, array[c_dona], '203.0.113.11');
  if v_n is distinct from 1 or not exists (select 1 from public.access_records where auth_user_id = c_dona and source = 'exclusao' and ip = '203.0.113.11' and accessed_at = now()) then
    raise exception 'FALHOU: não guardou o acesso de quem pediu a exclusão (%)', v_n;
  end if;
end $$;

-- O que a loja guarda: toda tabela com tenant_id, inclusive as que nascerem depois, e só o que é dela.
insert into storage.objects (bucket_id, name, metadata) values
  ('uploads', 'e1000000-0000-4000-8000-0000000000a1/media/foto.jpg', '{"size": 100}'),
  ('recuperar-depoimentos', 'e1000000-0000-4000-8000-0000000000a1/a/b/print.png', '{"size": 20}'),
  ('uploads', 'e1000000-0000-4000-8000-0000000000a2/media/foto.jpg', '{"size": 7}'),
  ('uploads', 'e1000000-0000-4000-8000-0000000000a1-outra/media/foto.jpg', '{"size": 7}'),
  -- A policy de uploads aceita o código da loja de qualquer jeito que o Postgres leia como uuid.
  ('uploads', 'E1000000-0000-4000-8000-0000000000A1/x/maiuscula.jpg', '{"size": 3}'),
  ('uploads', 'e10000000000400080000000000000a1/y/sem-hifen.jpg', '{"size": 4}');
create table public.check_tabela_nova (tenant_id uuid not null);
insert into public.check_tabela_nova values ('e1000000-0000-4000-8000-0000000000a1'), ('e1000000-0000-4000-8000-0000000000a1');

do $$
declare
  c_loja constant uuid := 'e1000000-0000-4000-8000-0000000000a1';
  c_vizinha constant uuid := 'e1000000-0000-4000-8000-0000000000a2';
  v_tudo jsonb := public.store_contents(array[c_loja, c_vizinha]);
  v_dela jsonb := v_tudo -> 'stores' -> c_loja::text;
  v_tabelas integer;
begin
  select count(*) into v_tabelas
    from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
   where c.column_name = 'tenant_id' and c.table_schema in ('public', 'app') and t.table_type = 'BASE TABLE';
  if (jsonb_array_length(v_tudo -> 'tables') <> v_tabelas) is not false then
    raise exception 'FALHOU: viu % tabelas com tenant_id, são %', jsonb_array_length(v_tudo -> 'tables'), v_tabelas;
  end if;
  if (v_tudo -> 'tables') @> '["leads", "app.convalescenca", "check_tabela_nova"]' is not true then
    raise exception 'FALHOU: faltou tabela na lista';
  end if;
  if (v_dela -> 'rows' ->> 'check_tabela_nova')::integer is distinct from 2
     or (v_dela -> 'rows' ->> 'memberships')::integer is distinct from 6
     or (v_dela -> 'rows' ->> 'access_records')::integer is distinct from 5 then
    raise exception 'FALHOU: contagem da loja: %', v_dela -> 'rows';
  end if;
  if v_dela - 'rows' is distinct from '{"files": 4, "bytes": 127, "logins": 3}'::jsonb then
    raise exception 'FALHOU: arquivos e logins da loja: %', v_dela - 'rows';
  end if;
  if ((v_tudo -> 'stores' -> c_vizinha::text -> 'rows') ? 'check_tabela_nova' or (v_tudo -> 'stores' -> c_vizinha::text ->> 'files') <> '1') is not false then
    raise exception 'FALHOU: a vizinha levou o que não é dela';
  end if;
  if (select string_agg(bucket_id || ':' || split_part(name, '/', 2), ' ' order by bucket_id, split_part(name, '/', 2)) from public.store_file_paths(c_loja))
     is distinct from 'recuperar-depoimentos:a uploads:media uploads:x uploads:y' then
    raise exception 'FALHOU: caminhos dos arquivos da loja';
  end if;
end $$;

-- Uma exclusão aberta por loja. Ela não começa com a loja ativa nem sem a loja, e com ela aberta a loja não volta.
do $$
declare
  c_loja constant uuid := 'e1000000-0000-4000-8000-0000000000a1';
  c_vizinha constant uuid := 'e1000000-0000-4000-8000-0000000000a2';
begin
  begin
    insert into public.store_deletions (tenant_id) values (c_loja);
    raise exception 'FALHOU: começou a apagar uma loja ativa';
  exception when sqlstate 'EN001' then null;
  end;
  update public.organizations set status = 'suspended', suspended_at = now() where id = c_loja;
  insert into public.store_deletions (tenant_id) values (c_loja);
  begin
    insert into public.store_deletions (tenant_id) values (c_loja);
    raise exception 'FALHOU: abriu duas exclusões da mesma loja';
  exception when unique_violation then null;
  end;
  begin
    update public.organizations set status = 'active', suspended_at = null where id = c_loja;
    raise exception 'FALHOU: reativou uma loja que está sendo apagada';
  exception when sqlstate 'EN002' then null;
  end;
  -- O resto da loja ainda muda, e a vizinha volta normalmente.
  update public.organizations set status = 'canceled', name = 'Loja Exemplo 2' where id = c_loja;
  update public.organizations set status = 'suspended' where id = c_vizinha;
  update public.organizations set status = 'active' where id = c_vizinha;

  -- Só a aberta prende. Terminada, outra pode abrir.
  update public.store_deletions set finished_at = now() where tenant_id = c_loja;
  update public.organizations set status = 'active' where id = c_loja;
  update public.organizations set status = 'suspended' where id = c_loja;
  insert into public.store_deletions (tenant_id) values (c_loja);
  -- Outro toque já a apagou: não há o que começar.
  begin
    insert into public.store_deletions (tenant_id) values (gen_random_uuid());
    raise exception 'FALHOU: abriu a exclusão de uma loja que não existe';
  exception when sqlstate 'EN001' then null;
  end;

  insert into public.store_deletion_settings (automatic) values (false) on conflict do nothing;
  begin
    insert into public.store_deletion_settings (only_row, automatic) values (false, true);
    raise exception 'FALHOU: a chave aceitou uma segunda linha';
  exception when check_violation then null;
  end;
end $$;

select 'loja encerrada: ok' as r;
rollback;
