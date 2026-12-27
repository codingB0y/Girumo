-- Conferência do V1 da Jornada (migração 20261224200000_jornada_vendas.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-vendas-check.sql
--
-- Existe porque o gate de drift não vê RLS, policy, ACL, CHECK, índice, trigger nem corpo de função. Tudo o que
-- escreve fica entre begin e rollback, em duas lojas falsas (TA e TB, ids 20a70000-…). Cada bloco levanta
-- 'FALHOU: …' e o script para ali. Sem erro, a última linha traz `r` com a assinatura dos objetos para a baseline.
-- Concorrência não cabe aqui (uma conexão só): infra/tests/jornada-vendas-concorrencia.sh, num Postgres local.
-- Dado inventado: chaves de telefone 11000000xx, nada de loja real.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('20a70000-0000-4000-8000-00000000000a', '20a70000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-vendas-20a7-ta'),
  ('20a70000-0000-4000-8000-00000000000b', '20a70000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-vendas-20a7-tb');

-- 1) Tabelas: RLS e UMA policy, só de leitura; anon sem nada; authenticated só SELECT; service_role com tudo.
do $$
declare
  v_t text;
  v_ruins text;
begin
  foreach v_t in array array['public.journey_sales', 'public.journey_sale_credits', 'public.journey_sources'] loop
    if to_regclass(v_t) is null then
      raise exception 'FALHOU: tabela % ausente', v_t;
    end if;
    if (select c.relrowsecurity from pg_class c where c.oid = to_regclass(v_t)) is not true then
      raise exception 'FALHOU: RLS desligado em %', v_t;
    end if;
    if (select count(*) from pg_policy p where p.polrelid = to_regclass(v_t)) <> 1
       or not exists (
         select 1 from pg_policy p
          where p.polrelid = to_regclass(v_t) and p.polcmd = 'r' and p.polpermissive
            and p.polroles = array[(select r.oid from pg_roles r where r.rolname = 'authenticated')]
            and pg_get_expr(p.polqual, p.polrelid) = 'app.has_membership(tenant_id)' and p.polwithcheck is null) then
      raise exception 'FALHOU: % precisa de UMA policy, de SELECT, por app.has_membership(tenant_id)', v_t;
    end if;
    if has_table_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: anon com privilégio em %', v_t;
    end if;
    if not has_table_privilege('authenticated', v_t, 'SELECT')
       or has_table_privilege('authenticated', v_t, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('authenticated', v_t, 'INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: authenticated deve ter só SELECT em %', v_t;
    end if;
    if (has_table_privilege('service_role', v_t, 'SELECT') and has_table_privilege('service_role', v_t, 'INSERT')
            and has_table_privilege('service_role', v_t, 'UPDATE') and has_table_privilege('service_role', v_t, 'DELETE')) is not true then
      raise exception 'FALHOU: service_role sem SELECT/INSERT/UPDATE/DELETE em %', v_t;
    end if;
    if not exists (
      select 1 from pg_constraint c where c.conrelid = to_regclass(v_t) and c.contype = 'f' and c.confdeltype = 'c'
         and c.confrelid = 'public.organizations'::regclass) then
      raise exception 'FALHOU: % sem FK de tenant_id para organizations com cascade', v_t;
    end if;
  end loop;

  -- As que só soltam a ligação anulam uma coluna, nunca o tenant_id.
  select string_agg(x.nome, ', ') into v_ruins
    from (values
      ('journey_sales', 'journey_sales_order_fk', 'orders', 1, 'n', 'order_id'),
      ('journey_sales', 'journey_sales_person_fk', 'journey_people', 2, 'n', 'person_id'),
      ('journey_sales', 'journey_sales_visitor_fk', 'journey_visitors', 2, 'n', 'visitor_id'),
      ('journey_sale_credits', 'journey_sale_credits_sale_fk', 'journey_sales', 2, 'c', null),
      ('journey_sale_credits', 'journey_sale_credits_visit_fk', 'journey_visits', 2, 'n', 'visit_id')
    ) as x(tabela, nome, alvo, colunas, no_delete, anula)
   where not exists (
     select 1 from pg_constraint c
      where c.conrelid = ('public.' || x.tabela)::regclass and c.conname = x.nome and c.contype = 'f'
        and c.confrelid = ('public.' || x.alvo)::regclass and cardinality(c.conkey) = x.colunas
        and c.confdeltype = x.no_delete::"char"
        and (x.anula is null or (
          select array_agg(a.attname::text) from pg_attribute a
           where a.attrelid = c.conrelid and a.attnum = any (c.confdelsetcols)) = array[x.anula]));
  if v_ruins is not null then
    raise exception 'FALHOU: FK fora do contrato: %', v_ruins;
  end if;

  select string_agg(x.nome, ', ') into v_ruins
    from unnest(array['journey_sales_sold_idx', 'journey_sales_person_idx', 'journey_sales_phone_idx',
      'journey_sales_visitor_idx', 'journey_sales_yampi_number_idx', 'journey_sales_store_number_idx',
      'journey_sales_sem_credito_idx', 'journey_sales_detalhe_idx', 'journey_sale_credits_visit_idx',
      'journey_sales_order_key', 'journey_sales_bling_key', 'journey_sales_yampi_key']) as x(nome)
   where to_regclass('public.' || x.nome) is null;
  if v_ruins is not null then
    raise exception 'FALHOU: índice ausente: %', v_ruins;
  end if;
end $$;

-- Ajudas. venda(): a chamada, com o que quase nunca muda. foto(): a loja inteira, para provar que nada mudou.
create function pg_temp.espera(p boolean, p_msg text) returns void language plpgsql as $$
begin
  if p is not true then raise exception 'FALHOU: %', p_msg; end if;
end $$;
create function pg_temp.venda(p_tenant uuid, p_ids jsonb, p_mais jsonb default '{}') returns uuid language sql as $$
  select public.journey_sale_upsert(p_tenant, jsonb_build_object(
    'status', 'paga', 'sold_at', '2026-12-10T15:00:00Z', 'value', 100, 'phone_key', '1100000001')
    || case when p_ids ? 'yampi_order_id' then '{"yampi_at": "2026-12-10T15:00:00Z"}'::jsonb else '{}' end
    || p_ids || p_mais) $$;
create function pg_temp.linha(p_id uuid) returns public.journey_sales language sql as $$
  select * from public.journey_sales where id = p_id $$;
create function pg_temp.conta(p_tenant uuid) returns bigint language sql as $$
  select count(*) from public.journey_sales where tenant_id = p_tenant $$;
create function pg_temp.foto(p_tenant uuid) returns text language sql as $$
  select coalesce((select jsonb_agg(to_jsonb(s) order by s.id) from public.journey_sales s where s.tenant_id = p_tenant), '[]')::text
      || coalesce((select jsonb_agg(to_jsonb(c) order by c.sale_id, c.model) from public.journey_sale_credits c where c.tenant_id = p_tenant), '[]')::text $$;
create function pg_temp.zera(p_tenant uuid) returns void language sql as $$
  delete from public.journey_sales where tenant_id = p_tenant;
  delete from public.journey_visitors where tenant_id = p_tenant;
  delete from public.journey_people where tenant_id = p_tenant;
  delete from public.orders where tenant_id = p_tenant $$;
create function pg_temp.pedido(p_tenant uuid, p_origem text default 'bling', p_valor numeric default 100) returns uuid language sql as $$
  insert into public.orders (tenant_id, phone, value, source, created_at)
  values (p_tenant, '11900000001', p_valor, p_origem, '2026-12-10T15:00:00Z') returning id $$;
create function pg_temp.bling_ligado(p_tenant uuid, p_liga boolean) returns void language plpgsql as $$
begin
  delete from public.bling_connections where tenant_id = p_tenant;
  if p_liga then insert into public.bling_connections (tenant_id, status) values (p_tenant, 'ativa'); end if;
end $$;

-- 2) Uma linha por pedido.
do $$
declare
  ta constant uuid := '20a70000-0000-4000-8000-00000000000a';
  tb constant uuid := '20a70000-0000-4000-8000-00000000000b';
  v_ordem text[];
  v_x text;
  v_foto text;
  a uuid; b uuid; o uuid; o2 uuid; p uuid; q uuid; g uuid; g2 uuid;
  s public.journey_sales;
begin
  perform pg_temp.bling_ligado(ta, true);

  -- Yampi antes do Bling, e Bling antes da Yampi.
  a := pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"sold_at": "2026-12-09T15:00:00Z", "status": "aberta", "paid_at": "2026-12-09T16:00:00Z"}');
  b := pg_temp.venda(ta, '{"bling_order_id": 1}');
  s := pg_temp.linha(b);
  perform pg_temp.espera(pg_temp.conta(ta) = 1 and (s.yampi_order_id, s.bling_order_id, s.status) = ('y1', 1, 'paga')
    and s.sold_at = '2026-12-10T15:00:00Z' and s.paid_at = '2026-12-09T16:00:00Z', 'yampi e depois bling: uma linha, com a situação e a data do Bling');
  v_foto := pg_temp.foto(ta);
  perform pg_temp.espera(pg_temp.venda(ta, '{"bling_order_id": 1}') = b
    and pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"sold_at": "2026-12-09T15:00:00Z", "status": "aberta", "paid_at": "2026-12-09T16:00:00Z"}') = b, 'repetir devolve outra linha');
  perform pg_temp.espera(pg_temp.foto(ta) = v_foto, 'repetir mudou alguma coisa');
  perform pg_temp.zera(ta);
  a := pg_temp.venda(ta, '{"bling_order_id": 1}');
  b := pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"status": "aberta"}');
  s := pg_temp.linha(a);
  perform pg_temp.espera(a = b and pg_temp.conta(ta) = 1 and s.status = 'paga' and s.yampi_status = 'aberta', 'bling e depois yampi: uma linha');

  -- Dois pedidos de verdade iguais, em qualquer ordem: dois pares.
  foreach v_x in array array['b1 b2 y1 y2', 'y1 y2 b1 b2', 'b1 y1 y2 b2', 'y1 b1 b2 y2', 'y2 b1 y1 b2', 'b2 y1 b1 y2'] loop
    perform pg_temp.zera(ta);
    v_ordem := string_to_array(v_x, ' ');
    for i in 1..4 loop
      perform pg_temp.venda(ta, case when v_ordem[i] like 'b%' then jsonb_build_object('bling_order_id', right(v_ordem[i], 1)::int)
                                     else jsonb_build_object('yampi_order_id', v_ordem[i]) end);
    end loop;
    perform pg_temp.espera(pg_temp.conta(ta) = 2 and not exists (
      select 1 from public.journey_sales where tenant_id = ta and num_nulls(bling_order_id, yampi_order_id) > 0), 'dois pares na ordem ' || v_x);
  end loop;

  -- O que não casa: sem telefone, outro valor, mais de 3 dias, outra loja, telefone da loja, números diferentes.
  perform pg_temp.zera(ta);
  perform pg_temp.venda(ta, '{"bling_order_id": 1}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"phone_key": null}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y2"}', '{"value": 100.01}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y3"}', '{"sold_at": "2026-12-14T12:00:00Z"}');
  perform pg_temp.venda(tb, '{"yampi_order_id": "y1"}');
  perform pg_temp.espera(pg_temp.conta(ta) = 4 and pg_temp.conta(tb) = 1, 'casou o que não devia');
  a := pg_temp.venda(ta, '{"yampi_order_id": "y4"}', '{"sold_at": "2026-12-14T02:59:00Z"}');
  perform pg_temp.espera((pg_temp.linha(a)).bling_order_id = 1, 'três dias de São Paulo, às 23h59');
  perform pg_temp.zera(ta); perform pg_temp.zera(tb);
  insert into public.journey_sites (tenant_id, site_key, own_keys) values (ta, 'gs_20a7000000000001', array['1100000099']);
  perform pg_temp.venda(ta, '{"bling_order_id": 1}', '{"phone_key": "1100000099"}');
  a := pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"phone_key": "1100000099"}');
  perform pg_temp.espera(pg_temp.conta(ta) = 2 and (pg_temp.linha(a)).phone_key is null, 'casou pelo telefone da loja');
  perform pg_temp.zera(ta);
  perform pg_temp.venda(ta, '{"bling_order_id": 1, "store_number": "501"}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y2", "yampi_number": "502"}');
  perform pg_temp.espera(pg_temp.conta(ta) = 2, 'casou números diferentes');
  -- A de data mais perto; empate, a mais antiga.
  perform pg_temp.zera(ta);
  perform pg_temp.venda(ta, '{"yampi_order_id": "longe"}', '{"sold_at": "2026-12-08T15:00:00Z"}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "depois"}', '{"sold_at": "2026-12-11T15:00:00Z"}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "antes"}', '{"sold_at": "2026-12-09T15:00:00Z"}');
  a := pg_temp.venda(ta, '{"bling_order_id": 1}');
  perform pg_temp.espera((pg_temp.linha(a)).yampi_order_id = 'antes', 'mais perto, e no empate a mais antiga');

  -- O número casa mesmo com telefone e valor diferentes, nos dois sentidos.
  perform pg_temp.zera(ta);
  a := pg_temp.venda(ta, '{"yampi_order_id": "y1", "yampi_number": "501"}', '{"phone_key": "1100000002", "value": 90}');
  b := pg_temp.venda(ta, '{"bling_order_id": 1, "store_number": " 501 "}');
  perform pg_temp.espera(pg_temp.conta(ta) = 1 and (pg_temp.linha(b)).value = 100 and (pg_temp.linha(b)).phone_key = '1100000001', 'número: yampi antes');
  a := pg_temp.venda(ta, '{"bling_order_id": 2, "store_number": "777"}', '{"value": 80}');
  b := pg_temp.venda(ta, '{"yampi_order_id": "y7", "yampi_number": "777"}');
  perform pg_temp.espera(a = b and pg_temp.conta(ta) = 2, 'número: bling antes');

  -- O número que chega depois absorve a linha solta, sem perder nada.
  perform pg_temp.zera(ta);
  o := pg_temp.pedido(ta);
  insert into public.journey_people (tenant_id) values (ta) returning id into p;
  insert into public.journey_visitors (tenant_id, visitor_key) values (ta, rpad('aaaaa', 26, '0')) returning id into g;
  a := pg_temp.venda(ta, jsonb_build_object('bling_order_id', 1, 'order_id', o), '{"phone_key": null}');
  b := pg_temp.venda(ta, '{"yampi_order_id": "y1", "yampi_number": "501"}', jsonb_build_object('person_id', p, 'visitor_id', g, 'visitor_via', 'yampi',
    'items', '[{"nome": "Vestido", "sku": "V1", "quantidade": 2, "preco": 50, "cpf": "segredo"}]'::jsonb));
  perform pg_temp.espera(a <> b, 'sem telefone não casa');
  update public.journey_sales set declared = 'indicacao', declared_at = now() where id = b;
  insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty, kind, channel)
  values (ta, b, 'ultimo', 'declarada', 'declarada', 'indefinido', 'Indicação'), (ta, b, 'primeiro', 'declarada', 'declarada', 'indefinido', 'Indicação');
  perform pg_temp.espera(public.journey_sale_upsert(ta, '{"bling_order_id": 1, "store_number": "501"}') = a, 'absorver: fica a que tem order_id');
  s := pg_temp.linha(a);
  perform pg_temp.espera(pg_temp.conta(ta) = 1 and s.order_id = o and s.yampi_order_id = 'y1' and s.person_id = p and s.visitor_id = g
    and s.visitor_via = 'yampi' and s.declared = 'indicacao' and s.declared_at is not null and s.credited_at is null
    and s.items = '[{"nome": "Vestido", "sku": "V1", "quantidade": 2, "preco": 50}]', 'absorver: perdeu alguma coisa: ' || to_jsonb(s)::text);
  perform pg_temp.espera((select count(*) from public.journey_sale_credits where sale_id = a) = 2, 'absorver: o crédito não veio');

  -- O número desfaz o par cruzado que a aproximação fez.
  perform pg_temp.zera(ta);
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1", "yampi_number": "501"}', '{"sold_at": "2026-12-10T10:00:00Z", "items": [{"nome": "Um"}]}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y2", "yampi_number": "502"}', '{"sold_at": "2026-12-10T11:00:00Z", "items": [{"nome": "Dois"}]}');
  a := pg_temp.venda(ta, '{"bling_order_id": 2}', '{"sold_at": "2026-12-10T09:00:00Z"}');
  b := pg_temp.venda(ta, '{"bling_order_id": 1}', '{"sold_at": "2026-12-10T09:00:00Z"}');
  perform pg_temp.espera((pg_temp.linha(a)).yampi_order_id = 'y1' and (pg_temp.linha(b)).yampi_order_id = 'y2', 'o cruzamento de partida');
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 2, "store_number": "502"}');
  perform pg_temp.espera((pg_temp.linha(a)).yampi_order_id = 'y2' and (pg_temp.linha(a)).items -> 0 ->> 'nome' = 'Dois'
    and (pg_temp.linha(b)).yampi_order_id = 'y1' and (pg_temp.linha(b)).items -> 0 ->> 'nome' = 'Um' and pg_temp.conta(ta) = 2, 'o número não desfez o cruzamento');
  -- E quando a Yampi certa ainda está solta: a errada volta a ficar solta, com a situação dela.
  perform pg_temp.zera(ta);
  a := pg_temp.venda(ta, '{"bling_order_id": 1}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y2", "yampi_number": "502"}', '{"status": "aberta"}');
  b := pg_temp.venda(ta, '{"yampi_order_id": "y1", "yampi_number": "501"}');
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 1, "store_number": "501"}');
  perform pg_temp.espera((pg_temp.linha(a)).yampi_order_id = 'y1' and (pg_temp.linha(b)).yampi_order_id = 'y2' and (pg_temp.linha(b)).status = 'aberta', 'a linha solta errada');

  -- Loja com Bling: a Yampi não casa com a venda lançada à mão. Sem Bling, casa, nas duas ordens.
  perform pg_temp.zera(ta);
  o := pg_temp.pedido(ta, 'manual');
  a := pg_temp.venda(ta, jsonb_build_object('order_id', o));
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}');
  perform pg_temp.espera(pg_temp.conta(ta) = 2, 'com Bling, casou com a lançada à mão');
  perform pg_temp.zera(ta); perform pg_temp.bling_ligado(ta, false);
  o := pg_temp.pedido(ta, 'manual');
  a := pg_temp.venda(ta, jsonb_build_object('order_id', o));
  perform pg_temp.espera(pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"status": "aberta"}') = a and (pg_temp.linha(a)).status = 'paga', 'sem Bling, à mão e depois yampi');
  -- Cancelada na Yampi e apagada em Vendas: deixa de estar paga.
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"status": "cancelada", "yampi_at": "2026-12-11T15:00:00Z"}');
  perform pg_temp.espera((pg_temp.linha(a)).status = 'paga', 'a lançada à mão é sempre paga');
  update public.journey_sales set credited_at = now() where id = a;
  delete from public.orders where id = o;
  s := pg_temp.linha(a);
  perform pg_temp.espera(s.order_id is null and s.status = 'cancelada' and s.credited_at is null, 'apagar a venda: a linha volta a seguir a Yampi');
  perform pg_temp.zera(ta);
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}');
  o := pg_temp.pedido(ta, 'manual');
  a := pg_temp.venda(ta, jsonb_build_object('order_id', o));
  perform pg_temp.espera(pg_temp.conta(ta) = 1 and (pg_temp.linha(a)).yampi_order_id = 'y1', 'sem Bling, yampi e depois à mão');

  -- O Bling apaga a venda de orders e cria outra: a mesma linha, com o que ela sabia, na ordem que for.
  perform pg_temp.zera(ta); perform pg_temp.bling_ligado(ta, true);
  o := pg_temp.pedido(ta);
  a := pg_temp.venda(ta, jsonb_build_object('bling_order_id', 1, 'order_id', o));
  update public.journey_sales set declared = 'google' where id = a;
  delete from public.orders where id = o;
  perform pg_temp.espera((pg_temp.linha(a)).order_id is null and (pg_temp.linha(a)).tenant_id = ta, 'apagar pelo Bling');
  perform pg_temp.venda(ta, '{"bling_order_id": 1}', '{"status": "aberta"}');
  o2 := pg_temp.pedido(ta);
  perform pg_temp.espera(pg_temp.venda(ta, jsonb_build_object('bling_order_id', 1, 'order_id', o2)) = a and (pg_temp.linha(a)).order_id = o2
    and (pg_temp.linha(a)).declared = 'google' and pg_temp.conta(ta) = 1, 'o pedido que voltou a ser venda');
  -- A venda chegou por orders, sem o id do Bling, enquanto a linha do Bling já existia: vira uma.
  perform pg_temp.zera(ta);
  a := pg_temp.venda(ta, '{"bling_order_id": 1}');
  o := pg_temp.pedido(ta);
  b := pg_temp.venda(ta, jsonb_build_object('order_id', o));
  perform pg_temp.espera(a <> b, 'só com order_id não há como saber');
  perform pg_temp.espera(pg_temp.venda(ta, jsonb_build_object('bling_order_id', 1, 'order_id', o)) = a and pg_temp.conta(ta) = 1
    and (pg_temp.linha(a)).order_id = o, 'as duas linhas do mesmo pedido do Bling');
  -- E a que só existia por orders ganha o id do Bling.
  perform pg_temp.zera(ta);
  o := pg_temp.pedido(ta);
  a := pg_temp.venda(ta, jsonb_build_object('order_id', o));
  perform pg_temp.espera(pg_temp.venda(ta, jsonb_build_object('bling_order_id', 1, 'order_id', o)) = a and (pg_temp.linha(a)).bling_order_id = 1, 'orders antes do Bling');

  -- Avisos da Yampi fora de ordem; no mesmo segundo, a situação não anda para trás; cancelar depois cancela.
  perform pg_temp.zera(ta);
  a := pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"status": "paga", "yampi_at": "2026-12-10T16:00:00Z"}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"status": "aberta", "yampi_at": "2026-12-10T15:00:00Z", "value": 1}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"status": "aberta", "yampi_at": "2026-12-10T16:00:00Z"}');
  perform pg_temp.espera((pg_temp.linha(a)).status = 'paga' and (pg_temp.linha(a)).value = 100, 'aviso velho valeu');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"status": "cancelada", "yampi_at": "2026-12-10T17:00:00Z"}');
  perform pg_temp.espera((pg_temp.linha(a)).status = 'cancelada', 'aviso novo não valeu');

  -- Não cria venda sem situação, data ou valor; nem com pedido que não existe, ou é de outra loja.
  perform pg_temp.zera(ta);
  o := pg_temp.pedido(tb);
  perform pg_temp.espera(public.journey_sale_upsert(ta, '{"bling_order_id": 9, "status": "cancelada"}') is null
    and public.journey_sale_upsert(ta, jsonb_build_object('order_id', o, 'status', 'paga', 'sold_at', now(), 'value', 1)) is null
    and public.journey_sale_upsert(ta, jsonb_build_object('order_id', gen_random_uuid(), 'status', 'paga', 'sold_at', now(), 'value', 1)) is null
    and pg_temp.conta(ta) = 0, 'criou o que não devia');
  a := pg_temp.venda(ta, jsonb_build_object('bling_order_id', 9, 'order_id', o));
  perform pg_temp.espera((pg_temp.linha(a)).order_id is null, 'ligou a venda de outra loja');
  -- Pessoa e visitante de outra loja também não entram; pessoa juntada vira quem ficou.
  insert into public.journey_people (tenant_id) values (tb) returning id into q;
  insert into public.journey_visitors (tenant_id, visitor_key) values (tb, rpad('bbbbb', 26, '0')) returning id into g2;
  perform pg_temp.venda(ta, '{"bling_order_id": 9}', jsonb_build_object('person_id', q, 'visitor_id', g2, 'visitor_via', 'codigo'));
  perform pg_temp.espera(num_nonnulls((pg_temp.linha(a)).person_id, (pg_temp.linha(a)).visitor_id, (pg_temp.linha(a)).visitor_via) = 0, 'pessoa ou visitante de outra loja');
  insert into public.journey_people (tenant_id) values (ta) returning id into p;
  insert into public.journey_people (tenant_id, merged_into) values (ta, p) returning id into q;
  perform pg_temp.venda(ta, '{"bling_order_id": 9}', jsonb_build_object('person_id', q));
  perform pg_temp.espera((pg_temp.linha(a)).person_id = p, 'pessoa que já foi juntada');
  -- O código da vendedora não perde para o navegador do carrinho.
  insert into public.journey_visitors (tenant_id, visitor_key) values (ta, rpad('ccccc', 26, '0')) returning id into g;
  insert into public.journey_visitors (tenant_id, visitor_key) values (ta, rpad('ddddd', 26, '0')) returning id into g2;
  perform pg_temp.venda(ta, '{"bling_order_id": 9}', jsonb_build_object('visitor_id', g, 'visitor_via', 'codigo'));
  perform pg_temp.venda(ta, '{"yampi_order_id": "y9"}', jsonb_build_object('visitor_id', g2, 'visitor_via', 'yampi'));
  perform pg_temp.espera((pg_temp.linha(a)).yampi_order_id = 'y9' and (pg_temp.linha(a)).visitor_id = g, 'o carrinho tomou o lugar do código');
  -- A venda que troca de pessoa põe as outras da pessoa antiga na fila do crédito.
  b := pg_temp.venda(ta, '{"bling_order_id": 10}', jsonb_build_object('person_id', p, 'sold_at', '2026-12-20T15:00:00Z', 'value', 7));
  update public.journey_sales set credited_at = now() where tenant_id = ta;
  insert into public.journey_people (tenant_id) values (ta) returning id into q;
  perform pg_temp.venda(ta, '{"bling_order_id": 9}', jsonb_build_object('person_id', q));
  perform pg_temp.espera((pg_temp.linha(b)).credited_at is null and (pg_temp.linha(a)).credited_at is null, 'as outras vendas da pessoa antiga');
  perform pg_temp.zera(ta); perform pg_temp.zera(tb);
