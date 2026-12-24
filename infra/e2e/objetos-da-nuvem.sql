-- Objetos que os bancos da nuvem tem e nenhuma migracao cria. Roda antes da cadeia, so no
-- Supabase local do e2e (infra/e2e/subir-banco-local.sh).

-- `ensure_rls`: o gatilho que liga RLS sozinho em tabela nova de `public`. Existe em dev e em
-- prod (docs/audits/2026-08-22-audit-skills.md). Sem ele, tabela de PR que esqueceu o RLS se
-- comportaria aqui de um jeito e na nuvem de outro.
create or replace function public.rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  cmd record;
begin
  for cmd in
    select * from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table', 'partitioned table')
      and schema_name = 'public'
  loop
    execute format('alter table if exists %s enable row level security', cmd.object_identity);
  end loop;
end;
$$;

drop event trigger if exists ensure_rls;
create event trigger ensure_rls
  on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function public.rls_auto_enable();
