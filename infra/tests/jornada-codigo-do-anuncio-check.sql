-- Conferência do W0 da Jornada (migração 20261225170000_codigo_do_anuncio.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-codigo-do-anuncio-check.sql
--
-- Existe porque o gate de drift não vê RLS, policy, ACL, CHECK, índice nem corpo de função. Tudo o que escreve fica entre
-- begin e rollback, em duas lojas falsas (TA e TB, ids 20a80000-…). Cada bloco levanta 'FALHOU: …' e o script para ali.
-- Sem erro, a última linha traz `r` com a assinatura dos objetos para a baseline. Dado inventado: telefone 11000000xx.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('20a80000-0000-4000-8000-00000000000a', '20a80000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-codigo-20a8-ta'),
  ('20a80000-0000-4000-8000-00000000000b', '20a80000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-codigo-20a8-tb');

create function pg_temp.espera(p boolean, p_msg text) returns void language plpgsql as $$
begin
  if p is not true then raise exception 'FALHOU: %', p_msg; end if;
end $$;

-- 1) Tabela só do servidor, FK que solta só a coluna, CHECKs, índice e função.
do $$
declare
  v_t constant text := 'public.journey_ad_codes';
  v_f constant text := 'public.journey_sale_upsert(uuid, jsonb)';
begin
  perform pg_temp.espera(to_regclass(v_t) is not null, 'tabela ausente');
  perform pg_temp.espera((select c.relrowsecurity from pg_class c where c.oid = to_regclass(v_t)), 'RLS desligado');
  perform pg_temp.espera(not exists (select 1 from pg_policy p where p.polrelid = to_regclass(v_t)), 'não pode ter policy');
  perform pg_temp.espera(not has_table_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    and not has_table_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    and not has_any_column_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,REFERENCES'), 'anon ou authenticated com privilégio');
  perform pg_temp.espera(has_table_privilege('service_role', v_t, 'SELECT') and has_table_privilege('service_role', v_t, 'INSERT')
    and has_table_privilege('service_role', v_t, 'UPDATE'), 'service_role sem privilégio');
  perform pg_temp.espera(exists (
    select 1 from pg_constraint c where c.conrelid = to_regclass(v_t) and c.contype = 'f' and c.confdeltype = 'c'
       and c.confrelid = 'public.organizations'::regclass), 'sem FK de tenant_id com cascade');
  perform pg_temp.espera(exists (
    select 1 from pg_constraint c where c.conname = 'journey_sales_ad_code_fk' and c.conrelid = 'public.journey_sales'::regclass
       and c.confrelid = to_regclass(v_t) and c.confdeltype = 'n' and cardinality(c.conkey) = 2
       and (select array_agg(a.attname::text) from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any (c.confdelsetcols)) = array['ad_code']),
    'FK de ad_code deve soltar só a coluna');
  perform pg_temp.espera(to_regclass('public.journey_sales_ad_code_idx') is not null, 'índice ausente');
  perform pg_temp.espera(not has_function_privilege('anon', v_f, 'EXECUTE') and not has_function_privilege('authenticated', v_f, 'EXECUTE')
    and has_function_privilege('service_role', v_f, 'EXECUTE'), 'ACL de journey_sale_upsert');
  perform pg_temp.espera((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = v_f::regprocedure),
    'journey_sale_upsert sem security definer ou search_path');
end $$;

-- 2) O formato do código.
do $$
declare
  ta constant uuid := '20a80000-0000-4000-8000-00000000000a';
  v_x text;
begin
  foreach v_x in array array['ABCDE', '12345', '7k3f2', '7K3F', '7K3F22', '7I3F2', '7O3F2', '7U3F2'] loop
    begin
      insert into public.journey_ad_codes (tenant_id, code, platform, campaign) values (ta, v_x, 'meta', 'x');
      raise exception 'FALHOU: aceitou o código %', v_x;
    exception when check_violation then null;
    end;
  end loop;
  begin
    insert into public.journey_ad_codes (tenant_id, code, platform, campaign) values (ta, '7K3F2', 'orkut', 'x');
    raise exception 'FALHOU: aceitou plataforma inválida';
  exception when check_violation then null;
  end;
  begin
    insert into public.journey_ad_codes (tenant_id, code, platform, campaign) values (ta, '7K3F2', 'meta', repeat('x', 201));
    raise exception 'FALHOU: aceitou campanha longa';
  exception when check_violation then null;
  end;
  begin
    insert into public.journey_ad_codes (tenant_id, code, platform, campaign, ad_id) values (ta, '7K3F2', 'meta', 'x', '12a');
    raise exception 'FALHOU: aceitou ad_id com letra';
  exception when check_violation then null;
  end;
  insert into public.journey_ad_codes (tenant_id, code, platform, campaign) values (ta, '7K3F2', 'meta', repeat('🧥', 200));
  delete from public.journey_ad_codes where tenant_id = ta;