end $$;

-- 2b) Casos que a revisão do PR achou: cada um já falhou.
do $$
declare
  ta constant uuid := '20a70000-0000-4000-8000-00000000000a';
  a uuid; b uuid; c uuid; o uuid; p uuid; q uuid; g uuid;
  v_foto text;
  s public.journey_sales;
begin
  insert into public.journey_visitors (tenant_id, visitor_key) values (ta, rpad('aaaaa', 26, '0')) returning id into g;
  insert into public.journey_people (tenant_id) values (ta) returning id into p;
  insert into public.journey_people (tenant_id) values (ta) returning id into q;

  -- O número tira a Yampi de um pedido do Bling e dá a outro: itens e visitante vão junto, nos dois sentidos.
  for v_sentido in 1..2 loop
    delete from public.journey_sales where tenant_id = ta;
    b := pg_temp.venda(ta, '{"bling_order_id": 1}', '{"sold_at": "2026-12-09T15:00:00Z"}');
    a := pg_temp.venda(ta, '{"bling_order_id": 2}');
    if v_sentido = 2 then update public.journey_sales set store_number = '501' where id = b; end if;
    perform pg_temp.venda(ta, case v_sentido when 1 then '{"yampi_order_id": "y1", "yampi_number": "501"}'::jsonb else '{"yampi_order_id": "y1"}' end,
      jsonb_build_object('visitor_id', g, 'visitor_via', 'yampi', 'items', '[{"nome": "Um"}]'::jsonb));
    perform pg_temp.espera((pg_temp.linha(a)).yampi_order_id = 'y1', 'o par errado de partida');
    if v_sentido = 1 then perform public.journey_sale_upsert(ta, '{"bling_order_id": 1, "store_number": "501"}');
    else perform pg_temp.venda(ta, '{"yampi_order_id": "y1", "yampi_number": "501"}', jsonb_build_object('visitor_id', g, 'visitor_via', 'yampi')); end if;
    s := pg_temp.linha(b);
    perform pg_temp.espera(s.yampi_order_id = 'y1' and s.visitor_id = g and s.items -> 0 ->> 'nome' = 'Um', 'o visitante não foi com a Yampi, sentido ' || v_sentido);
    s := pg_temp.linha(a);
    perform pg_temp.espera(num_nonnulls(s.yampi_order_id, s.yampi_status, s.visitor_id, s.visitor_via, s.items) = 0, 'sobrou visitante ou item no pedido errado, sentido ' || v_sentido);
  end loop;

  -- Cartão recusado e pedido refeito: casa o que valeu, em qualquer ordem de chegada.
  for v_caso in 1..4 loop
    delete from public.journey_sales where tenant_id = ta;
    if v_caso <= 2 then
      perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"status": "cancelada"}');
      perform pg_temp.venda(ta, '{"yampi_order_id": "y2"}', '{"sold_at": "2026-12-10T15:05:00Z"}');
    end if;
    a := pg_temp.venda(ta, '{"bling_order_id": 1}');
    if v_caso > 2 then
      perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"status": "aberta"}');
      if v_caso = 4 then perform pg_temp.venda(ta, '{"yampi_order_id": "y2"}', '{"status": "aberta"}'); end if;
      perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"status": "cancelada", "yampi_at": "2026-12-10T15:01:00Z"}');
      perform pg_temp.venda(ta, '{"yampi_order_id": "y2"}', '{"yampi_at": "2026-12-10T15:06:00Z"}');
    end if;
    perform pg_temp.espera((pg_temp.linha(a)).yampi_order_id = 'y2' and pg_temp.conta(ta) = 2
      and (select status = 'cancelada' and bling_order_id is null from public.journey_sales where tenant_id = ta and yampi_order_id = 'y1'), 'casou com o recusado, caso ' || v_caso);
    for v_volta in 1..2 loop
      v_foto := pg_temp.foto(ta);
      perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"status": "cancelada", "yampi_at": "2026-12-10T15:01:00Z"}');
      perform pg_temp.venda(ta, '{"yampi_order_id": "y2"}', '{"sold_at": "2026-12-10T15:05:00Z", "yampi_at": "2026-12-10T15:06:00Z"}');
      perform pg_temp.venda(ta, '{"bling_order_id": 1}');
    end loop;
    perform pg_temp.espera((pg_temp.linha(a)).yampi_order_id = 'y2' and pg_temp.foto(ta) = v_foto, 'repetir desfez o par, caso ' || v_caso);
  end loop;

  -- Pedido excluído e reimportado no Bling com o mesmo número: a Yampi fica com o que vale, e repetir não a move.
  delete from public.journey_sales where tenant_id = ta;
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1", "yampi_number": "501"}');
  a := pg_temp.venda(ta, '{"bling_order_id": 1, "store_number": "501"}');
  b := pg_temp.venda(ta, '{"bling_order_id": 2, "store_number": "501"}');
  perform pg_temp.espera((pg_temp.linha(a)).yampi_order_id = 'y1' and (pg_temp.linha(b)).yampi_order_id is null, 'o segundo com o mesmo número roubou a Yampi');
  perform pg_temp.venda(ta, '{"bling_order_id": 1}', '{"status": "cancelada"}');
  for v_volta in 1..2 loop
    perform pg_temp.venda(ta, '{"bling_order_id": 2, "store_number": "501"}');
    perform pg_temp.venda(ta, '{"bling_order_id": 1, "store_number": "501"}', '{"status": "cancelada"}');
    perform pg_temp.venda(ta, '{"yampi_order_id": "y1", "yampi_number": "501"}');
    perform pg_temp.espera((pg_temp.linha(b)).yampi_order_id = 'y1' and (pg_temp.linha(a)).yampi_order_id is null, 'a Yampi ficou no pedido cancelado, volta ' || v_volta);
  end loop;

  -- O id do Bling chega depois, com a Yampi solta: casa já na primeira chamada.
  delete from public.journey_sales where tenant_id = ta;
  o := pg_temp.pedido(ta);
  perform pg_temp.venda(ta, jsonb_build_object('order_id', o));
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}');
  perform pg_temp.venda(ta, jsonb_build_object('bling_order_id', 1, 'order_id', o));
  perform pg_temp.espera(pg_temp.conta(ta) = 1, 'o id do Bling que chegou depois não casou');

  -- A Yampi que sobra da troca leva os dados do pedido dela, e ainda casa com o Bling certo.
  delete from public.journey_sales where tenant_id = ta;
  a := pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', p));
  perform pg_temp.venda(ta, '{"yampi_order_id": "y2", "yampi_number": "502"}');
  c := pg_temp.venda(ta, '{"yampi_order_id": "y1", "yampi_number": "501"}', jsonb_build_object('value', 90, 'phone_key', '1100000002', 'person_id', q, 'sold_at', '2026-12-08T15:00:00Z'));
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 1, "store_number": "501"}');
  s := pg_temp.linha(c);
  perform pg_temp.espera((s.yampi_order_id, s.value, s.phone_key, s.person_id, s.sold_at) = ('y2', 100, '1100000001', p, timestamptz '2026-12-10T15:00:00Z'), 'a que sobrou ficou com os dados da outra: ' || to_jsonb(s)::text);
  b := pg_temp.venda(ta, '{"bling_order_id": 2}');
  perform pg_temp.espera(pg_temp.conta(ta) = 2 and (pg_temp.linha(b)).yampi_order_id = 'y2', 'a que sobrou não casou');

  -- Os itens do Bling não são trocados pelos da Yampi.
  delete from public.journey_sales where tenant_id = ta;
  a := pg_temp.venda(ta, '{"bling_order_id": 1}', '{"items": [{"nome": "Bling"}]}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}', '{"items": [{"nome": "Yampi"}]}');
  perform pg_temp.espera((pg_temp.linha(a)).items -> 0 ->> 'nome' = 'Bling', 'os itens são de quem falou por último');

  -- A venda que troca de pessoa não leva a origem da outra.
  delete from public.journey_sales where tenant_id = ta;
  a := pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', p));
  insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty, kind) values (ta, a, 'ultimo', 'visita', 'telefone', 'pago');
  perform pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', p, 'status', 'aberta'));
  perform pg_temp.espera((select count(*) from public.journey_sale_credits where sale_id = a) = 1, 'apagou o crédito sem trocar de pessoa');
  perform pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', q));
  perform pg_temp.espera((select count(*) from public.journey_sale_credits where sale_id = a) = 0, 'a origem da pessoa antiga ficou');
  perform pg_temp.zera(ta);
