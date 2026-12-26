-- Conferência do C2a, do C2b e do C2c da Jornada (migrações 20261225080000, 20261225160000, 20261225180000 e 20261225230000), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-conversoes-check.sql
--
-- O drift não vê RLS, ACL, CHECK, índice nem corpo de função. Tudo o que escreve fica entre begin e rollback, em duas lojas
-- falsas (ids c2a00000-…). Cada bloco levanta 'FALHOU: …'. merge, forget e clean mudaram aqui: rodar também os checks de
-- rastro, vendas e acertos. Dado inventado: telefones 11 90000-00xx.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('c2a00000-0000-4000-8000-00000000000a', 'c2a00000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-conversoes-c2a-ta'),
  ('c2a00000-0000-4000-8000-00000000000b', 'c2a00000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-conversoes-c2a-tb');

create function pg_temp.espera(p boolean, p_msg text) returns void language plpgsql as $$
begin
  if p is not true then raise exception 'FALHOU: %', p_msg; end if;
end $$;
-- Uma pessoa com telefone 11 90000-00<n>, um navegador e uma visita.
create function pg_temp.pessoa(p_loja uuid, p_n text, p_muda jsonb default '{}') returns uuid language plpgsql as $$
declare v_p uuid; v_g uuid; v_em timestamptz := coalesce((p_muda ->> 'em')::timestamptz, now() - interval '1 hour');
begin
  insert into public.journey_people (tenant_id) values (p_loja) returning id into v_p;
  insert into public.journey_keys (tenant_id, kind, value, person_id, source) values (p_loja, 'telefone', '11000000' || p_n, v_p, 'cadastro');
  insert into public.journey_visitors (tenant_id, visitor_key, person_id, person_via) values (p_loja, rpad('g' || p_n, 26, '0'), v_p, 'cadastro') returning id into v_g;
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, person_id, person_via, person_at, started_at, last_at, surface, origin, cart_at, did)
  values (p_loja, v_g, rpad('v' || p_n, 26, '0'), v_p, 'cadastro', v_em, v_em, v_em, 'site', coalesce(p_muda ->> 'origin', 'etiqueta'),
          case when p_muda ? 'sacola' then v_em end, case when p_muda ? 'frete' then array['frete'] else '{}' end);
  return v_p;
end $$;
create function pg_temp.colher(p_loja uuid, p_sem_bling boolean default true, p_desde interval default '7 days') returns integer language sql as $$
  select count(*)::int from public.conversion_collect(p_loja, now() - p_desde, array['meta', 'google'], p_sem_bling, null, 200) $$;
create function pg_temp.fila(p_loja uuid) returns text language sql as $$
  select string_agg(concat_ws(':', o.platform, o.event_key, o.status, o.reason), ' ' order by o.platform, o.event_key)
    from public.conversion_outbox o where o.tenant_id = p_loja and o.event = 'venda' $$;
create function pg_temp.venda(p_loja uuid, p_ids jsonb, p_mais jsonb default '{}') returns uuid language sql as $$
  select public.journey_sale_upsert(p_loja, jsonb_build_object('status', 'paga', 'sold_at', now() - interval '2 hours', 'value', 100, 'phone_key', '1100000090')
    || case when p_ids ? 'yampi_order_id' then jsonb_build_object('yampi_at', now()) else '{}' end || p_ids || p_mais) $$;
-- Pega tudo e grava como enviado.
create function pg_temp.enviar(p_loja uuid) returns integer language plpgsql as $$
declare v_c uuid; v_j jsonb;
begin
  select (array_agg(c.claim))[1], jsonb_agg(jsonb_build_object('id', c.id, 'status', 'enviado', 'reason', c.reason, 'attempts', c.attempts, 'sent_at', now(),
           'value', case when c.reason = 'cancelada' then 0 end)) into v_c, v_j
    from public.conversion_claim(p_loja, array['meta', 'google'], 200, null) c;
  return public.conversion_save(p_loja, v_c, coalesce(v_j, '[]'));
end $$;

-- 1) Forma: nasce desligado, RLS sem policy, ninguém além do service_role, CHECKs, índices.
do $$
declare
  v_x text;
begin
  perform pg_temp.espera((select not a.attnotnull and not a.atthasdef from pg_attribute a
    where a.attrelid = 'public.journey_sites'::regclass and a.attname = 'conversions'), 'conversions tem de nascer nulo');
  perform pg_temp.espera((select c.relrowsecurity from pg_class c where c.oid = 'public.conversion_outbox'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'conversion_outbox'), 'RLS ligado e sem policy');
  foreach v_x in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
    perform pg_temp.espera(not has_table_privilege('anon', 'public.conversion_outbox', v_x)
      and not has_table_privilege('authenticated', 'public.conversion_outbox', v_x), 'fila: privilégio a mais: ' || v_x);
  end loop;
  foreach v_x in array array['public.conversion_enqueue(uuid,jsonb)', 'public.conversion_collect(uuid,timestamp with time zone,text[],boolean,uuid,integer)',
    'public.conversion_claim(uuid,text[],integer,uuid[])', 'public.conversion_save(uuid,uuid,jsonb)', 'public.conversion_mirror(uuid)', 'public.journey_merge(uuid,uuid,uuid)',
    'public.journey_forget(uuid,uuid)', 'public.journey_clean(integer,integer,integer)'] loop
    perform pg_temp.espera((select p.prosecdef and 'search_path=""' = any (p.proconfig) from pg_proc p where p.oid = to_regprocedure(v_x))
      and not has_function_privilege('anon', v_x, 'EXECUTE') and not has_function_privilege('authenticated', v_x, 'EXECUTE')
      and has_function_privilege('service_role', v_x, 'EXECUTE'), v_x || ': definer, search_path ou EXECUTE');
  end loop;
  foreach v_x in array array['conversion_outbox_chave_key', 'conversion_outbox_venda_key', 'conversion_outbox_vez_idx', 'conversion_outbox_conferir_idx',
    'conversion_outbox_person_idx', 'conversion_outbox_visit_idx', 'conversion_outbox_sale_idx', 'conversion_outbox_capture_idx', 'conversion_outbox_quando_idx'] loop
    perform pg_temp.espera(to_regclass('public.' || v_x) is not null, 'índice ' || v_x);
  end loop;
  -- Nenhuma coluna com cara de dado de pessoa.
  perform pg_temp.espera(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'conversion_outbox'
    and column_name ~ 'phone|mail|name|hash|fbc|fbp|clid|ip|agent'), 'coluna de dado pessoal na fila');
