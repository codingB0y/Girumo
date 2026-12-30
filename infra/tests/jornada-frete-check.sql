-- Conferência do M9b e do F32 da Jornada (migrações 20261225050000_frete_nas_paginas.sql e
-- 20261230020000_motivo_do_frete.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-frete-check.sql
--
-- O gate de drift não vê privilégio nem RLS. Só lê. Sem erro, a última linha traz `r`.

do $$
declare
  v_c text;
begin
  foreach v_c in array array['quote_order_id', 'quote_checked_at', 'quote_error', 'quote_error_at'] loop
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'yampi_connections'
                      and column_name = v_c and is_nullable = 'YES' and column_default is null) then
      raise exception 'FALHOU: coluna % ausente, obrigatória ou com valor padrão', v_c;
    end if;
    if has_column_privilege('anon', 'public.yampi_connections', v_c, 'SELECT,INSERT,UPDATE,REFERENCES')
       or has_column_privilege('authenticated', 'public.yampi_connections', v_c, 'SELECT,INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: anon ou authenticated com privilégio em %', v_c;
    end if;
  end loop;
  if (select c.relrowsecurity from pg_class c where c.oid = 'public.yampi_connections'::regclass) is not true then
    raise exception 'FALHOU: RLS desligado em yampi_connections';
  end if;
end $$;

select 'jornada-frete ok' as r;