end $$;

-- 3) Corpo torto sai com a mesma mensagem, sem o conteúdo.
do $$
declare
  ta constant uuid := '20a70000-0000-4000-8000-00000000000a';
  v_c text;
  v_msg text;
begin
  foreach v_c in array array['{}', '[]', '"segredo"', '{"bling_order_id": 1, "yampi_order_id": "y1"}', '{"bling_order_id": "segredo"}',
      '{"yampi_order_id": "y1", "status": "paga", "sold_at": "2026-12-10", "value": 1}',
      '{"bling_order_id": 1, "status": "segredo", "sold_at": "2026-12-10", "value": 1}',
      '{"bling_order_id": 1, "status": "paga", "sold_at": "infinity", "value": 1}',
      '{"bling_order_id": 1, "status": "paga", "sold_at": "2026-12-10", "value": -1}',
      '{"bling_order_id": 1, "status": "paga", "sold_at": "2026-12-10", "value": "NaN"}',
      '{"bling_order_id": 1, "status": "paga", "sold_at": "2026-12-10", "value": 1e30}',
      '{"bling_order_id": 1, "status": "paga", "sold_at": "2026-12-10", "value": 1, "phone_key": "11900000001"}',
      '{"bling_order_id": 1, "status": "paga", "sold_at": "2026-12-10", "value": 1, "items": {"nome": "segredo"}}',
      '{"bling_order_id": 1, "status": "paga", "sold_at": "2026-12-10", "value": 1, "items": [{"preco": "segredo"}]}'] loop
    begin
      perform public.journey_sale_upsert(ta, v_c::jsonb);
      v_msg := 'aceito';
    exception when others then
      v_msg := sqlerrm;
    end;
    perform pg_temp.espera(v_msg = 'venda_invalida', 'corpo torto ' || v_c || ' → ' || v_msg);
  end loop;