end $$;

-- 2) Contato bom: cada sinal conta, uma vez por pessoa e plataforma em 30 dias, e a outra loja não aparece.
do $$
declare
  ta constant uuid := 'c2a00000-0000-4000-8000-00000000000a';
  tb constant uuid := 'c2a00000-0000-4000-8000-00000000000b';
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid; p6 uuid; v_g uuid; v_c uuid; v_f uuid; v_n integer;
begin
  p1 := pg_temp.pessoa(ta, '01', '{"sacola": 1}');
  p2 := pg_temp.pessoa(ta, '02', '{"frete": 1}');
  p3 := pg_temp.pessoa(ta, '03');                        -- só visitou
  p4 := pg_temp.pessoa(ta, '04', jsonb_build_object('em', now() - interval '3 days'));  -- vai voltar noutro dia
  select g.id into v_g from public.journey_visitors g where g.person_id = p4;
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, person_id, person_via, person_at, started_at, last_at, surface, origin)
  values (ta, v_g, rpad('w04', 26, '0'), p4, 'cadastro', now() - interval '3 days', now() - interval '1 minute', now(), 'site', 'etiqueta');
  p5 := pg_temp.pessoa(ta, '05');                        -- terminou o quiz
  insert into public.site_captures (tenant_id, event_id, whatsapp, source, tags) values (ta, 'q5', '+5511900000005', 'pagina', array['Iniciante']);
  p6 := pg_temp.pessoa(ta, '06');                        -- cadastro comum numa página: não é contato bom
  insert into public.site_captures (tenant_id, event_id, whatsapp, source) values (ta, 'q6', '+5511900000006', 'pagina');
  perform pg_temp.pessoa(tb, '01', '{"sacola": 1}');
  perform pg_temp.colher(ta);
  perform pg_temp.espera((select array_agg(distinct o.person_id) from public.conversion_outbox o where o.tenant_id = ta)
    @> array[p1, p2, p4, p5] and not exists (select 1 from public.conversion_outbox o where o.tenant_id = ta and o.person_id in (p3, p6)), 'quem é contato bom');
  perform pg_temp.espera((select count(*) = 8 and count(distinct (person_id, platform)) = 8 from public.conversion_outbox where tenant_id = ta and event = 'contato_bom'), 'um por pessoa e plataforma');
  perform pg_temp.espera(not exists (select 1 from public.conversion_outbox where tenant_id = tb), 'a loja B apareceu na rodada da A');
  perform pg_temp.espera(pg_temp.colher(ta) = 0, 'a segunda rodada não acha nada novo');

  -- Terminou o chat: qualificada entra, desqualificada não.
  insert into public.chat_flows (tenant_id, name, public_id, draft) values (ta, 'Chat', 'gw_' || substr(md5('c2a'), 1, 16), '{}') returning id into v_f;
  perform pg_temp.pessoa(ta, '07'); perform pg_temp.pessoa(ta, '08');
  insert into public.site_captures (tenant_id, event_id, whatsapp, source) values (ta, 'h7', '+5511900000007', 'chat') returning id into v_c;
  insert into public.chat_sessions (tenant_id, flow_id, flow_version, status, capture_id) values (ta, v_f, 1, 'qualificado', v_c);
  insert into public.chat_sessions (tenant_id, flow_id, flow_version, status) values (ta, v_f, 1, 'desqualificado');
  v_n := pg_temp.colher(ta);
  perform pg_temp.espera(v_n = 2 and exists (select 1 from public.conversion_outbox o join public.journey_keys k on k.person_id = o.person_id
    where o.tenant_id = ta and k.value = '1100000007'), 'terminou o chat');

  -- Só a pessoa pedida, na chamada feita na hora.
  p1 := pg_temp.pessoa(ta, '09', '{"sacola": 1}'); perform pg_temp.pessoa(ta, '10', '{"sacola": 1}');
  select count(*) into v_n from public.conversion_collect(ta, now() - interval '7 days', array['meta'], true, p1, 50);
  perform pg_temp.espera(v_n = 1 and (select count(*) = 1 from public.conversion_outbox where person_id = p1), 'a pessoa pedida');

  -- Outro sinal dentro dos 30 dias não entra, nem direto; depois deles, entra.
  perform pg_temp.espera((select count(*) = 0 from public.conversion_enqueue(ta, jsonb_build_array(jsonb_build_object(
    'event', 'contato_bom', 'platform', 'meta', 'event_key', 'bom-outro', 'person_id', p1, 'occurred_at', now())))), '30 dias');
  update public.conversion_outbox set occurred_at = now() - interval '31 days' where person_id = p1;
  perform pg_temp.espera((select count(*) = 1 from public.conversion_enqueue(ta, jsonb_build_array(jsonb_build_object(
    'event', 'contato_bom', 'platform', 'meta', 'event_key', 'bom-outro', 'person_id', p1, 'occurred_at', now())))), 'depois dos 30 dias');
  -- O teto do dia: contato inventado em massa para aqui, e só o contato bom.
  insert into public.conversion_outbox (tenant_id, event, platform, event_key, occurred_at)
  select tb, 'contato_bom', 'meta', 'cheio-' || n, now() from generate_series(1, 500) n;
  select k.person_id into v_c from public.journey_keys k where k.tenant_id = tb and k.value = '1100000001';
  perform pg_temp.espera((select count(*) = 1 from public.conversion_enqueue(tb, jsonb_build_array(
    jsonb_build_object('event', 'contato_bom', 'platform', 'meta', 'event_key', 'bom-a', 'person_id', v_c, 'occurred_at', now()),
    jsonb_build_object('event', 'contato_bom', 'platform', 'google', 'event_key', 'bom-a', 'person_id', v_c, 'occurred_at', now())))), 'teto do dia');
  -- Id de outra loja vira nulo.
  perform public.conversion_enqueue(tb, jsonb_build_array(jsonb_build_object('event', 'contato', 'platform', 'meta', 'event_key', 'x', 'person_id', p1, 'occurred_at', now())));
  perform pg_temp.espera((select person_id is null from public.conversion_outbox where tenant_id = tb and event_key = 'x'), 'pessoa de outra loja');
