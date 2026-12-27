-- Conferencia da migracao 20261226110000_acquisition_detail.sql. Tudo entre begin e rollback.
begin;

insert into public.acquisition_events (event_name, source_path, placement, plan, visit_id)
values ('signup_click', '/', 'planos-p', 'p', '00000000-check-visita');

do $$
declare
  coluna text;
  valor  text;
begin
  for coluna, valor in
    values ('placement', 'Com Espaco'), ('placement', repeat('a', 41)), ('plan', 'x'), ('visit_id', 'curto')
  loop
    begin
      execute format(
        'insert into public.acquisition_events (event_name, source_path, %I) values (%L, %L, %L)',
        coluna, 'page_view', '/', valor);
      raise exception 'FALHOU: % aceitou o valor %', coluna, valor;
    exception when check_violation then null;
    end;
  end loop;

  if (select relrowsecurity from pg_class where oid = 'public.acquisition_events'::regclass) is not true then
    raise exception 'FALHOU: acquisition_events sem RLS';
  end if;
  if exists (select 1 from pg_policy where polrelid = 'public.acquisition_events'::regclass) then
    raise exception 'FALHOU: acquisition_events ganhou policy, e so o servidor deve ler';
  end if;
  if has_table_privilege('anon', 'public.acquisition_events', 'select, insert, update, delete') then
    raise exception 'FALHOU: anon tem privilegio em acquisition_events';
  end if;
end $$;

rollback;
