-- Conferência do registro de acesso (20261226170000_record_access.sql): a entrada grava sempre, a sessão aberta grava uma vez por
-- pessoa, IP e dia de Brasília, e a exclusão de loja copia no máximo um por dia, sem repetir o que já estava gravado.
--
-- O gate de drift não vê índice, ACL nem corpo de função. Tudo o que escreve fica entre begin e rollback, com loja e logins
-- falsos. Sem erro, a última linha traz `r`. Dado inventado.

begin;
-- Fora de Brasília aparece o dia contado no fuso errado.
set local timezone = 'UTC';

insert into auth.users (id, email) values
  ('e4000000-0000-4000-8000-000000000001', 'dona@registros-de-acesso.invalid'),
  ('e4000000-0000-4000-8000-000000000002', 'sem-loja@registros-de-acesso.invalid');
insert into public.organizations (id, tenant_id, name, slug) values
  ('e3000000-0000-4000-8000-0000000000a1', 'e3000000-0000-4000-8000-0000000000a1', 'Loja Exemplo', 'check-acesso-a1'),
  ('e3000000-0000-4000-8000-0000000000a2', 'e3000000-0000-4000-8000-0000000000a2', 'Segunda Loja', 'check-acesso-a2');

do $$
declare
  c_grava constant text := 'public.record_access(uuid,uuid,inet,boolean)';
begin
  if has_function_privilege('anon', c_grava, 'EXECUTE') or has_function_privilege('authenticated', c_grava, 'EXECUTE') then
    raise exception 'FALHOU: anon ou authenticated grava registro de acesso';
  end if;
  if not has_function_privilege('service_role', c_grava, 'EXECUTE') then
    raise exception 'FALHOU: service_role não grava registro de acesso';
  end if;
  if (select not p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = to_regprocedure(c_grava)) is not true then
    raise exception 'FALHOU: record_access com security definer, ou sem search_path vazio';
  end if;
  -- Só o que a lei pede: nem e-mail, nem nome, nem navegador.
  if (select array_agg(a.attname::text order by a.attnum) from pg_attribute a
       where a.attrelid = 'public.access_records'::regclass and a.attnum > 0 and not a.attisdropped)
     is distinct from array['id', 'tenant_id', 'auth_user_id', 'ip', 'accessed_at', 'source', 'created_at'] then
    raise exception 'FALHOU: access_records mudou de colunas';
  end if;
end $$;

-- Quem grava é o servidor: a função roda com o que ele pode na tabela.
set local role service_role;
do $$
declare
  c_loja constant uuid := 'e3000000-0000-4000-8000-0000000000a1';
  c_segunda constant uuid := 'e3000000-0000-4000-8000-0000000000a2';
  c_plataforma constant uuid := '00000000-0000-0000-0000-000000000001';
  c_dona constant uuid := 'e4000000-0000-4000-8000-000000000001';
  c_sem_loja constant uuid := 'e4000000-0000-4000-8000-000000000002';
  c_meia_noite constant timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_lista text;