end $$;

-- 3) A mesma venda por três caminhos sai uma vez só, com a chave da primeira.
do $$
declare
  ta constant uuid := 'c2a00000-0000-4000-8000-00000000000a';
  v_y uuid; v_b uuid;
begin
  delete from public.conversion_outbox where tenant_id = ta;
  v_y := pg_temp.venda(ta, '{"yampi_order_id": "y1", "yampi_number": "501"}');
  perform pg_temp.colher(ta);
  perform pg_temp.espera(pg_temp.fila(ta) = 'google:yampi-501:pendente meta:yampi-501:pendente', 'venda da Yampi: ' || coalesce(pg_temp.fila(ta), 'nada'));
  perform pg_temp.enviar(ta);
  -- O Bling chega com o mesmo pedido: a linha da Yampi é absorvida, e a conversão segue o pedido.
  v_b := pg_temp.venda(ta, '{"bling_order_id": 71}');
  perform pg_temp.espera(v_b <> v_y and not exists (select 1 from public.journey_sales where id = v_y), 'o par não absorveu a linha');
  perform pg_temp.colher(ta); perform pg_temp.colher(ta, false);
  perform pg_temp.espera(pg_temp.fila(ta) = 'google:yampi-501:enviado meta:yampi-501:enviado', 'saiu em dobro: ' || pg_temp.fila(ta));
  perform pg_temp.espera((select count(*) = 2 from public.conversion_outbox where sale_id = v_b), 'a conversão não seguiu a venda');
  -- E a Yampi avisa de novo.
  perform pg_temp.venda(ta, '{"yampi_order_id": "y1", "yampi_number": "501"}');
  perform pg_temp.colher(ta);
  perform pg_temp.espera((select count(*) = 2 from public.conversion_outbox where tenant_id = ta and event = 'venda'), 'a repetição entrou');

  -- Com Bling, a venda só da Yampi vai ao Google e não à Meta; aberta e cancelada não vão a lugar nenhum.
  perform pg_temp.venda(ta, '{"yampi_order_id": "y2", "yampi_number": "502"}', '{"value": 55}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y3", "yampi_number": "503"}', '{"value": 66, "status": "aberta"}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y4", "yampi_number": "504"}', '{"value": 77, "status": "cancelada"}');
  perform pg_temp.colher(ta, false);
  perform pg_temp.espera((select string_agg(platform || event_key, ' ') = 'googleyampi-502' from public.conversion_outbox
    where tenant_id = ta and event_key in ('yampi-502', 'yampi-503', 'yampi-504')), 'com Bling');
  -- As duas linhas entraram antes de casar: absorvida a da Yampi, a conversão dela que não saiu some, e a que saiu vai a zero.
  perform pg_temp.venda(ta, '{"yampi_order_id": "y6", "yampi_number": "506"}', '{"value": 61, "phone_key": "1100000091"}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "y7", "yampi_number": "507"}', '{"value": 62, "phone_key": "1100000092"}');
  perform pg_temp.venda(ta, '{"bling_order_id": 76}', '{"value": 63, "phone_key": "1100000093"}');
  perform pg_temp.venda(ta, '{"bling_order_id": 77}', '{"value": 64, "phone_key": "1100000094"}');
  perform pg_temp.colher(ta, false);
  update public.conversion_outbox set status = 'enviado', sent_at = now(), next_at = null where tenant_id = ta and event_key in ('yampi-507', 'bling-76', 'bling-77');
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 76, "store_number": "506"}'); perform public.journey_sale_upsert(ta, '{"bling_order_id": 77, "store_number": "507"}');
  perform pg_temp.colher(ta, false);
  perform pg_temp.espera((select string_agg(concat_ws(':', event_key, status, reason), ' ' order by event_key) = 'bling-76:enviado bling-77:enviado yampi-507:pendente:cancelada'
    from public.conversion_outbox where tenant_id = ta and platform = 'google' and event_key in ('yampi-506', 'yampi-507', 'bling-76', 'bling-77')), 'a conversão da linha absorvida: ' || pg_temp.fila(ta));
  -- A de antes de a loja ligar não entra.
  perform pg_temp.venda(ta, '{"bling_order_id": 72}', jsonb_build_object('value', 88, 'sold_at', now() - interval '3 days'));
  perform pg_temp.espera(pg_temp.colher(ta, false, '1 day') = 0 and pg_temp.colher(ta, false) = 1, 'o começo do envio');
end $$;

-- 4) Cancelada: depois do envio, o Google volta uma vez com a mesma chave; a Meta só anota. Voltou a valer, o valor volta.
do $$
declare
  ta constant uuid := 'c2a00000-0000-4000-8000-00000000000a';
begin
  delete from public.conversion_outbox where tenant_id = ta;
  delete from public.journey_sales where tenant_id = ta;
  perform pg_temp.venda(ta, '{"yampi_order_id": "y9", "yampi_number": "509"}');
  perform pg_temp.colher(ta); perform pg_temp.enviar(ta);
  perform pg_temp.venda(ta, '{"yampi_order_id": "y9"}', jsonb_build_object('status', 'cancelada', 'yampi_at', clock_timestamp()));
  perform pg_temp.colher(ta);
  perform pg_temp.espera(pg_temp.fila(ta) = 'google:yampi-509:pendente:cancelada meta:yampi-509:enviado:cancelada', 'cancelada: ' || pg_temp.fila(ta));
  perform pg_temp.espera(pg_temp.enviar(ta) = 1, 'só o Google vai de novo');
  perform pg_temp.colher(ta);
  perform pg_temp.espera(pg_temp.fila(ta) = 'google:yampi-509:enviado:cancelada meta:yampi-509:enviado:cancelada'
    and (select string_agg(value::text, ',' order by platform) = '0.00,100.00' from public.conversion_outbox where tenant_id = ta and event = 'venda'), 'zerou uma vez: ' || pg_temp.fila(ta));
  perform pg_temp.venda(ta, '{"yampi_order_id": "y9"}', jsonb_build_object('yampi_at', clock_timestamp() + interval '1 second'));
  perform pg_temp.colher(ta);
  perform pg_temp.espera(pg_temp.fila(ta) = 'google:yampi-509:pendente meta:yampi-509:enviado'
    and (select value = 100 from public.conversion_outbox where tenant_id = ta and platform = 'google' and event = 'venda'), 'voltou a valer: ' || pg_temp.fila(ta));