end $$;

-- 4) journey_orders_missing e journey_credit_save.
do $$
declare
  ta constant uuid := '20a70000-0000-4000-8000-00000000000a';
  tb constant uuid := '20a70000-0000-4000-8000-00000000000b';
  a uuid; b uuid; o uuid; o2 uuid; p uuid; g uuid; v uuid;
  v_ts timestamptz;
  v_c jsonb;
begin
  o := pg_temp.pedido(ta); o2 := pg_temp.pedido(ta, 'manual'); perform pg_temp.pedido(tb);
  insert into public.bling_orders (tenant_id, bling_order_id, order_id) values (ta, 77, o);
  perform pg_temp.espera((select count(*) from public.journey_orders_missing(ta, '2026-12-01', 10)) = 2
    and (select m.bling_order_id from public.journey_orders_missing(ta, '2026-12-01', 10) m where m.order_id = o) = 77
    and (select m.source from public.journey_orders_missing(ta, '2026-12-01', 10) m where m.order_id = o2) = 'manual', 'missing: as duas da loja');
  perform pg_temp.espera((select count(*) from public.journey_orders_missing(ta, '2026-12-11', 10)) = 0
    and (select count(*) from public.journey_orders_missing(ta, '2026-12-01', 1)) = 1
    and (select count(*) from public.journey_orders_missing(ta, '2026-12-01', null)) = 0, 'missing: data ou limite');
  a := pg_temp.venda(ta, jsonb_build_object('order_id', o, 'bling_order_id', 77));
  perform pg_temp.espera((select array_agg(m.order_id) from public.journey_orders_missing(ta, '2026-12-01', 10) m) = array[o2], 'missing: a que já tem linha');

  insert into public.journey_visitors (tenant_id, visitor_key) values (ta, rpad('eeeee', 26, '0')) returning id into g;
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, surface, origin) values (ta, g, rpad('v1', 26, '0'), 'site', 'etiqueta') returning id into v;
  select updated_at into v_ts from public.journey_sales where id = a;
  v_c := jsonb_build_array(jsonb_build_object('sale_id', a, 'updated_at', v_ts, 'first_purchase', true, 'credits', jsonb_build_array(
    jsonb_build_object('model', 'ultimo', 'via', 'visita', 'certainty', 'telefone', 'visit_id', v, 'kind', 'pago', 'channel', 'Instagram'),
    jsonb_build_object('model', 'primeiro', 'via', 'nenhuma', 'certainty', 'nenhuma'))));
  perform pg_temp.espera(public.journey_credit_save(tb, v_c) = 0 and public.journey_credit_save(ta, v_c) = 1
    and public.journey_credit_save(ta, v_c) = 1, 'crédito: loja errada, certa, repetido');
  perform pg_temp.espera((select first_purchase and credited_at is not null and updated_at = v_ts from public.journey_sales where id = a)
    and (select count(*) from public.journey_sale_credits where sale_id = a and tenant_id = ta) = 2
    and (select visit_id from public.journey_sale_credits where sale_id = a and model = 'ultimo') = v, 'crédito: não gravou');
  perform pg_temp.venda(ta, '{"bling_order_id": 77}', '{"status": "cancelada"}');
  perform pg_temp.espera(public.journey_credit_save(ta, v_c) = 0 and (select credited_at is null from public.journey_sales where id = a), 'crédito: gravou por cima da venda que mudou');
  -- A visita vence: a venda e a origem ficam.
  delete from public.journey_visits where id = v;
  perform pg_temp.espera((select visit_id is null and channel = 'Instagram' and via = 'visita' and tenant_id = ta
                            from public.journey_sale_credits where sale_id = a and model = 'ultimo'), 'crédito: a visita venceu');
  delete from public.bling_orders where tenant_id = ta;
  perform pg_temp.zera(ta); perform pg_temp.zera(tb);
