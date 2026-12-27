-- Conferência de 20261226150000_setup_orders.sql, nos DOIS bancos, depois de aplicar. Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\setup-orders-check.sql
--
-- O drift não vê ACL. Tudo o que escreve fica entre begin e rollback, em duas lojas falsas (ids 91c50000-…).

begin;

-- 1) Fechada: RLS ligado, nenhuma policy, nenhum privilégio para quem entra pelo navegador.
do $$
declare
  v_papel text;
  v_priv text;
begin
  if (select relrowsecurity from pg_class where oid = 'public.setup_orders'::regclass) is not true then
    raise exception 'FALHOU: setup_orders sem RLS';
  end if;
  if exists (select 1 from pg_policy where polrelid = 'public.setup_orders'::regclass) then
    raise exception 'FALHOU: setup_orders ganhou policy';
  end if;
  foreach v_papel in array array['anon', 'authenticated'] loop
    foreach v_priv in array array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'] loop
      if has_table_privilege(v_papel, 'public.setup_orders', v_priv) then
        raise exception 'FALHOU: % tem % em setup_orders', v_papel, v_priv;
      end if;
    end loop;
  end loop;
end $$;

insert into public.organizations (id, name, slug) values
  ('91c50000-0000-4000-8000-000000000001', 'Loja Exemplo C5 A', 'loja-exemplo-c5-a'),
  ('91c50000-0000-4000-8000-000000000002', 'Loja Exemplo C5 B', 'loja-exemplo-c5-b');

-- 2) Uma aberta por loja, com 30 dias. A lista nula e a vazia são guardadas como são. Fechar libera a próxima.
set local role service_role;
do $$
declare
  v_a constant uuid := '91c50000-0000-4000-8000-000000000001';
  v_b constant uuid := '91c50000-0000-4000-8000-000000000002';
  v_admin constant uuid := '91c50000-0000-4000-8000-0000000000aa';
  v_dias interval;
begin
  insert into public.setup_orders (tenant_id, opened_by) values (v_a, v_admin) returning expires_at - opened_at into v_dias;
  if (v_dias <> interval '30 days') is not false then raise exception 'FALHOU: o prazo é de %', v_dias; end if;
  insert into public.setup_orders (tenant_id, opened_by, previous_plan_features) values (v_b, v_admin, '{}');
  if (select previous_plan_features from public.setup_orders where tenant_id = v_a) is not null
     or (select previous_plan_features from public.setup_orders where tenant_id = v_b) is distinct from array[]::text[] then
    raise exception 'FALHOU: a lista de antes não voltou como entrou';
  end if;
  begin
    insert into public.setup_orders (tenant_id, opened_by) values (v_a, v_admin);
    raise exception 'FALHOU: duas montagens abertas na mesma loja';
  exception when unique_violation then null;
  end;
  begin
    update public.setup_orders set closed_at = now() where tenant_id = v_a;
    raise exception 'FALHOU: fechou sem dizer por quê';
  exception when check_violation then null;
  end;
  begin
    update public.setup_orders set closed_at = now(), closed_reason = 'outra' where tenant_id = v_a;
    raise exception 'FALHOU: fechou com motivo inventado';
  exception when check_violation then null;
  end;
  update public.setup_orders set closed_at = now(), closed_reason = 'sem_ok', settled_at = now() where tenant_id = v_a;
  insert into public.setup_orders (tenant_id, opened_by) values (v_a, v_admin);
end $$;
reset role;

-- 3) Apagar a loja leva a montagem.
delete from public.organizations where id = '91c50000-0000-4000-8000-000000000002';
do $$
begin
  if exists (select 1 from public.setup_orders where tenant_id = '91c50000-0000-4000-8000-000000000002') then
    raise exception 'FALHOU: a montagem ficou depois da loja apagada';
  end if;
end $$;

select 'ok' as r;
rollback;