end $$;

-- 3) A venda: o código da própria loja grava, o de outra some como o que não existe, ausente não mexe, valor grava por cima.
do $$
declare
  ta constant uuid := '20a80000-0000-4000-8000-00000000000a';
  tb constant uuid := '20a80000-0000-4000-8000-00000000000b';
  v_base constant jsonb := '{"status": "paga", "sold_at": "2026-12-10T15:00:00Z", "value": 100, "phone_key": "1100000001"}';
  a uuid; b uuid; o uuid; p uuid;
  s public.journey_sales;
begin
  insert into public.journey_ad_codes (tenant_id, code, platform, campaign) values
    (ta, '7K3F2', 'meta', 'Inverno'), (ta, '9M4P1', 'google', 'Primavera'), (tb, '8N5Q2', 'meta', 'Da outra loja');

  -- Outra loja e inexistente: a venda nasce sem código, sem erro.
  a := public.journey_sale_upsert(ta, v_base || '{"bling_order_id": 1, "ad_code": "8N5Q2"}');
  b := public.journey_sale_upsert(ta, v_base || '{"bling_order_id": 2, "ad_code": "ZZZ99", "value": 101}');
  perform pg_temp.espera((select count(*) from public.journey_sales where tenant_id = ta and ad_code is not null) = 0,
    'gravou código de outra loja ou inexistente');

  perform public.journey_sale_upsert(ta, '{"bling_order_id": 1, "ad_code": " 7K3F2 "}');
  select * into s from public.journey_sales where id = a;
  perform pg_temp.espera(s.ad_code = '7K3F2' and s.credited_at is null, 'não gravou o código');
  update public.journey_sales set credited_at = now() where id = a;

  -- Ausente, nulo, vazio, de outra loja e o mesmo valor não mexem nem devolvem à fila.
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 1}');
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 1, "ad_code": null}');
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 1, "ad_code": ""}');
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 1, "ad_code": "8N5Q2"}');
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 1, "ad_code": "7K3F2"}');
  select * into s from public.journey_sales where id = a;
  perform pg_temp.espera(s.ad_code = '7K3F2' and s.credited_at is not null, 'mexeu sem precisar');

  perform public.journey_sale_upsert(ta, '{"bling_order_id": 1, "ad_code": "9M4P1"}');
  select * into s from public.journey_sales where id = a;
  perform pg_temp.espera(s.ad_code = '9M4P1' and s.credited_at is null, 'outro código não gravou por cima');

  -- A Yampi que junta com a linha do Bling não tira o código.
  perform public.journey_sale_upsert(ta, v_base || '{"yampi_order_id": "y1", "yampi_at": "2026-12-10T15:00:00Z"}');
  select * into s from public.journey_sales where id = a;
  perform pg_temp.espera(s.ad_code = '9M4P1' and s.yampi_order_id = 'y1'
    and (select count(*) from public.journey_sales where tenant_id = ta) = 2, 'juntar perdeu o código ou dobrou a venda');

  -- Duas linhas viram uma: a venda lançada à mão, já com o código, e o Bling que chega com o id dela.
  delete from public.journey_sales where tenant_id = ta;
  insert into public.orders (tenant_id, phone, value, source, created_at) values (ta, '11900000001', 100, 'manual', '2026-12-10T15:00:00Z') returning id into o;
  p := public.journey_sale_upsert(ta, v_base || jsonb_build_object('order_id', o, 'ad_code', '7K3F2', 'phone_key', null));
  a := public.journey_sale_upsert(ta, v_base || '{"bling_order_id": 3, "phone_key": null}');
  b := public.journey_sale_upsert(ta, jsonb_build_object('bling_order_id', 3, 'order_id', o));
  select * into s from public.journey_sales where id = b;
  perform pg_temp.espera((select count(*) from public.journey_sales where tenant_id = ta) = 1 and s.ad_code = '7K3F2' and s.order_id = o,
    'duas linhas em uma perderam o código');

  -- Pessoa esquecida: o código fica.
  update public.journey_sales set forgotten_at = now() where id = b;
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 3, "value": 100}');
  select * into s from public.journey_sales where id = b;
  perform pg_temp.espera(s.ad_code = '7K3F2' and s.person_id is null and s.phone_key is null, 'esquecer levou o código ou manteve a pessoa');

  -- O crédito aceita a via do anúncio.
  update public.journey_sales set forgotten_at = null where id = b;
  perform pg_temp.espera(public.journey_credit_save(ta, jsonb_build_array(jsonb_build_object(
    'sale_id', b, 'updated_at', (select updated_at from public.journey_sales where id = b), 'first_purchase', true,
    'credits', jsonb_build_array(
      jsonb_build_object('model', 'ultimo', 'via', 'anuncio', 'certainty', 'confirmada', 'kind', 'pago', 'channel', 'Meta', 'campaign', 'Inverno'),
      jsonb_build_object('model', 'primeiro', 'via', 'anuncio', 'certainty', 'confirmada', 'kind', 'pago', 'channel', 'Meta', 'campaign', 'Inverno'))))) = 1,
    'crédito do anúncio não gravou');

  -- Apagar o código (só a loja inteira faz isso) solta a coluna, sem tocar na venda.
  delete from public.journey_ad_codes where tenant_id = ta and code = '7K3F2';
  select * into s from public.journey_sales where id = b;
  perform pg_temp.espera(s.ad_code is null and s.tenant_id = ta, 'a FK não soltou só a coluna');