begin
  -- Sessão aberta: a segunda chamada do dia não grava, nem com outra loja aberta. Outro IP grava.
  perform public.record_access(c_dona, c_loja, '203.0.113.20', false);
  perform public.record_access(c_dona, c_segunda, '203.0.113.20', false);
  perform public.record_access(c_dona, c_segunda, '2001:db8::20', false);
  select string_agg(host(ip) || ' ' || source || ' ' || right(tenant_id::text, 2), ', ' order by ip) into v_lista
    from public.access_records where auth_user_id = c_dona and accessed_at = now();
  if v_lista is distinct from '203.0.113.20 uso a1, 2001:db8::20 uso a2' then raise exception 'FALHOU: uso com a sessão aberta: %', v_lista; end if;

  -- Entrada: grava sempre, mesmo com o dia já registrado. O relógio para dentro da transação, daí o microssegundo.
  perform public.record_access(c_dona, c_loja, '203.0.113.20', true);
  update public.access_records set accessed_at = accessed_at - interval '1 microsecond' where auth_user_id = c_dona and source = 'entrada';
  perform public.record_access(c_dona, c_loja, '203.0.113.20', true);
  if (select count(*) from public.access_records where auth_user_id = c_dona and source = 'entrada') is distinct from 2 then
    raise exception 'FALHOU: a segunda entrada do dia não ficou';
  end if;

  -- Duas pessoas no mesmo Wi-Fi: cada uma tem o seu.
  perform public.record_access(c_sem_loja, null, '203.0.113.20', false);
  if not exists (select 1 from public.access_records where auth_user_id = c_sem_loja and ip = '203.0.113.20') then
    raise exception 'FALHOU: o acesso de uma pessoa segurou o da outra';
  end if;

  -- Sem loja, fica com a da plataforma. Quem entrou hoje não ganha o de uso.
  perform public.record_access(c_sem_loja, null, '203.0.113.21', true);
  perform public.record_access(c_sem_loja, null, '203.0.113.21', false);
  select string_agg(source || ' ' || tenant_id, ', ') into v_lista from public.access_records where auth_user_id = c_sem_loja and ip = '203.0.113.21';
  if v_lista is distinct from 'entrada ' || c_plataforma then raise exception 'FALHOU: acesso de quem não tem loja: %', v_lista; end if;

  -- O dia é o de Brasília: o acesso de um segundo antes da meia-noite é de ontem, e o da meia-noite é de hoje.
  insert into public.access_records (tenant_id, auth_user_id, ip, accessed_at, source) values
    (c_loja, c_dona, '203.0.113.22', c_meia_noite - interval '1 second', 'uso'),
    (c_loja, c_dona, '203.0.113.23', c_meia_noite, 'entrada');
  perform public.record_access(c_dona, c_loja, '203.0.113.22', false);
  perform public.record_access(c_dona, c_loja, '203.0.113.23', false);
  if (select count(*) from public.access_records where auth_user_id = c_dona and ip = '203.0.113.22') is distinct from 2 then
    raise exception 'FALHOU: o acesso de ontem segurou o de hoje';
  end if;
  if (select count(*) from public.access_records where auth_user_id = c_dona and ip = '203.0.113.23') is distinct from 1 then
    raise exception 'FALHOU: o acesso de hoje não segurou o segundo';
  end if;

  -- Duas chamadas ao mesmo tempo não se veem: quem segura a segunda é o índice.
  begin
    insert into public.access_records (tenant_id, auth_user_id, ip, accessed_at, source)
    values (c_loja, c_dona, '203.0.113.22', c_meia_noite - interval '23 hours', 'uso');
    raise exception 'FALHOU: dois registros de uso no mesmo dia';
  exception when unique_violation then null;
  end;
end $$;
reset role;

-- A exclusão da loja copia o que faltava, e não o dia que já estava gravado com aquele IP.
insert into auth.sessions (id, user_id, created_at, refreshed_at, ip, user_agent) values
  (gen_random_uuid(), 'e4000000-0000-4000-8000-000000000001', now() - interval '40 days', now() at time zone 'utc', '203.0.113.20', 'Mozilla/5.0'),
  (gen_random_uuid(), 'e4000000-0000-4000-8000-000000000001', now() - interval '40 days', (now() - interval '2 days') at time zone 'utc', '203.0.113.20', null),
  (gen_random_uuid(), 'e4000000-0000-4000-8000-000000000001', now(), null, '203.0.113.24', null);
insert into public.legal_acceptances (auth_user_id, tenant_id, document, version, ip, accepted_at) values
  ('e4000000-0000-4000-8000-000000000001', 'e3000000-0000-4000-8000-0000000000a1', 'terms', 'check-1', '2001:db8::20', now()),
  ('e4000000-0000-4000-8000-000000000001', 'e3000000-0000-4000-8000-0000000000a1', 'terms', 'check-2', '2001:db8::20', now() - interval '3 days');