end $$;

-- 5) Pegar e gravar: a vez, o prazo de quem pegou e a loja.
do $$
declare
  ta constant uuid := 'c2a00000-0000-4000-8000-00000000000a';
  tb constant uuid := 'c2a00000-0000-4000-8000-00000000000b';
  v_1 uuid; v_2 uuid; v_id uuid;
begin
  delete from public.conversion_outbox where tenant_id in (ta, tb);
  select x into v_id from public.conversion_enqueue(ta, jsonb_build_array(jsonb_build_object('event', 'contato', 'platform', 'meta', 'event_key', 'e1', 'occurred_at', now()))) x;
  perform pg_temp.espera((select count(*) = 0 from public.conversion_claim(tb, array['meta'], 10, array[v_id])), 'a loja B pegou a linha da A');
  perform pg_temp.espera((select count(*) = 0 from public.conversion_claim(ta, array['google'], 10, null)), 'plataforma parada');
  select c.claim into v_1 from public.conversion_claim(ta, array['meta'], 10, null) c;
  perform pg_temp.espera(v_1 is not null, 'não pegou');
  perform pg_temp.espera((select count(*) = 0 from public.conversion_claim(ta, array['meta'], 10, null)), 'duas rodadas pegaram a mesma linha');
  -- Quem pegou morreu: passados os 10 minutos outra pega, com a mesma chave, e a primeira não grava mais.
  update public.conversion_outbox set next_at = now() - interval '1 second' where id = v_id;
  select c.claim into v_2 from public.conversion_claim(ta, array['meta'], 10, null) c;
  perform pg_temp.espera(v_2 <> v_1 and public.conversion_save(ta, v_1, jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'falhou', 'attempts', 9))) = 0
    and public.conversion_save(tb, v_2, jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'falhou', 'attempts', 9))) = 0, 'gravou por cima');
  perform pg_temp.espera(public.conversion_save(ta, v_2, jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'enviado', 'attempts', 0, 'sent_at', now()))) = 1, 'quem está com a linha não gravou');
  perform pg_temp.espera((select status = 'enviado' and claim is null and next_at is null and event_key = 'e1' from public.conversion_outbox where id = v_id), 'gravar');
  perform pg_temp.espera((select count(*) = 0 from public.conversion_claim(ta, array['meta'], 10, null)), 'enviado voltou à fila');
end $$;

-- 6) Juntar, esquecer e a faxina.
do $$
declare
  ta constant uuid := 'c2a00000-0000-4000-8000-00000000000a';
  p1 uuid; p2 uuid; v_s uuid; v_r jsonb;
begin
  delete from public.conversion_outbox where tenant_id = ta;
  p1 := pg_temp.pessoa(ta, '21', '{"sacola": 1}'); p2 := pg_temp.pessoa(ta, '22');
  perform public.conversion_collect(ta, now() - interval '7 days', array['meta', 'google'], true, p1, 50);
  perform public.journey_merge(ta, p2, p1);
  perform pg_temp.espera((select count(*) = 2 from public.conversion_outbox where tenant_id = ta and person_id = p2), 'a junção não levou as conversões');
  v_s := pg_temp.venda(ta, '{"bling_order_id": 90}', jsonb_build_object('person_id', p2, 'phone_key', '1100000022', 'value', 33));
  update public.conversion_outbox set status = 'enviado', sent_at = now(), next_at = null where tenant_id = ta and platform = 'google';
  perform public.conversion_enqueue(ta, jsonb_build_array(
    jsonb_build_object('event', 'venda', 'platform', 'google', 'event_key', 'bling-90', 'sale_id', v_s, 'person_id', p2, 'occurred_at', now(), 'status', 'enviado'),
    jsonb_build_object('event', 'venda', 'platform', 'meta', 'event_key', 'bling-90', 'sale_id', v_s, 'person_id', p2, 'occurred_at', now())));
  perform public.journey_forget(ta, p2);
  perform pg_temp.espera((select count(*) = 2 and count(person_id) = 0 and count(visit_id) = 0 and count(next_at) = 0 and bool_and(status = 'enviado' and event_key !~ '^bom-')
    from public.conversion_outbox where tenant_id = ta), 'esquecer deixou conversão por sair, ou vínculo');
  perform pg_temp.colher(ta);
  perform pg_temp.espera((select count(*) = 1 and bool_and(status = 'enviado' and platform = 'google') from public.conversion_outbox
    where tenant_id = ta and event = 'venda' and event_key = 'bling-90'), 'a venda esquecida voltou à fila');

  update public.conversion_outbox set occurred_at = now() - interval '401 days' where tenant_id = ta;
  v_r := public.journey_clean(90, 400, 1);
  perform pg_temp.espera((v_r ->> 'conversoes')::int = 1, 'limite da faxina: ' || v_r::text);
  perform public.journey_clean(90, 400, 100000);
  perform pg_temp.espera(not exists (select 1 from public.conversion_outbox where tenant_id = ta), 'a faxina não levou as velhas');
end $$;

-- 7) C2b: o emissor do Bling põe na fila antes da venda; o que ele já mandou entra como enviado; e a situação volta ao pedido.
do $$
declare
  ta constant uuid := 'c2a00000-0000-4000-8000-00000000000a';
  tb constant uuid := 'c2a00000-0000-4000-8000-00000000000b';
  c_vazio constant text[] := '{}';
  v_f uuid; v_h uuid; v_c uuid; v_v uuid; v_antes timestamptz;