end $$;

-- 5) journey_merge, journey_forget e journey_clean com venda.
do $$
declare
  ta constant uuid := '20a70000-0000-4000-8000-00000000000a';
  tb constant uuid := '20a70000-0000-4000-8000-00000000000b';
  velho constant timestamptz := now() - interval '401 days';
  a uuid; b uuid; c uuid; d uuid; e uuid; o uuid; p uuid; q uuid; r uuid; g uuid; v uuid;
  s public.journey_sales;
  v_foto text;
  v_r jsonb;
begin
  insert into public.journey_people (tenant_id) values (ta) returning id into p;
  insert into public.journey_people (tenant_id) values (ta) returning id into q;
  insert into public.journey_people (tenant_id) values (ta) returning id into r;
  a := pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', p));
  b := pg_temp.venda(ta, '{"bling_order_id": 2}', jsonb_build_object('person_id', q));
  c := pg_temp.venda(ta, '{"bling_order_id": 3}', jsonb_build_object('person_id', r, 'phone_key', '1100000003'));
  update public.journey_sales set credited_at = now() where tenant_id = ta;
  perform public.journey_merge(ta, p, q);
  perform pg_temp.espera((pg_temp.linha(b)).person_id = p and (pg_temp.linha(a)).credited_at is null and (pg_temp.linha(b)).credited_at is null
    and (pg_temp.linha(c)).credited_at is not null, 'merge: a venda muda de dono e as duas voltam para a fila');

  -- Esquecer: sem dono, com o valor e a origem. Pega também a venda sem pessoa que só o telefone ou o navegador explica.
  insert into public.journey_keys (tenant_id, kind, value, person_id, source) values (ta, 'telefone', '1100000001', p, 'bling');
  insert into public.journey_visitors (tenant_id, visitor_key, person_id) values (ta, rpad('fffff', 26, '0'), p) returning id into g;
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, person_id, surface, origin) values (ta, g, rpad('v2', 26, '0'), p, 'site', 'etiqueta') returning id into v;
  d := pg_temp.venda(ta, '{"bling_order_id": 4}');
  e := pg_temp.venda(ta, '{"bling_order_id": 5}', jsonb_build_object('phone_key', null, 'visitor_id', g, 'visitor_via', 'codigo'));
  insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty, visit_id, kind, channel)
  values (ta, a, 'ultimo', 'visita', 'telefone', v, 'pago', 'Instagram');
  v_foto := pg_temp.foto(ta);
  perform pg_temp.espera(not public.journey_forget(tb, p) and pg_temp.foto(ta) = v_foto, 'forget: a loja B mexeu nas vendas da A');
  perform pg_temp.espera(public.journey_forget(ta, p), 'forget');
  perform pg_temp.espera((select count(*) from public.journey_sales where id in (a, b, d, e) and forgotten_at is not null and value = 100
      and num_nonnulls(person_id, phone_key, visitor_id, visitor_via) = 0) = 4, 'forget: sobrou ligação na venda');
  perform pg_temp.espera((select visit_id is null and channel = 'Instagram' from public.journey_sale_credits where sale_id = a), 'forget: o crédito');
  perform pg_temp.espera((pg_temp.linha(c)).person_id = r and (pg_temp.linha(c)).forgotten_at is null, 'forget: levou a venda de outra pessoa');
  perform pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', r, 'status', 'cancelada'));
  s := pg_temp.linha(a);
  perform pg_temp.espera(s.status = 'cancelada' and num_nonnulls(s.person_id, s.phone_key) = 0, 'forget: a fonte devolveu a pessoa');
  perform pg_temp.zera(ta);

  -- Faxina das vendas: só a que perdeu os três ids, e depois que o crédito das outras foi refeito.
  o := pg_temp.pedido(ta, 'manual');
  insert into public.journey_people (tenant_id) values (ta) returning id into p;
  a := pg_temp.venda(ta, jsonb_build_object('order_id', o), jsonb_build_object('person_id', p));
  b := pg_temp.venda(ta, '{"bling_order_id": 2}');
  delete from public.orders where id = o;
  perform public.journey_clean(90, 400, 100000);
  perform pg_temp.espera((pg_temp.linha(a)).id is not null, 'clean: apagou antes de refazer o crédito');
  update public.journey_sales set credited_at = now() where id = a;
  v_r := public.journey_clean(90, 400, 100000);
  perform pg_temp.espera((v_r ->> 'vendas')::int >= 1 and (pg_temp.linha(a)).id is null and (pg_temp.linha(b)).id is not null, 'clean: vendas: ' || v_r::text);

  -- Faxina das páginas: só a que a etiqueta achou e ninguém visita.
  delete from public.journey_pages where tenant_id = ta;
  insert into public.journey_pages (tenant_id, host, path, source, ignored, form, last_seen_at) values
    (ta, 'loja-exemplo.com.br', '/some-1', 'auto', false, 'nenhum', velho), (ta, 'loja-exemplo.com.br', '/some-2', 'auto', false, 'achado', velho),
    (ta, 'loja-exemplo.com.br', '/fica-1', 'auto', false, 'nenhum', now() - interval '100 days'), (ta, 'loja-exemplo.com.br', '/fica-2', 'manual', false, 'nenhum', velho),
    (ta, 'loja-exemplo.com.br', '/fica-3', 'modelo', false, 'nenhum', velho), (ta, 'loja-exemplo.com.br', '/fica-4', 'auto', true, 'nenhum', velho),
    (ta, 'loja-exemplo.com.br', '/fica-5', 'auto', false, 'ligado', velho), (ta, 'loja-exemplo.com.br', '/fica-6', 'auto', false, 'desligado', velho);
  v_r := public.journey_clean(90, 400, 1);
  perform pg_temp.espera((v_r ->> 'paginas')::int = 1, 'clean: limite das páginas');
  perform public.journey_clean(90, 400, 100000);
  perform pg_temp.espera((select array_agg(path order by path) from public.journey_pages where tenant_id = ta)
    = array['/fica-1', '/fica-2', '/fica-3', '/fica-4', '/fica-5', '/fica-6'], 'clean: páginas');
  -- Loja perto do teto de 500: a parada há mais de 90 dias já sai. Com 400 páginas ainda não.
  insert into public.journey_pages (tenant_id, host, path, last_seen_at)
  select ta, 'loja-exemplo.com.br', '/ontem-' || n, now() - interval '1 day' from generate_series(1, 394) n;
  perform public.journey_clean(90, 400, 100000);
  perform pg_temp.espera((select count(*) from public.journey_pages where tenant_id = ta) = 400, 'clean: 400 páginas ainda não é aperto');
  insert into public.journey_pages (tenant_id, host, path, last_seen_at) values (ta, 'loja-exemplo.com.br', '/401', velho + interval '301 days');
  perform public.journey_clean(90, 400, 100000);
  perform pg_temp.espera((select count(*) filter (where path like '/ontem-%') = 394 and count(*) filter (where path in ('/401', '/fica-1')) = 0
    and count(*) filter (where path like '/fica-%') = 5 from public.journey_pages where tenant_id = ta), 'clean: loja com mais de 400 páginas');
  perform pg_temp.espera(public.journey_clean(90, 400, 100000) = '{"eventos": 0, "visitas": 0, "visitantes": 0, "vendas": 0, "paginas": 0, "termos": 0, "cliques": 0, "conversoes": 0, "buscas": 0, "conversas": 0}', 'clean: a segunda vez devolve zero');
  perform pg_temp.zera(ta);
