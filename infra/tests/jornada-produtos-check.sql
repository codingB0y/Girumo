-- Conferência do M7 da Jornada (migração 20261225010000_produtos_da_yampi.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-produtos-check.sql
--
-- O gate de drift não vê RLS, policy, ACL, CHECK nem índice. Tudo o que escreve fica entre begin e rollback, numa
-- loja falsa. Sem erro, a última linha traz `r`. Dado inventado.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('5a7e0000-0000-4000-8000-00000000007a', '5a7e0000-0000-4000-8000-00000000007a', 'Loja Exemplo', 'check-produtos-5a7e');

do $$
declare
  v_t text;
begin
  foreach v_t in array array['public.store_products', 'public.store_product_sync'] loop
    if to_regclass(v_t) is null then
      raise exception 'FALHOU: tabela % ausente', v_t;
    end if;
    if (select c.relrowsecurity from pg_class c where c.oid = to_regclass(v_t)) is not true then
      raise exception 'FALHOU: RLS desligado em %', v_t;
    end if;
    if exists (select 1 from pg_policy p where p.polrelid = to_regclass(v_t)) then
      raise exception 'FALHOU: % não pode ter policy (guarda o custo)', v_t;
    end if;
    if has_table_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,REFERENCES')
       or has_table_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: anon ou authenticated com privilégio em %', v_t;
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

  if to_regclass('public.store_products_slug_idx') is null
     or to_regclass('public.store_products_categoria_idx') is null
     or to_regclass('public.yampi_events_tenant_received_idx') is null then
    raise exception 'FALHOU: índice ausente';
  end if;
end $$;

-- CHECKs: cada linha torta é recusada.
do $$
declare
  v_caso text;
begin
  foreach v_caso in array array[
    'price => 0', 'promo_price => 10', 'stock => -1', 'slug => ''Com Espaco''', 'images => ''{}''::jsonb',
    'showcase => ''[]''::jsonb', 'checkout_host => ''pag.exemplo.com/x''', 'checkout_token => ''a/b?c''', 'cost => -1'
  ] loop
    begin
      insert into public.store_products (tenant_id, sku_id, product_id, name, slug, price)
      values ('5a7e0000-0000-4000-8000-00000000007a', 1, 1, 'Conjunto Exemplo', 'conjunto-exemplo', 10);
      execute format('update public.store_products set %s where tenant_id = %L and sku_id = 1',
                     replace(v_caso, '=>', '='), '5a7e0000-0000-4000-8000-00000000007a');
      raise exception 'FALHOU: aceitou %', v_caso;
    exception when check_violation then
      null;
    end;
  end loop;
end $$;

select 'jornada-produtos ok' as r;

rollback;