do $$
declare
  c_loja constant uuid := 'e3000000-0000-4000-8000-0000000000a1';
  c_dona constant uuid := 'e4000000-0000-4000-8000-000000000001';
  c_outra constant uuid := 'e4000000-0000-4000-8000-000000000002';
  c_quatro_dias constant timestamptz := (date_trunc('day', now() at time zone 'America/Sao_Paulo') - interval '4 days') at time zone 'America/Sao_Paulo';
  v_antes integer := (select count(*) from public.access_records where auth_user_id = c_dona);
  v_lista text;
begin
  -- O aceite e dois aparelhos no mesmo Wi-Fi, no mesmo dia: fica só o mais recente. Outro IP e outra pessoa não entram na conta.
  insert into public.legal_acceptances (auth_user_id, tenant_id, document, version, ip, accepted_at) values
    (c_dona, c_loja, 'terms', 'check-3', '203.0.113.25', c_quatro_dias + interval '9 hours');
  insert into auth.sessions (id, user_id, created_at, refreshed_at, ip) values
    (gen_random_uuid(), c_dona, now() - interval '40 days', (c_quatro_dias + interval '11 hours') at time zone 'utc', '203.0.113.25'),
    (gen_random_uuid(), c_dona, now() - interval '40 days', (c_quatro_dias + interval '10 hours') at time zone 'utc', '203.0.113.25'),
    (gen_random_uuid(), c_dona, now() - interval '40 days', (c_quatro_dias + interval '8 hours') at time zone 'utc', '203.0.113.27'),
    (gen_random_uuid(), c_outra, now() - interval '40 days', (c_quatro_dias + interval '12 hours') at time zone 'utc', '203.0.113.25');

  if public.keep_access_records(c_loja, array[c_dona, c_outra]) is distinct from 6 then raise exception 'FALHOU: a exclusão não copiou só o que faltava'; end if;
  select string_agg(case auth_user_id when c_dona then 'dona ' else 'outra ' end || host(ip) || ' ' || source || ' '
                    || (now() at time zone 'America/Sao_Paulo')::date - (accessed_at at time zone 'America/Sao_Paulo')::date, ', ' order by accessed_at)
    into v_lista from public.access_records where auth_user_id in (c_dona, c_outra) and source in ('sessao', 'aceite');
  if v_lista is distinct from 'dona 203.0.113.27 sessao 4, dona 203.0.113.25 sessao 4, outra 203.0.113.25 sessao 4, dona 2001:db8::20 aceite 3, '
                              'dona 203.0.113.20 sessao 2, dona 203.0.113.24 sessao 0' then
    raise exception 'FALHOU: o que a exclusão copiou: %', v_lista;
  end if;
  if not exists (select 1 from public.access_records where auth_user_id = c_dona and accessed_at = c_quatro_dias + interval '11 hours') then
    raise exception 'FALHOU: do mesmo dia não ficou o acesso mais recente';
  end if;
  if public.keep_access_records(c_loja, array[c_dona]) is distinct from 0 then raise exception 'FALHOU: repetir duplicou'; end if;

  -- O pedido de exclusão entra mesmo com o dia registrado: é o último acesso.
  if public.keep_access_records(c_loja, array[c_dona], '203.0.113.20') is distinct from 1 then raise exception 'FALHOU: o pedido de exclusão não ficou'; end if;
  -- E no lugar da sessão que ainda não estava gravada, mesmo com o relógio do Auth adiantado.
  insert into auth.sessions (id, user_id, created_at, refreshed_at, ip) values
    (gen_random_uuid(), c_dona, now() - interval '40 days', (now() + interval '1 millisecond') at time zone 'utc', '203.0.113.26');
  perform public.keep_access_records(c_loja, array[c_dona], '203.0.113.26');
  select string_agg(source, ', ') into v_lista from public.access_records where auth_user_id = c_dona and ip = '203.0.113.26';
  if v_lista is distinct from 'exclusao' then raise exception 'FALHOU: o pedido de exclusão e a sessão do mesmo dia: %', v_lista; end if;

  if ((select count(*) from public.access_records where auth_user_id = c_dona) <> v_antes + 7) is not false then
    raise exception 'FALHOU: a exclusão mexeu no que já estava gravado';
  end if;
end $$;

select 'registros de acesso: ok' as r;
rollback;