end $$;

-- 4) Os relatórios com a venda do anúncio, sem nenhuma visita: entra no gasto e no retorno da campanha, o cone não muda,
--    o custo por visita não existe (zero visitas, gasto à parte) e a soma continua a de orders.
do $$
declare
  tb constant uuid := '20a80000-0000-4000-8000-00000000000b';
  o uuid; v uuid; r jsonb; linha jsonb;
begin
  insert into public.ad_spend (tenant_id, utm_campaign, starts_on, ends_on, amount) values (tb, 'Campanha "Verão" 🧥 <b>', '2026-12-01', '2026-12-20', 50);
  insert into public.orders (tenant_id, phone, value, source, created_at) values (tb, '11900000002', 200, 'manual', '2026-12-10T15:00:00Z') returning id into o;
  insert into public.journey_ad_codes (tenant_id, code, platform, campaign) values (tb, '6R7S3', 'meta', 'Campanha "Verão" 🧥 <b>');
  v := public.journey_sale_upsert(tb, jsonb_build_object('order_id', o, 'ad_code', '6R7S3', 'status', 'paga', 'sold_at', '2026-12-10T15:00:00Z', 'value', 200));
  perform public.journey_credit_save(tb, jsonb_build_array(jsonb_build_object('sale_id', v, 'first_purchase', true,
    'updated_at', (select updated_at from public.journey_sales where id = v),
    'credits', (select jsonb_agg(jsonb_build_object('model', m, 'via', 'anuncio', 'certainty', 'confirmada', 'kind', 'pago', 'channel', 'Meta',
      'campaign', 'Campanha "Verão" 🧥 <b>')) from unnest(array['ultimo', 'primeiro']) m))));
  r := public.journey_breakdown(tb, '2026-12-01', '2026-12-20', 'campanha', 'todos', 'ultimo', 'todas');
  linha := r -> 'linhas' -> 0;
  perform pg_temp.espera(jsonb_array_length(r -> 'linhas') = 1 and (linha ->> 'vendido')::numeric = 200 and (linha ->> 'pedidos')::int = 1
    and (linha ->> 'visitas')::int = 0 and (linha ->> 'gasto')::numeric = 50 and (linha ->> 'retorno')::numeric = 4, 'corte por campanha: ' || r::text);
  r := public.journey_report(tb, '2026-12-01', '2026-12-20', 'todos', array['visita', 'pago'], 'ultimo', 'todas');
  perform pg_temp.espera((r ->> 'vendido')::numeric = (select sum(value) from public.orders where tenant_id = tb)
    and (r ->> 'pagos')::int = 1 and r -> 'faixas' = '[0, 0]'::jsonb and (r -> 'certeza' ->> 'confirmada')::numeric = 200
    and r -> 'tipos' -> 0 ->> 'tipo' = 'pago', 'relatório: ' || r::text);
end $$;

select jsonb_object_agg(s.kind || '|' || s.nome, s.sig) as r
  from public.schema_signature() s
 where s.nome in ('journey_ad_codes', 'journey_sales', 'journey_sale_credits')
    or s.nome like 'journey_sale_upsert%';

rollback;