end $$;

-- 5b) O que a revisão de segurança achou no esquecer e nos tetos.
do $$
declare
  ta constant uuid := '20a70000-0000-4000-8000-00000000000a';
  a uuid; b uuid; c uuid; p uuid; q uuid; g uuid; v uuid;
  s public.journey_sales;
  v_msg text;
  v_x text;
begin
  -- A venda é da Bia, mas guardava o navegador, a visita e o telefone da Ana. Esquecer a Ana solta os três.
  insert into public.journey_people (tenant_id) values (ta) returning id into p;
  insert into public.journey_people (tenant_id) values (ta) returning id into q;
  insert into public.journey_keys (tenant_id, kind, value, person_id, source) values (ta, 'telefone', '1100000001', p, 'bling');
  insert into public.journey_visitors (tenant_id, visitor_key, person_id) values (ta, rpad('aaaaa', 26, '0'), p) returning id into g;
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, person_id, surface, origin) values (ta, g, rpad('v3', 26, '0'), p, 'site', 'etiqueta') returning id into v;
  a := pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', q, 'visitor_id', g, 'visitor_via', 'codigo'));
  b := pg_temp.venda(ta, '{"bling_order_id": 2}', jsonb_build_object('person_id', q, 'phone_key', '1100000002', 'value', 7));
  insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty, visit_id, kind)
  values (ta, a, 'ultimo', 'visita', 'confirmada', v, 'pago'), (ta, b, 'ultimo', 'declarada', 'declarada', null, 'indefinido');
  update public.journey_sales set credited_at = now() where tenant_id = ta;
  perform public.journey_forget(ta, p);
  s := pg_temp.linha(a);
  perform pg_temp.espera(s.person_id = q and s.forgotten_at is null and num_nonnulls(s.visitor_id, s.visitor_via, s.phone_key, s.credited_at) = 0
    and not exists (select 1 from public.journey_sale_credits where sale_id = a), 'forget: a venda da outra pessoa ainda leva à esquecida');
  s := pg_temp.linha(b);
  perform pg_temp.espera(s.phone_key = '1100000002' and s.credited_at is not null
    and exists (select 1 from public.journey_sale_credits where sale_id = b), 'forget: mexeu numa venda que não tinha nada dela');
  -- Quem gravava com a pessoa lida antes de ela ser esquecida não leva o telefone nem o navegador dela.
  c := pg_temp.venda(ta, '{"bling_order_id": 3}', jsonb_build_object('person_id', p, 'visitor_id', g, 'visitor_via', 'codigo'));
  s := pg_temp.linha(c);
  perform pg_temp.espera(num_nonnulls(s.person_id, s.phone_key, s.visitor_id, s.visitor_via) = 0, 'gravação atrasada religou a pessoa esquecida');

  -- Par esquecido, e o número diz que a Yampi é de outro pedido do Bling: o esquecimento vai com ela.
  delete from public.journey_sales where tenant_id = ta;
  a := pg_temp.venda(ta, '{"bling_order_id": 30}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y3", "yampi_number": "503"}');
  update public.journey_sales set forgotten_at = now(), phone_key = null where id = a;
  b := pg_temp.venda(ta, '{"bling_order_id": 31, "store_number": "503"}', jsonb_build_object('person_id', q));
  perform pg_temp.venda(ta, '{"yampi_order_id": "y3", "yampi_number": "503"}', jsonb_build_object('person_id', q, 'yampi_at', '2026-12-11T15:00:00Z'));
  s := pg_temp.linha(b);
  perform pg_temp.espera(s.yampi_order_id = 'y3' and s.forgotten_at is not null and num_nonnulls(s.person_id, s.phone_key) = 0, 'a Yampi esquecida voltou a ter telefone');
  perform pg_temp.zera(ta);

  -- Tetos: número sem fim no item, corpo gigante, cursor e estado gigantes.
  foreach v_x in array array[jsonb_build_object('items', jsonb_build_array(jsonb_build_object('preco', repeat('9', 1000))))::text,
                             jsonb_build_object('items', (select jsonb_agg(md5(n::text)) from generate_series(1, 20000) n))::text] loop
    begin
      perform pg_temp.venda(ta, '{"bling_order_id": 1}', v_x::jsonb);
      v_msg := 'aceito';
    exception when others then v_msg := sqlerrm;
    end;
    perform pg_temp.espera(v_msg = 'venda_invalida', 'corpo grande demais → ' || left(v_msg, 80));
  end loop;
  foreach v_x in array array['cursor', 'state'] loop
    begin
      insert into public.journey_sources (tenant_id, source, cursor, state)
      values (ta, 'teste', case when v_x = 'cursor' then repeat('x', 501) end, case when v_x = 'state' then jsonb_build_object('x', repeat('x', 20001)) else '{}' end);
      v_msg := 'aceito';
    exception when check_violation then v_msg := 'recusado';
    end;
    perform pg_temp.espera(v_msg = 'recusado', 'journey_sources sem teto em ' || v_x);
  end loop;