begin
  delete from public.conversion_outbox where tenant_id in (ta, tb);
  delete from public.journey_sales where tenant_id in (ta, tb);
  insert into public.bling_orders (tenant_id, bling_order_id, kind, total, updated_at)
  select l, i, 'venda', 100, now() - interval '1 day' from unnest(array[ta, tb]) l, unnest(array[171, 172, 173, 174, 175, 176, 177]) i;

  -- Sem a venda, espera; com ela, acha. Plataforma nenhuma: nada novo entra.
  perform public.conversion_enqueue(ta, jsonb_build_array(
    jsonb_build_object('event', 'pedido', 'platform', 'meta', 'event_key', 'bling-ic-171', 'occurred_at', now()),
    jsonb_build_object('event', 'venda', 'platform', 'meta', 'event_key', 'bling-171', 'occurred_at', now())));
  perform public.conversion_collect(ta, now(), c_vazio, false, null, 200);
  perform pg_temp.espera((select count(*) = 2 and count(sale_id) = 0 from public.conversion_outbox where tenant_id = ta), 'linha sem venda');
  v_v := pg_temp.venda(ta, '{"bling_order_id": 171}', '{"value": 171, "phone_key": "1100000071"}');
  perform pg_temp.venda(tb, '{"bling_order_id": 171}', '{"value": 171, "phone_key": "1100000071"}');
  perform public.conversion_collect(ta, now() - interval '7 days', c_vazio, false, null, 200);
  perform pg_temp.espera((select count(*) = 2 and bool_and(sale_id = v_v) from public.conversion_outbox where tenant_id = ta), 'a linha não achou a venda da própria loja');

  -- Saiu pela Yampi; o Bling chega e põe a dele: a segunda some antes de sair, e o pedido fica como enviado.
  perform pg_temp.venda(ta, '{"yampi_order_id": "z2", "yampi_number": "602"}', '{"value": 172, "phone_key": "1100000072"}');
  perform pg_temp.colher(ta);
  update public.conversion_outbox set status = 'enviado', sent_at = now(), next_at = null where event_key = 'yampi-602';
  perform public.conversion_enqueue(ta, jsonb_build_array(jsonb_build_object('event', 'venda', 'platform', 'meta', 'event_key', 'bling-172', 'occurred_at', now())));
  perform pg_temp.venda(ta, '{"bling_order_id": 172}', '{"value": 172, "phone_key": "1100000072"}');
  perform pg_temp.colher(ta, false);
  perform pg_temp.espera((select string_agg(event_key || ':' || status, ' ') = 'yampi-602:enviado' from public.conversion_outbox
    where tenant_id = ta and platform = 'meta' and event_key in ('yampi-602', 'bling-172')), 'Purchase em dobro ao conectar o Bling');

  -- O que o emissor antigo mandou: entra como enviado, e fecha a linha que ainda ia sair.
  update public.bling_orders set purchase_status = 'enviado', purchase_sent_at = now() - interval '2 hours', ic_status = 'enviado', ic_sent_at = now() - interval '3 hours'
   where tenant_id = ta and bling_order_id in (173, 174);
  perform pg_temp.venda(ta, '{"bling_order_id": 173}', '{"value": 173, "phone_key": "1100000073"}');
  perform pg_temp.venda(ta, '{"bling_order_id": 174}', '{"value": 174, "phone_key": "1100000074"}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "z4", "yampi_number": "604"}', '{"value": 174, "phone_key": "1100000074"}');
  perform public.conversion_enqueue(ta, jsonb_build_array(jsonb_build_object('event', 'venda', 'platform', 'meta', 'event_key', 'yampi-604', 'occurred_at', now())));
  perform pg_temp.colher(ta); perform pg_temp.colher(ta, false);
  perform pg_temp.espera((select string_agg(event_key || ':' || status, ' ' order by event_key) = 'bling-173:enviado bling-ic-173:enviado bling-ic-174:enviado yampi-604:enviado'
      and bool_and(next_at is null and sent_at < now() - interval '1 hour')
    from public.conversion_outbox where tenant_id = ta and platform = 'meta' and event_key ~ '^(bling-(ic-)?17[34]|yampi-604)$'), 'o que o emissor antigo mandou');

  -- Com Bling: a que tem par na Yampi é colhida, só do Bling não, e o envio desligado no cartão vale.
  perform pg_temp.venda(ta, '{"bling_order_id": 175}', '{"value": 175, "phone_key": "1100000075"}');
  perform pg_temp.venda(ta, '{"bling_order_id": 176}', '{"value": 176, "phone_key": "1100000076"}');
  perform pg_temp.venda(ta, '{"yampi_order_id": "z6", "yampi_number": "606"}', '{"value": 176, "phone_key": "1100000076"}');
  insert into public.bling_connections (tenant_id, status, meta_enabled) values (ta, 'ativa', false);
  perform pg_temp.colher(ta, false);
  perform pg_temp.espera(not exists (select 1 from public.conversion_outbox where tenant_id = ta and platform = 'meta' and event_key in ('bling-175', 'bling-176')), 'envio desligado no Bling');
  update public.bling_connections set meta_enabled = true where tenant_id = ta;
  perform pg_temp.colher(ta, false);
  perform pg_temp.espera((select string_agg(event_key, ' ') = 'bling-176' from public.conversion_outbox where tenant_id = ta and platform = 'meta' and event_key in ('bling-175', 'bling-176')), 'par da Yampi com Bling');

  -- O espelho: cada motivo na palavra que o cartão já usa, sem tocar em updated_at, e só na própria loja.
  perform public.conversion_enqueue(ta, jsonb_build_array(jsonb_build_object('event', 'venda', 'platform', 'meta', 'event_key', 'bling-177', 'occurred_at', now())));
  select b.updated_at into v_antes from public.bling_orders b where b.tenant_id = ta and b.bling_order_id = 177;
  perform public.conversion_mirror(ta);
  perform pg_temp.espera((select purchase_status = 'enviado' and purchase_sent_at is not null from public.bling_orders where tenant_id = ta and bling_order_id = 172), 'pedido que saiu pela Yampi');
  perform pg_temp.espera((select purchase_status is null from public.bling_orders where tenant_id = ta and bling_order_id = 177), 'pendente é "aguardando"');
  declare r record; begin
    for r in select * from (values ('pulado', 'velho', null, 'fora_da_janela'), ('pulado', 'sem_conta', null, 'sem_pixel'), ('pulado', 'sem_dado', null, 'sem_dados'),
      ('pulado', 'sem_permissao', null, 'sem_dados'), ('pulado', 'descadastro', null, 'sem_dados'), ('pulado', 'ja_avisado_pela_yampi', null, 'desligado'),
      ('pendente', null, 'meta 2', 'erro'), ('falhou', null, 'meta 100', 'erro'), ('enviado', null, null, 'enviado'), ('pulado', 'sem_dado', null, 'enviado')) x(st, motivo, erro, espera)
    loop
      update public.conversion_outbox set status = r.st, reason = r.motivo, last_error = r.erro, sent_at = case when r.st = 'enviado' then now() end
       where tenant_id = ta and event_key = 'bling-177';
      perform public.conversion_mirror(ta);
      perform pg_temp.espera((select b.purchase_status = r.espera and b.meta_error is not distinct from r.erro and b.updated_at = v_antes
        from public.bling_orders b where b.tenant_id = ta and b.bling_order_id = 177), 'espelho: ' || concat_ws(' ', r.st, r.motivo));
    end loop;
  end;
  perform pg_temp.espera(public.conversion_mirror(ta) = 0, 'o espelho regrava sem mudança');
  perform pg_temp.espera(not exists (select 1 from public.bling_orders where tenant_id = tb and purchase_status is not null), 'o espelho escreveu na loja B');

  -- O carimbo da conversa.
  insert into public.chat_flows (tenant_id, name, public_id, draft) values (ta, 'Chat', 'gw_' || substr(md5('c2b'), 1, 16), '{}') returning id into v_f;
  insert into public.chat_sessions (tenant_id, flow_id, flow_version, status) values (ta, v_f, 1, 'qualificado') returning id into v_h;
  insert into public.site_captures (tenant_id, event_id, whatsapp, source, chat_session_id) values (ta, 'c2b-chat', '+5511900000077', 'chat', v_h) returning id into v_c;
  perform public.conversion_enqueue(ta, jsonb_build_array(
    jsonb_build_object('event', 'contato', 'platform', 'meta', 'event_key', 'c2b-chat', 'capture_id', v_c, 'occurred_at', now(), 'status', 'enviado'),
    jsonb_build_object('event', 'contato', 'platform', 'google', 'event_key', 'c2b-chat', 'capture_id', v_c, 'occurred_at', now())));
  perform public.conversion_mirror(ta);
  perform pg_temp.espera((select lead_capi_at is not null and gads_sent_at is null from public.chat_sessions where id = v_h), 'carimbo da conversa');
