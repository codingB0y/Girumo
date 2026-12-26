-- Conferência de 20261226130000_plan_features.sql, nos DOIS bancos, depois de aplicar. Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\plan-features-check.sql
--
-- O drift não vê ACL nem gatilho. Tudo o que escreve fica entre begin e rollback, em duas lojas falsas (ids 91c20000-…). Sem
-- erro, a última linha traz `r` = 'ok' e quantas lojas têm a lista preenchida: antes de o webhook aplicar plano, zero.

begin;

-- 1) A coluna nasce nula, sem valor padrão: a loja que já existia ficou nula. O gatilho está ligado e a função, fechada.
do $$
declare
  v_f constant text := 'public.tenant_settings_guard_plan_features()';
begin
  if not exists (select 1 from pg_attribute a where a.attrelid = 'public.tenant_settings'::regclass and a.attname = 'plan_features'
                   and not a.attisdropped and a.atttypid = 'text[]'::regtype and not a.attnotnull and not a.atthasdef) then
    raise exception 'FALHOU: plan_features ausente, de outro tipo, obrigatória ou com valor padrão';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.tenant_settings'::regclass
                   and t.tgname = 'tenant_settings_guard_plan_features' and not t.tgisinternal and t.tgenabled = 'O'
                   and pg_get_triggerdef(t.oid) like '%BEFORE INSERT OR UPDATE ON%FOR EACH ROW%') then
    raise exception 'FALHOU: tenant_settings sem o gatilho de guarda';
  end if;
  if has_function_privilege('anon', v_f, 'execute') or has_function_privilege('authenticated', v_f, 'execute') then
    raise exception 'FALHOU: % executável por anon ou authenticated', v_f;
  end if;
end $$;

insert into public.organizations (id, name, slug) values
  ('91c20000-0000-4000-8000-000000000001', 'Loja Exemplo C2 A', 'loja-exemplo-c2-a'),
  ('91c20000-0000-4000-8000-000000000002', 'Loja Exemplo C2 B', 'loja-exemplo-c2-b');

-- 2) authenticated e anon não se dão plano, nem na linha nova nem na que existe, nem com a lista vazia. O resto da linha segue
--    livre para eles: o gatilho só olha esta coluna. O privilégio é dado aqui só para o gatilho ser a única barreira.
-- O alter vem antes do grant: `ensure_anon_revoked` tira o privilégio de anon a cada mudança na tabela.
alter table public.tenant_settings disable row level security;
grant insert, update, select on public.tenant_settings to authenticated, anon;
insert into public.tenant_settings (tenant_id) values ('91c20000-0000-4000-8000-000000000002');
do $$
declare
  v_a constant uuid := '91c20000-0000-4000-8000-000000000001';
  v_b constant uuid := '91c20000-0000-4000-8000-000000000002';
  v_papel text;
  v_lista text;
begin
  foreach v_papel in array array['authenticated', 'anon'] loop
    execute format('set local role %I', v_papel);
    foreach v_lista in array array['{bling}', '{}'] loop
      begin
        insert into public.tenant_settings (tenant_id, plan_features) values (v_a, v_lista::text[]);
        raise exception 'FALHOU: % inseriu plan_features', v_papel;
      exception when insufficient_privilege then
        if sqlerrm not like 'plan_features%' then raise exception 'FALHOU: recusado por outro motivo: %', sqlerrm; end if;
      end;
      begin
        update public.tenant_settings set plan_features = v_lista::text[] where tenant_id = v_b;
        raise exception 'FALHOU: % mudou plan_features', v_papel;
      exception when insufficient_privilege then
        if sqlerrm not like 'plan_features%' then raise exception 'FALHOU: recusado por outro motivo: %', sqlerrm; end if;
      end;
    end loop;
    update public.tenant_settings set monthly_goal_contacts = 10 where tenant_id = v_b;
    if not found then raise exception 'FALHOU: % não muda o resto da linha', v_papel; end if;
    reset role;
  end loop;
end $$;

-- 3) O servidor escreve, na linha nova e na que existe. E, com a lista preenchida, authenticated também não a esvazia.
do $$
declare
  v_a constant uuid := '91c20000-0000-4000-8000-000000000001';
  v_b constant uuid := '91c20000-0000-4000-8000-000000000002';
begin
  if (select plan_features from public.tenant_settings where tenant_id = v_b) is not null then
    raise exception 'FALHOU: a loja sem plano não ficou nula';
  end if;
  set local role service_role;
  insert into public.tenant_settings (tenant_id, plan_features) values (v_a, '{journey,chat}');
  update public.tenant_settings set plan_features = '{}' where tenant_id = v_b;
  reset role;
  if (select plan_features from public.tenant_settings where tenant_id = v_a) is distinct from array['journey', 'chat']
     or (select plan_features from public.tenant_settings where tenant_id = v_b) is distinct from array[]::text[] then
    raise exception 'FALHOU: o servidor não gravou plan_features';
  end if;
  set local role authenticated;
  begin
    update public.tenant_settings set plan_features = null where tenant_id = v_b;
    raise exception 'FALHOU: authenticated apagou plan_features e tirou as travas';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

select 'ok' as r, count(*) filter (where s.plan_features is not null and s.tenant_id::text not like '91c20000-%') as lojas_com_lista
  from public.tenant_settings s;
rollback;