end $$;

-- 5c) A segunda leitura: crédito e esquecimento, e a venda de orders que já tinha linha.
do $$
declare
  ta constant uuid := '20a70000-0000-4000-8000-00000000000a';
  a uuid; b uuid; c uuid; o uuid; p uuid; q uuid; g uuid; g2 uuid; v uuid;
  v_ts timestamptz;
  s public.journey_sales;
begin
  insert into public.journey_people (tenant_id) values (ta) returning id into p;
  insert into public.journey_people (tenant_id) values (ta) returning id into q;
  -- A Yampi da Ana, esquecida, vai para o Bling 1; a da Bia sai dele. A origem de uma não fica na linha da outra.
  c := pg_temp.venda(ta, '{"yampi_order_id": "ya", "yampi_number": "501"}', '{"phone_key": null}');
  update public.journey_sales set forgotten_at = now() where id = c;
  a := pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', q));
  perform pg_temp.venda(ta, '{"yampi_order_id": "yb", "yampi_number": "502"}', jsonb_build_object('person_id', q));
  insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty, kind, campaign)
  values (ta, c, 'primeiro', 'visita', 'telefone', 'pago', 'da Ana'), (ta, a, 'primeiro', 'visita', 'telefone', 'pago', 'da Bia');
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 1, "store_number": "501"}');
  s := pg_temp.linha(c);
  perform pg_temp.espera(s.yampi_order_id = 'yb' and s.forgotten_at is null and s.person_id = q and (pg_temp.linha(a)).forgotten_at is not null
    and not exists (select 1 from public.journey_sale_credits where sale_id in (a, c)), 'troca: a origem de uma ficou na linha da outra');

  -- Esquecer a Ana: a venda da Bia que só tinha o telefone dela perde o telefone, e mais nada.
  delete from public.journey_sales where tenant_id = ta;
  insert into public.journey_keys (tenant_id, kind, value, person_id, source) values (ta, 'telefone', '1100000001', p, 'bling');
  insert into public.journey_visitors (tenant_id, visitor_key, person_id) values (ta, rpad('aaaaa', 26, '0'), p) returning id into g;
  insert into public.journey_visitors (tenant_id, visitor_key, person_id) values (ta, rpad('bbbbb', 26, '0'), q) returning id into g2;
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, person_id, surface, origin) values (ta, g2, rpad('v4', 26, '0'), p, 'site', 'etiqueta') returning id into v;
  a := pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', q));
  insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty, kind) values (ta, a, 'primeiro', 'visita', 'telefone', 'pago');
  -- E a venda sem pessoa, no navegador da Bia, onde a Ana também entrou: quem leu antes não grava a visita da Ana.
  b := pg_temp.venda(ta, '{"bling_order_id": 2}', jsonb_build_object('phone_key', null, 'visitor_id', g2, 'visitor_via', 'codigo'));
  update public.journey_sales set credited_at = now() where tenant_id = ta;
  select updated_at into v_ts from public.journey_sales where id = b;
  perform public.journey_forget(ta, p);
  s := pg_temp.linha(a);
  perform pg_temp.espera(s.person_id = q and s.phone_key is null and s.credited_at is not null
    and (select count(*) from public.journey_sale_credits where sale_id = a) = 1, 'forget: o telefone levou o crédito junto');
  perform pg_temp.espera(public.journey_credit_save(ta, jsonb_build_array(jsonb_build_object('sale_id', b, 'updated_at', v_ts, 'first_purchase', null, 'credits',
    jsonb_build_array(jsonb_build_object('model', 'ultimo', 'via', 'visita', 'certainty', 'confirmada', 'visit_id', v))))) = 0
    and (pg_temp.linha(b)).visitor_id = g2 and (pg_temp.linha(b)).credited_at is null, 'forget: o crédito lido antes gravou a visita dela');

  -- A venda de orders já tinha linha própria, e o pedido do Bling já tinha a Yampi: viram uma, com a Yampi no lugar.
  delete from public.journey_sales where tenant_id = ta;
  a := pg_temp.venda(ta, '{"bling_order_id": 1}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}', jsonb_build_object('visitor_id', g2, 'visitor_via', 'yampi', 'items', '[{"nome": "Um"}]'::jsonb));
  perform pg_temp.bling_ligado(ta, true);
  o := pg_temp.pedido(ta);
  b := pg_temp.venda(ta, jsonb_build_object('order_id', o));
  perform pg_temp.espera(b <> a and pg_temp.venda(ta, jsonb_build_object('bling_order_id', 1, 'order_id', o)) = a, 'as duas linhas do pedido casado');
  s := pg_temp.linha(a);
  perform pg_temp.espera(pg_temp.conta(ta) = 1 and s.order_id = o and s.yampi_order_id = 'y1' and s.visitor_id = g2 and s.items -> 0 ->> 'nome' = 'Um', 'a linha que ficou perdeu o lado da Yampi');
  perform pg_temp.zera(ta);
end $$;

-- 5d) sem_pessoa: o pedido do Bling que trocou de cliente para "Consumidor final" sai da pessoa antiga.
do $$
declare
  ta constant uuid := '20a70000-0000-4000-8000-00000000000a';
  sem constant jsonb := '{"sem_pessoa": true, "phone_key": null}';
  a uuid; b uuid; c uuid; o uuid; p uuid; q uuid; g uuid;
  s public.journey_sales;
  v_foto text;