end $$;

-- 8) Volume: 4.000 pedidos em 30 dias, com a fila recém-enchida e sem ANALYZE. O PostgREST corta em 8 s.
do $$
declare
  tb constant uuid := 'c2a00000-0000-4000-8000-00000000000b';
  v_de timestamptz; v_n integer;
begin
  delete from public.conversion_outbox where tenant_id = tb; delete from public.journey_sales where tenant_id = tb; delete from public.bling_orders where tenant_id = tb;
  insert into public.bling_orders (tenant_id, bling_order_id, kind, total, purchase_status, purchase_sent_at, ic_status, ic_sent_at)
  select tb, i, 'venda', 100, 'enviado', now() - interval '1 hour', 'enviado', now() - interval '1 hour' from generate_series(10001, 14000) i;
  insert into public.journey_sales (tenant_id, bling_order_id, yampi_order_id, yampi_number, yampi_status, yampi_at, status, sold_at, value)
  select tb, i, case when i % 2 = 0 then 'v' || i end, case when i % 2 = 0 then i::text end, case when i % 2 = 0 then 'paga' end, case when i % 2 = 0 then now() end, 'paga', now() - interval '1 day', 100
    from generate_series(10001, 14000) i;
  for v_n in 1..3 loop
    v_de := clock_timestamp();
    perform pg_temp.colher(tb, false);
    perform public.conversion_mirror(tb);
    perform pg_temp.espera(clock_timestamp() - v_de < interval '4 seconds', 'lento, rodada ' || v_n || ': ' || (clock_timestamp() - v_de)::text);
    raise notice 'rodada %: %', v_n, clock_timestamp() - v_de;
  end loop;
  perform pg_temp.espera((select count(*) = 8000 from public.conversion_outbox where tenant_id = tb and platform = 'meta' and status = 'enviado'), 'volume: os enviados');
end $$;

-- 9) C2c: o par apareceu depois de a conversão da Yampi sair. Fica ela, inteira, e a do Bling que não saiu some.
do $$
declare
  ta constant uuid := 'c2a00000-0000-4000-8000-00000000000a';
  tb constant uuid := 'c2a00000-0000-4000-8000-00000000000b';
  v_de timestamptz; v_n integer; i integer;
