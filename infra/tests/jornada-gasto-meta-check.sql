-- Conferência do G2 da Jornada (migração 20261225110000_gasto_da_meta.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-gasto-meta-check.sql
--
-- O drift não vê RLS, ACL, CHECK nem gatilho. Tudo o que escreve fica entre begin e rollback, em duas lojas falsas
-- (ids 91a80000-…). Dado inventado. Sem erro, a última linha traz `r` = 'ok'.

begin;

-- 1) A conexão: RLS ligado, nenhuma policy, só service_role. O gatilho de guarda existe.
do $$
declare
  v_t constant text := 'public.meta_ads_connections';
begin
  if to_regclass(v_t) is null then raise exception 'FALHOU: tabela ausente'; end if;
  if (select c.relrowsecurity from pg_class c where c.oid = to_regclass(v_t)) is not true then raise exception 'FALHOU: RLS desligado'; end if;
  if exists (select 1 from pg_policy p where p.polrelid = to_regclass(v_t)) then raise exception 'FALHOU: tem policy'; end if;
  if has_table_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     or has_table_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     or has_any_column_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,REFERENCES')
     or has_any_column_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,REFERENCES') then
    raise exception 'FALHOU: anon ou authenticated com privilégio';
  end if;
  if (has_table_privilege('service_role', v_t, 'SELECT') and has_table_privilege('service_role', v_t, 'INSERT')
          and has_table_privilege('service_role', v_t, 'UPDATE') and has_table_privilege('service_role', v_t, 'DELETE')) is not true then
    raise exception 'FALHOU: service_role sem SELECT/INSERT/UPDATE/DELETE';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.tenant_settings'::regclass
                   and t.tgname = 'tenant_settings_guard_meta_ads_flag' and not t.tgisinternal and t.tgenabled = 'O') then
    raise exception 'FALHOU: tenant_settings sem o gatilho tenant_settings_guard_meta_ads_flag';
  end if;
  if has_function_privilege('authenticated', 'public.tenant_settings_guard_meta_ads_flag()', 'execute')
     or has_function_privilege('anon', 'public.tenant_settings_guard_meta_ads_flag()', 'execute') then
    raise exception 'FALHOU: guarda executável por anon ou authenticated';
  end if;
end $$;

insert into public.organizations (id, name, slug) values
  ('91a80000-0000-4000-8000-000000000001', 'Loja Exemplo G2 A', 'loja-exemplo-g2-a'),
  ('91a80000-0000-4000-8000-000000000002', 'Loja Exemplo G2 B', 'loja-exemplo-g2-b');

-- 2) authenticated não se libera sozinho, nem na linha nova nem na que existe.
do $$
declare
  v_loja constant uuid := '91a80000-0000-4000-8000-000000000001';
begin
  grant insert, update, select on public.tenant_settings to authenticated;
  alter table public.tenant_settings disable row level security;
  insert into public.tenant_settings (tenant_id) values ('91a80000-0000-4000-8000-000000000002');
  set local role authenticated;
  begin
    insert into public.tenant_settings (tenant_id, meta_ads_enabled) values (v_loja, true);
    raise exception 'FALHOU: authenticated inseriu meta_ads_enabled ligado';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.tenant_settings set meta_ads_enabled = true where tenant_id = '91a80000-0000-4000-8000-000000000002';
    raise exception 'FALHOU: authenticated ligou meta_ads_enabled';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

-- 3) Duas lojas com a mesma conta de anúncios: cada uma com o seu gasto.
do $$
declare
  v_a constant uuid := '91a80000-0000-4000-8000-000000000001';
  v_b constant uuid := '91a80000-0000-4000-8000-000000000002';
  v_linhas constant jsonb := '[{"dia":"2026-12-20","custo":10,"impressoes":100,"cliques":5,"perdido":null,
    "campanha":{"id":"120000000001","nome":"Campanha Exemplo","situacao":null},
    "conjunto":{"id":"120000000002","nome":"Conjunto Exemplo","situacao":null},
    "anuncio":{"id":"120000000003","nome":"Anuncio Exemplo","situacao":null}}]';
begin
  insert into public.ad_accounts (tenant_id, platform, account_id, currency, timezone) values
    (v_a, 'meta', 'act_1', 'BRL', 'America/Sao_Paulo'), (v_b, 'meta', 'act_1', 'BRL', 'America/Sao_Paulo');
  perform public.journey_spend_save(v_a, 'meta', 'act_1', date '2026-12-20', date '2026-12-20', v_linhas);
  perform public.journey_spend_save(v_b, 'meta', 'act_1', date '2026-12-20', date '2026-12-20', v_linhas);
  perform public.journey_spend_save(v_b, 'meta', 'act_1', date '2026-12-20', date '2026-12-20', '[]');
  if (select sum(cost) from public.journey_spend(v_a, date '2026-12-20', date '2026-12-20')) is distinct from 10 then
    raise exception 'FALHOU: o gasto da loja A sumiu ou dobrou';
  end if;
  if exists (select 1 from public.journey_spend(v_b, date '2026-12-20', date '2026-12-20') where cost is distinct from 0) then
    raise exception 'FALHOU: a loja B vê gasto da A';
  end if;
  if public.journey_ad_match(v_a, '120000000003', null) is null then raise exception 'FALHOU: o anúncio não achou a campanha'; end if;
  if public.journey_ad_match(v_b, '120000000999', null) is not null then raise exception 'FALHOU: anúncio desconhecido casou'; end if;
end $$;

select 'ok' as r;
rollback;