begin
  perform pg_temp.bling_ligado(ta, true);
  insert into public.journey_people (tenant_id) values (ta) returning id into p;
  insert into public.journey_people (tenant_id) values (ta) returning id into q;
  insert into public.journey_visitors (tenant_id, visitor_key) values (ta, rpad('aaaaa', 26, '0')) returning id into g;
  a := pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', p, 'visitor_id', g, 'visitor_via', 'codigo'));
  b := pg_temp.venda(ta, '{"bling_order_id": 2}', jsonb_build_object('person_id', p, 'value', 7));
  -- Solta e com o telefone antigo: não pode casar com quem deixou de ser a cliente.
  c := pg_temp.venda(ta, '{"yampi_order_id": "y1"}', jsonb_build_object('value', 50));
  insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty) values (ta, a, 'ultimo', 'recompra', 'telefone');
  update public.journey_sales set credited_at = now() where tenant_id = ta;
  perform pg_temp.venda(ta, '{"bling_order_id": 1}', sem || '{"value": 50}');
  s := pg_temp.linha(a);
  perform pg_temp.espera(num_nonnulls(s.person_id, s.phone_key, s.credited_at, s.yampi_order_id) = 0 and s.visitor_id = g and s.visitor_via = 'codigo'
    and s.forgotten_at is null and not exists (select 1 from public.journey_sale_credits where sale_id = a), 'sem_pessoa: ficou com a pessoa antiga');
  perform pg_temp.espera((pg_temp.linha(b)).credited_at is null and (pg_temp.linha(b)).person_id = p, 'sem_pessoa: as outras compras dela não voltaram para a fila');
  v_foto := pg_temp.foto(ta);
  perform pg_temp.venda(ta, '{"bling_order_id": 1}', sem || '{"value": 50}');
  perform pg_temp.espera(pg_temp.foto(ta) = v_foto, 'sem_pessoa: repetir mudou alguma coisa');
  -- Com person_id na chamada, ou vindo da Yampi, o sinal não vale.
  perform pg_temp.venda(ta, '{"bling_order_id": 1}', '{"sem_pessoa": true, "value": 50}'::jsonb || jsonb_build_object('person_id', q));
  perform pg_temp.venda(ta, '{"yampi_order_id": "y9"}', jsonb_build_object('person_id', q, 'value', 9));
  perform pg_temp.venda(ta, '{"yampi_order_id": "y9"}', sem || '{"value": 9}');
  perform pg_temp.espera((pg_temp.linha(a)).person_id = q and (select person_id from public.journey_sales where tenant_id = ta and yampi_order_id = 'y9') = q, 'sem_pessoa: valeu onde não devia');
  -- Com par na Yampi, a pessoa veio de outra prova: fica.
  delete from public.journey_sales where tenant_id = ta;
  a := pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', p));
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}');
  v_foto := pg_temp.foto(ta);
  perform pg_temp.venda(ta, '{"bling_order_id": 1}', sem);
  perform pg_temp.espera(pg_temp.foto(ta) = v_foto, 'sem_pessoa: o par com a Yampi perdeu a pessoa');
  -- O par que nasce nesta mesma chamada, pelo número, traz a pessoa da Yampi, e não a antiga.
  delete from public.journey_sales where tenant_id = ta;
  a := pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', p));
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1", "yampi_number": "501"}', jsonb_build_object('person_id', q, 'phone_key', '1100000002'));
  perform pg_temp.venda(ta, '{"bling_order_id": 1, "store_number": "501"}', sem);
  s := pg_temp.linha(a);
  perform pg_temp.espera((s.yampi_order_id, s.person_id, s.phone_key) = ('y1', q, '1100000002'), 'sem_pessoa: o par pelo número ficou com a pessoa antiga');
  -- A venda de orders estava em outra linha, também com a pessoa antiga (e com uma Yampi solta dela por perto).
  for v_n in 1..2 loop
    perform pg_temp.zera(ta);
    insert into public.journey_people (tenant_id) values (ta) returning id into p;
    o := pg_temp.pedido(ta);
    b := pg_temp.venda(ta, jsonb_build_object('order_id', o), jsonb_build_object('person_id', p));
    a := pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', p));
    perform pg_temp.espera(a <> b, 'sem_pessoa: as duas linhas de partida');
    if v_n = 2 then
      update public.journey_sales set phone_key = null where tenant_id = ta;
      perform pg_temp.venda(ta, '{"yampi_order_id": "y1"}', jsonb_build_object('person_id', p));
      update public.journey_sales set phone_key = '1100000001' where tenant_id = ta;
    end if;
    perform pg_temp.venda(ta, jsonb_build_object('bling_order_id', 1, 'order_id', o), sem);
    s := pg_temp.linha(a);
    perform pg_temp.espera(s.order_id = o and num_nonnulls(s.person_id, s.phone_key, s.yampi_order_id) = 0, 'sem_pessoa: a pessoa voltou pela outra linha, caso ' || v_n);
  end loop;
  -- Troca de par na mesma chamada: a pessoa é a da Yampi que chegou, e não a antiga.
  perform pg_temp.zera(ta);
  insert into public.journey_people (tenant_id) values (ta) returning id into p;
  insert into public.journey_people (tenant_id) values (ta) returning id into q;
  a := pg_temp.venda(ta, '{"bling_order_id": 1}', jsonb_build_object('person_id', p));
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1", "yampi_number": "501"}', jsonb_build_object('person_id', p));
  perform pg_temp.venda(ta, '{"yampi_order_id": "y2", "yampi_number": "502"}', jsonb_build_object('person_id', q, 'phone_key', '1100000002'));
  insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty) values (ta, a, 'ultimo', 'grupo', 'telefone');
  perform pg_temp.venda(ta, '{"bling_order_id": 1, "store_number": "502"}', sem);
  s := pg_temp.linha(a);
  perform pg_temp.espera((s.yampi_order_id, s.person_id, s.phone_key) = ('y2', q, '1100000002')
    and not exists (select 1 from public.journey_sale_credits where sale_id = a)
    and (select person_id from public.journey_sales where tenant_id = ta and yampi_order_id = 'y1') = p, 'sem_pessoa: a troca de par ficou com a pessoa antiga');
  -- Venda lançada à mão também.
  o := pg_temp.pedido(ta, 'manual');
  b := pg_temp.venda(ta, jsonb_build_object('order_id', o), jsonb_build_object('person_id', p));
  perform pg_temp.venda(ta, jsonb_build_object('order_id', o), sem);
  perform pg_temp.espera((pg_temp.linha(b)).person_id is null, 'sem_pessoa: venda lançada à mão');
  perform pg_temp.zera(ta);
end $$;

-- 6) As funções: assinatura, search_path vazio, EXECUTE só do service_role.
do $$
declare
  v_ruins text;
begin
  select string_agg(f.sig, ', ') into v_ruins
    from (values
      ('public.journey_sale_upsert(uuid,jsonb)', true, 'uuid'),
      ('public.journey_orders_missing(uuid,timestamp with time zone,integer)', true,
       'TABLE(order_id uuid, bling_order_id bigint, phone text, lead_id uuid, value numeric, created_at timestamp with time zone, source text)'),
      ('public.journey_credit_save(uuid,jsonb)', true, 'integer'),
      ('public.journey_merge(uuid,uuid,uuid)', true, 'uuid'),
      ('public.journey_forget(uuid,uuid)', true, 'boolean'),
      ('public.journey_clean(integer,integer,integer)', true, 'jsonb'),
      ('public.journey_sales_order_gone()', false, 'trigger')) as f(sig, definer, devolve)
    left join pg_proc p on p.oid = to_regprocedure(f.sig)
   where p.oid is null or p.prosecdef <> f.definer
      or not coalesce('search_path=""' = any (p.proconfig), false)
      or pg_get_function_result(p.oid) <> f.devolve
      or has_function_privilege('anon', p.oid, 'EXECUTE')
      or has_function_privilege('authenticated', p.oid, 'EXECUTE')
      or not has_function_privilege('service_role', p.oid, 'EXECUTE');
  if v_ruins is not null then
    raise exception 'FALHOU: funções fora do contrato: %', v_ruins;
  end if;
end $$;

-- 7) Membro da loja A lê a A e não vê a B; quem não é membro de nenhuma não lê nada.
insert into auth.users (id) values ('20a70000-0000-4000-8000-0000000000d1');
insert into public.memberships (tenant_id, user_id, accepted_at)
values ('20a70000-0000-4000-8000-00000000000a', '20a70000-0000-4000-8000-0000000000d1', now());
do $$
declare
  ta constant uuid := '20a70000-0000-4000-8000-00000000000a';
  tb constant uuid := '20a70000-0000-4000-8000-00000000000b';
  v_t text;
  v_loja uuid;
  v_id uuid;
  v_a bigint;
  v_b bigint;
  v_user text;
begin
  foreach v_loja in array array[ta, tb] loop
    v_id := pg_temp.venda(v_loja, '{"bling_order_id": 1}');
    insert into public.journey_sale_credits (tenant_id, sale_id, model, via, certainty) values (v_loja, v_id, 'ultimo', 'nenhuma', 'nenhuma');
    insert into public.journey_sources (tenant_id, source) values (v_loja, 'bling');
  end loop;
  foreach v_user in array array['20a70000-0000-4000-8000-0000000000d1', '20a70000-0000-4000-8000-0000000000d2'] loop
    perform set_config('request.jwt.claim.sub', v_user, true),
            set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    foreach v_t in array array['journey_sales', 'journey_sale_credits', 'journey_sources'] loop
      set local role authenticated;
      execute format('select count(*) filter (where tenant_id = $1), count(*) filter (where tenant_id <> $1) from public.%I', v_t)
        into v_a, v_b using ta;
      reset role;
      if (v_b <> 0 or (v_a > 0) <> (v_user like '%d1')) is not false then
        raise exception 'FALHOU: leitura de %: % linha(s) da loja A e % de outra', v_t, v_a, v_b;
      end if;
    end loop;
  end loop;
end $$;

-- Assinaturas para a baseline (dentro da transação, para aparecer também no dry-run).
select json_object_agg(kind || '|' || nome, sig order by kind || '|' || nome collate "C") as r
  from public.schema_signature()
 where nome like 'journey\_sale%' or nome like 'journey\_orders\_%' or nome like 'journey\_credit\_%'
    or nome like 'journey\_merge(%' or nome like 'journey\_forget(%' or nome like 'journey\_clean(%' or nome = 'journey_sources';
rollback;