begin
  delete from public.conversion_outbox where tenant_id in (ta, tb); delete from public.journey_sales where tenant_id in (ta, tb); delete from public.bling_orders where tenant_id in (ta, tb);
  delete from public.bling_connections where tenant_id = ta;
  -- 901: a do Bling espera. 902: já saiu também. 903: ficou sem resposta no Google. 904: o Google não contou, e foi pulada. 905: está na mão de uma rodada.
  -- 906: na mão de uma que morreu. 907: o Google ainda não disse se contou a da Yampi. 908: o par é só por telefone e valor, sem o número lido.
  for i in 901..908 loop
    perform pg_temp.venda(ta, jsonb_build_object('yampi_order_id', 'u' || i, 'yampi_number', i::text), jsonb_build_object('value', i, 'phone_key', '1100000' || i));
  end loop;
  perform pg_temp.colher(ta);
  update public.conversion_outbox set status = 'enviado', sent_at = now(), next_at = null where tenant_id = ta;
  for i in 901..908 loop
    perform pg_temp.venda(ta, jsonb_build_object('bling_order_id', i), jsonb_build_object('value', i + 1000, 'phone_key', '1100001' || i));
    perform public.conversion_enqueue(ta, (select jsonb_agg(jsonb_build_object('event', 'venda', 'platform', p, 'event_key', 'bling-' || i, 'occurred_at', now())) from unnest(array['meta', 'google']) p));
  end loop;
  -- A outra loja, com os mesmos números e sem par: nada dela muda.
  perform pg_temp.venda(tb, '{"bling_order_id": 901}', '{"value": 5, "phone_key": "1100000099"}');
  perform pg_temp.colher(tb, false);
  -- Cada conversão do Bling já ligada à venda dela: duas vendas, até o número da loja mostrar que são o mesmo pedido.
  perform pg_temp.colher(ta, false);
  perform pg_temp.espera((select count(*) = 32 and count(sale_id) = 32 from public.conversion_outbox where tenant_id = ta and event = 'venda'), 'as dezesseis vendas');
  update public.conversion_outbox set status = 'enviado', sent_at = now(), next_at = null where tenant_id = ta and event_key = 'bling-902';
  update public.conversion_outbox set dest_ref = '1/2', attempts = 1, last_error = 'google sem resposta' where tenant_id = ta and event_key = 'bling-903';
  update public.conversion_outbox set dest_ref = '1/2', status = 'pulado', reason = 'sem_conta' where tenant_id = ta and event_key = 'bling-904';
  update public.conversion_outbox set claim = gen_random_uuid(), next_at = now() + interval '10 minutes' where tenant_id = ta and event_key = 'bling-905';
  update public.conversion_outbox set claim = gen_random_uuid(), next_at = now() - interval '1 minute' where tenant_id = ta and event_key = 'bling-906';
  update public.conversion_outbox set request_id = 'r' where tenant_id = ta and event_key = 'yampi-907' and platform = 'google';
  for i in 901..908 loop perform public.journey_sale_upsert(ta, jsonb_build_object('bling_order_id', i, 'store_number', i::text)); end loop;
  update public.journey_sales set detail_pending = true, store_number = null where tenant_id = ta and bling_order_id = 908;
  perform pg_temp.espera((select count(*) = 8 from public.journey_sales where tenant_id = ta), 'os pares não se formaram');
  perform pg_temp.colher(ta, false);
  perform pg_temp.espera((select string_agg(concat_ws(':', event_key, status, reason), ' ' order by event_key) =
      'bling-902:enviado bling-903:pendente bling-905:pendente bling-906:pendente bling-907:pendente bling-908:pendente yampi-901:enviado yampi-902:pendente:cancelada yampi-903:pendente:cancelada yampi-904:enviado yampi-905:pendente:cancelada yampi-906:pendente:cancelada yampi-907:enviado yampi-908:enviado'
    from public.conversion_outbox where tenant_id = ta and platform = 'google' and event = 'venda'), 'Google, o par depois do envio: ' || pg_temp.fila(ta));
  perform pg_temp.espera((select string_agg(concat_ws(':', event_key, status, reason), ' ' order by event_key) =
      'bling-902:enviado bling-905:pendente bling-908:pendente yampi-901:enviado yampi-902:enviado:cancelada yampi-903:enviado yampi-904:enviado yampi-905:enviado yampi-906:enviado yampi-907:enviado yampi-908:enviado'
    from public.conversion_outbox where tenant_id = ta and platform = 'meta' and event = 'venda'), 'Meta, o par depois do envio: ' || pg_temp.fila(ta));
  perform pg_temp.espera((select o.sale_id = s.id from public.conversion_outbox o, public.journey_sales s
    where o.tenant_id = ta and o.platform = 'meta' and o.event_key = 'yampi-901' and s.tenant_id = ta and s.bling_order_id = 901), 'a que ficou não é da venda');
  perform pg_temp.espera(pg_temp.fila(tb) = 'google:bling-901:pendente', 'mexeu na outra loja: ' || pg_temp.fila(tb));
  -- 907: o Google contou, e a do Bling sai. 908: chega o número, e era de outro pedido; o par de verdade é o 909.
  update public.conversion_outbox set request_id = null where tenant_id = ta and event_key = 'yampi-907';
  perform pg_temp.venda(ta, '{"bling_order_id": 909}', '{"value": 5909, "phone_key": "1100005909"}');
  perform public.conversion_enqueue(ta, (select jsonb_agg(jsonb_build_object('event', 'venda', 'platform', p, 'event_key', 'bling-909', 'occurred_at', now())) from unnest(array['meta', 'google']) p));
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 908, "store_number": "77", "detail_pending": false}');
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 909, "store_number": "908", "detail_pending": false}');
  perform public.conversion_mirror(ta);
  perform pg_temp.colher(ta, false);
  perform pg_temp.espera((select string_agg(concat_ws(':', platform, event_key, status, reason), ' ' order by platform, event_key) =
      'google:bling-908:pendente google:yampi-907:enviado google:yampi-908:enviado meta:bling-908:pendente meta:yampi-907:enviado meta:yampi-908:enviado'
    from public.conversion_outbox where tenant_id = ta and event = 'venda' and right(event_key, 3) in ('907', '908', '909')), 'o par desfeito: ' || pg_temp.fila(ta));
  -- O mesmo pedido, cancelado e importado de novo no Bling: na Meta a da Yampi continua contando, e a nova não sai.
  perform pg_temp.venda(ta, '{"bling_order_id": 904}', '{"status": "cancelada"}');
  perform pg_temp.colher(ta, false);
  perform pg_temp.venda(ta, '{"bling_order_id": 914}', '{"value": 6914, "phone_key": "1100006914"}');
  perform public.conversion_enqueue(ta, jsonb_build_array(jsonb_build_object('event', 'venda', 'platform', 'meta', 'event_key', 'bling-914', 'occurred_at', now())));
  perform pg_temp.colher(ta, false);
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 914, "store_number": "904"}');
  perform pg_temp.colher(ta, false);
  perform pg_temp.espera((select string_agg(concat_ws(':', event_key, status, reason), ' ' order by event_key) = 'yampi-904:enviado'
    from public.conversion_outbox where tenant_id = ta and platform = 'meta' and event_key in ('bling-904', 'bling-914', 'yampi-904')), 'importado de novo: ' || pg_temp.fila(ta));
  -- O par só por telefone e valor, com a chave da loja desligada: a da Yampi que não saiu segue o pedido, e não some. A do Bling que falhou não
  -- leva ao zero a da Yampi que o Google ainda vai conferir.
  for i in 921..922 loop
    perform pg_temp.venda(ta, jsonb_build_object('yampi_order_id', 'u' || i, 'yampi_number', i::text), jsonb_build_object('value', i, 'phone_key', '1100000' || i));
    perform public.conversion_enqueue(ta, jsonb_build_array(jsonb_build_object('event', 'venda', 'platform', 'google', 'event_key', 'yampi-' || i, 'occurred_at', now())));
  end loop;
  perform public.conversion_collect(ta, now(), '{}', false, null, 200);
  perform pg_temp.venda(ta, '{"bling_order_id": 921}', '{"value": 921, "phone_key": "1100000921", "detail_pending": true}');
  update public.conversion_outbox set status = 'enviado', sent_at = now(), next_at = null, request_id = 'r' where tenant_id = ta and event_key = 'yampi-922';
  perform pg_temp.venda(ta, '{"bling_order_id": 922}', '{"value": 5922, "phone_key": "1100005922"}');
  perform public.conversion_enqueue(ta, jsonb_build_array(jsonb_build_object('event', 'venda', 'platform', 'google', 'event_key', 'bling-922', 'occurred_at', now())));
  perform public.conversion_collect(ta, now(), '{}', false, null, 200);
  update public.conversion_outbox set status = 'falhou', next_at = null where tenant_id = ta and event_key = 'bling-922';
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 922, "store_number": "922"}');
  perform public.conversion_collect(ta, now(), '{}', false, null, 200);
  perform pg_temp.espera((select string_agg(concat_ws(':', event_key, status, reason), ' ' order by event_key) = 'bling-922:falhou yampi-921:pendente yampi-922:enviado'
    from public.conversion_outbox where tenant_id = ta and platform = 'google' and event = 'venda' and right(event_key, 3) in ('921', '922')), 'desligada: ' || pg_temp.fila(ta));
  perform public.journey_sale_upsert(ta, '{"bling_order_id": 921, "store_number": "921", "detail_pending": false}');
  update public.conversion_outbox set request_id = null where tenant_id = ta and event_key = 'yampi-922';
  perform public.conversion_collect(ta, now(), '{}', false, null, 200);
  perform pg_temp.espera((select string_agg(concat_ws(':', event_key, status, reason), ' ' order by event_key) = 'yampi-921:pendente yampi-922:enviado' and count(sale_id) = 2
    from public.conversion_outbox where tenant_id = ta and platform = 'google' and event = 'venda' and right(event_key, 3) in ('921', '922')), 'desligada, com o número: ' || pg_temp.fila(ta));
  -- E a que ficou é dela mesmo: cancelada, vai a zero.
  perform pg_temp.venda(ta, '{"bling_order_id": 901}', '{"status": "cancelada"}');
  perform pg_temp.colher(ta, false);
  perform pg_temp.espera((select status = 'pendente' and reason = 'cancelada' from public.conversion_outbox where tenant_id = ta and platform = 'google' and event_key = 'yampi-901'), 'cancelada depois');

  -- Volume: 10 mil linhas na fila, metade com o par recém-aparecido, sem ANALYZE.
  delete from public.conversion_outbox where tenant_id = tb; delete from public.journey_sales where tenant_id = tb;
  insert into public.journey_sales (tenant_id, bling_order_id, yampi_order_id, yampi_number, yampi_status, yampi_at, status, sold_at, value)
  select tb, g, case when g % 2 = 0 then 'v' || g end, case when g % 2 = 0 then g::text end, case when g % 2 = 0 then 'paga' end, case when g % 2 = 0 then now() end, 'paga', now() - interval '1 day', 100
    from generate_series(20001, 25000) g;
  insert into public.conversion_outbox (tenant_id, event, platform, event_key, sale_id, occurred_at, value, status, next_at, sent_at)
  select tb, 'venda', p, 'bling-' || s.bling_order_id, s.id, now() - interval '1 day', 100, 'pendente', now(), null from public.journey_sales s, unnest(array['meta', 'google']) p where s.tenant_id = tb;
  insert into public.conversion_outbox (tenant_id, event, platform, event_key, sale_id, occurred_at, value, status, next_at, sent_at)
  select tb, 'venda', p, 'yampi-' || s.yampi_number, null, now() - interval '1 day', 100, 'enviado', null, now() from public.journey_sales s, unnest(array['meta', 'google']) p where s.tenant_id = tb and s.yampi_number is not null;
  for v_n in 1..3 loop
    v_de := clock_timestamp();
    perform pg_temp.colher(tb, false);
    raise notice 'C2c, colheita %: %', v_n, clock_timestamp() - v_de;
    perform pg_temp.espera(clock_timestamp() - v_de < interval '3 seconds', 'C2c lento, colheita ' || v_n || ': ' || (clock_timestamp() - v_de)::text);
  end loop;
  perform pg_temp.espera((select count(*) = 10000 and count(*) filter (where event_key like 'yampi-%' and reason is null and sale_id is not null) = 5000 from public.conversion_outbox where tenant_id = tb and event = 'venda'), 'C2c volume: uma por pedido');
end $$;

-- Assinaturas para a baseline (dentro da transação, para aparecer também no dry-run).
select json_object_agg(kind || '|' || nome, sig order by kind || '|' || nome collate "C") as r
  from public.schema_signature()
 where (kind = 't' and nome in ('journey_sites', 'conversion_outbox')) or (kind = 'f' and nome like 'conversion\_%');
rollback;
