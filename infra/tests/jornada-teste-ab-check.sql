-- Conferência do X4 da Jornada (migração 20261225080000_modelos_teste_ab.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-teste-ab-check.sql
--
-- Existe porque o gate de drift não vê RLS, ACL, CHECK, índice, trigger nem corpo de função. Tudo o que escreve fica
-- entre begin e rollback, em duas lojas falsas (TA e TB, ids 5a7e0000-…). Cada bloco levanta 'FALHOU: …' e o script
-- para ali. Sem erro, a última linha traz `r` com a assinatura dos objetos para a baseline. Dado inventado.

begin;

-- 1) Tabela: RLS ligado, NENHUMA policy, anon e authenticated sem nada, service_role com tudo. Funções: só service_role.
do $$
declare
  v_t constant regclass := to_regclass('public.site_tests');
  v_f text;
  v_p pg_proc;
begin
  if v_t is null then
    raise exception 'FALHOU: tabela public.site_tests ausente';
  end if;
  if (select c.relrowsecurity from pg_class c where c.oid = v_t) is not true then
    raise exception 'FALHOU: RLS desligado em site_tests';
  end if;
  if exists (select 1 from pg_policy p where p.polrelid = v_t) then
    raise exception 'FALHOU: site_tests não pode ter policy';
  end if;
  if (has_table_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     or has_table_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     or has_any_column_privilege('anon', v_t, 'SELECT,INSERT,UPDATE,REFERENCES')
     or has_any_column_privilege('authenticated', v_t, 'SELECT,INSERT,UPDATE,REFERENCES')) is not false then
    raise exception 'FALHOU: anon ou authenticated com privilégio em site_tests';
  end if;
  if (has_table_privilege('service_role', v_t, 'SELECT') and has_table_privilege('service_role', v_t, 'INSERT')
          and has_table_privilege('service_role', v_t, 'UPDATE') and has_table_privilege('service_role', v_t, 'DELETE')) is not true then
    raise exception 'FALHOU: service_role sem acesso a site_tests';
  end if;
  if not exists (select 1 from pg_index i where i.indrelid = v_t and i.indisunique and i.indpred is not null) then
    raise exception 'FALHOU: falta o índice único parcial (um teste rodando por página)';
  end if;
  if (select count(*) from pg_constraint c where c.conrelid = v_t and c.contype = 'f' and c.confdeltype = 'c'
        and c.confrelid in ('public.organizations'::regclass, 'public.site_pages'::regclass)) <> 2 then
    raise exception 'FALHOU: site_tests precisa das FKs para organizations e (tenant_id, page_id) com cascade';
  end if;

  foreach v_f in array array[
    'public.site_test_option(text,uuid,integer)',
    'public.site_test_start(uuid,uuid,text,text,jsonb,text[],uuid)',
    'public.site_test_results(uuid,uuid)',
    'public.site_tests_stop_on_page_change()'] loop
    if to_regprocedure(v_f) is null then
      raise exception 'FALHOU: função % ausente', v_f;
    end if;
    select * into v_p from pg_proc where oid = to_regprocedure(v_f);
    if (has_function_privilege('anon', v_p.oid, 'EXECUTE') or has_function_privilege('authenticated', v_p.oid, 'EXECUTE')
       or not has_function_privilege('service_role', v_p.oid, 'EXECUTE')) is not false then
      raise exception 'FALHOU: ACL de %', v_f;
    end if;
    if coalesce(v_p.proconfig, '{}') && array['search_path=""'] is not true then
      raise exception 'FALHOU: % sem search_path vazio', v_f;
    end if;
  end loop;
  if (select count(*) from pg_proc where oid in (
        to_regprocedure('public.site_test_start(uuid,uuid,text,text,jsonb,text[],uuid)'),
        to_regprocedure('public.site_test_results(uuid,uuid)')) and prosecdef) is distinct from 2 then
    raise exception 'FALHOU: start e results são security definer';
  end if;
end $$;

-- 2) O sorteio do banco é o do servidor: mil chaves, os md5 de src/lib/modelos/teste-ab/sorteio.test.ts.
do $$
declare
  c_teste constant uuid := '0b6f6f0e-1111-4222-8333-944455566677';
  v_2 text;
  v_3 text;
begin
  select md5(string_agg(public.site_test_option(lpad(i::text, 26, '0'), c_teste, 2)::text, '' order by i)),
         md5(string_agg(public.site_test_option(lpad(i::text, 26, '0'), c_teste, 3)::text, '' order by i))
    into v_2, v_3 from generate_series(1, 1000) i;
  if v_2 is distinct from 'd084a05916e9c499345471ba18eab639' or v_3 is distinct from '03d812fe301bb143a3e33021503eb684' then
    raise exception 'FALHOU: o sorteio do banco difere do servidor (% %)', v_2, v_3;
  end if;
end $$;

insert into public.organizations (id, tenant_id, name, slug) values
  ('5a7e0000-0000-4000-8000-00000000000a', '5a7e0000-0000-4000-8000-00000000000a', 'Loja Exemplo A', 'check-teste-ab-ta'),
  ('5a7e0000-0000-4000-8000-00000000000b', '5a7e0000-0000-4000-8000-00000000000b', 'Loja Exemplo B', 'check-teste-ab-tb');

insert into public.site_pages (id, tenant_id, path, name, model, model_version, draft, published, published_version, published_at, status)
select p.id::uuid, p.loja::uuid, p.path, 'Página', 'grupo-vip', 1, '{}',
       '{"conteudo": {"titulo": "Antigo", "botao": "Entrar"}, "escondidas": [], "versao_do_modelo": 1}', 1, now(), 'no_ar'
  from (values
    ('5a7e0000-0000-4000-8000-0000000000a1', '5a7e0000-0000-4000-8000-00000000000a', '/um'),
    ('5a7e0000-0000-4000-8000-0000000000a2', '5a7e0000-0000-4000-8000-00000000000a', '/dois'),
    ('5a7e0000-0000-4000-8000-0000000000b1', '5a7e0000-0000-4000-8000-00000000000b', '/um')) p(id, loja, path);

create function pg_temp.comeca(p_loja uuid, p_pagina uuid, p_campo text, p_parte text, p_antes text) returns text
language plpgsql as $$
begin
  return public.site_test_start(p_loja, p_pagina, p_campo, p_parte, jsonb_build_array(p_antes, 'Novo'),
                                array['loja.example/um'], null)::text;
exception when others then
  return sqlerrm;
end $$;

-- 3) Começar: só a própria página, no ar e como a tela leu; um por vez.
do $$
declare
  ta constant uuid := '5a7e0000-0000-4000-8000-00000000000a';
  tb constant uuid := '5a7e0000-0000-4000-8000-00000000000b';
  p1 constant uuid := '5a7e0000-0000-4000-8000-0000000000a1';
  v text;
begin
  if pg_temp.comeca(tb, p1, 'titulo', 'chamada', 'Antigo') is distinct from 'pagina_nao_no_ar' then
    raise exception 'FALHOU: a loja B começou um teste na página da A';
  end if;
  if pg_temp.comeca(ta, p1, 'titulo', 'chamada', 'Outro') is distinct from 'mudou' then
    raise exception 'FALHOU: começou com a publicada diferente da que a tela leu';
  end if;
  v := pg_temp.comeca(ta, p1, 'titulo', 'chamada', 'Antigo');
  if (v !~ '^[0-9a-f-]{36}$') is not false then
    raise exception 'FALHOU: não começou: %', v;
  end if;
  if pg_temp.comeca(ta, p1, 'botao', 'formulario', 'Entrar') is distinct from 'ja_existe' then
    raise exception 'FALHOU: dois testes rodando na mesma página';
  end if;

  -- 4) O gatilho: cada mudança da página para o teste, com o motivo; o que não toca o campo não para.
  update public.site_pages set draft = '{"titulo": "x"}', name = 'Outro nome' where id = p1;
  update public.site_pages set published = jsonb_set(published, '{conteudo,botao}', '"Outro"') where id = p1;
  if (select status from public.site_tests where page_id = p1) is distinct from 'rodando' then
    raise exception 'FALHOU: publicar outro campo parou o teste';
  end if;
  update public.site_pages set published = jsonb_set(published, '{conteudo,titulo}', '"Mudou"') where id = p1;
  if (select (status, reason, ended_at is not null) from public.site_tests where page_id = p1)
     is distinct from ('parado'::text, 'campo_mudou'::text, true) then
    raise exception 'FALHOU: mudar o campo testado não parou o teste';
  end if;
  v := pg_temp.comeca(ta, p1, 'titulo', 'chamada', 'Mudou');
  update public.site_pages set published = jsonb_set(published, '{escondidas}', '["chamada"]') where id = p1;
  if (select reason from public.site_tests where id = v::uuid) is distinct from 'parte_escondida' then
    raise exception 'FALHOU: esconder a parte não parou o teste';
  end if;
  update public.site_pages set published = jsonb_set(published, '{escondidas}', '[]') where id = p1;
  v := pg_temp.comeca(ta, p1, 'titulo', 'chamada', 'Mudou');
  update public.site_pages set status = 'pausada' where id = p1;
  if (select reason from public.site_tests where id = v::uuid) is distinct from 'pausada' then
    raise exception 'FALHOU: pausar não parou o teste';
  end if;
  if pg_temp.comeca(ta, p1, 'titulo', 'chamada', 'Mudou') is distinct from 'pagina_nao_no_ar' then
    raise exception 'FALHOU: começou teste em página pausada';
  end if;
end $$;

-- 5) Resultado. Um teste de dez dias atrás, encerrado há cinco, com duas opções. As chaves são escolhidas pela opção que
--    o sorteio dá a elas, para o esperado não depender de sorte.
do $$
declare
  ta constant uuid := '5a7e0000-0000-4000-8000-00000000000a';
  tb constant uuid := '5a7e0000-0000-4000-8000-00000000000b';
  t  constant uuid := '5a7e0000-0000-4000-8000-0000000000f1';
  v_ini constant timestamptz := now() - interval '10 days';
  v_fim constant timestamptz := now() - interval '5 days';
  v_dentro constant timestamptz := now() - interval '8 days';
  k0 text[];
  k1 text[];
  v_r jsonb;
  i int;
  v_visitante uuid;
  v_visita int := 0;
begin
  insert into public.site_tests (id, tenant_id, page_id, field, part, options, addresses, status, started_at, ended_at)
  values (t, ta, '5a7e0000-0000-4000-8000-0000000000a2', 'titulo', 'chamada', '["Antigo", "Novo"]',
          array['loja.example/dois', 'outro.example/'], 'parado', v_ini, v_fim);

  select array_agg(c.k order by c.k) filter (where c.o = 0), array_agg(c.k order by c.k) filter (where c.o = 1) into k0, k1
    from (select lpad(n::text, 26, '0') as k, public.site_test_option(lpad(n::text, 26, '0'), t, 2) as o
            from generate_series(1, 200) n) c;

  -- Visitantes da A: k0[1..6] veem a publicada, k1[1..6] a variação. A mesma chave existe também na B.
  for i in 1..6 loop
    insert into public.journey_visitors (tenant_id, visitor_key) values (ta, k0[i]), (ta, k1[i]), (tb, k0[i]);
  end loop;
  insert into public.journey_people (id, tenant_id)
  select ('5a7e0000-0000-4000-8000-00000000' || lpad(n::text, 4, '0'))::uuid, ta from generate_series(1, 9) n;
  insert into public.journey_people (id, tenant_id) values ('5a7e0000-0000-4000-8000-000000000b01', tb);

  create temp table zz_visitas (chave text, loja uuid, pessoa int, em timestamptz, pagina text, contato timestamptz, origem text) on commit drop;
  insert into zz_visitas values
    -- p1: dois visitantes da MESMA opção (dois aparelhos, mesmo sorteio): uma pessoa, na opção 0.
    (k0[1], ta, 1, v_dentro, 'loja.example/dois', null, 'etiqueta'),
    (k0[2], ta, 1, v_dentro + interval '1 hour', 'outro.example/', null, 'etiqueta'),
    -- p2: viu as duas opções: fora.
    (k0[3], ta, 2, v_dentro, 'loja.example/dois', null, 'etiqueta'),
    (k1[1], ta, 2, v_dentro, 'loja.example/dois', null, 'etiqueta'),
    -- p3 e p4: o mesmo aparelho (k1[2]): as duas na opção 1.
    (k1[2], ta, 3, v_dentro, 'loja.example/dois', null, 'etiqueta'),
    (k1[2], ta, 4, v_dentro + interval '1 day', 'loja.example/dois', null, 'etiqueta'),
    -- p5: contato antigo (antes do teste), sem nada novo: não conta.
    (k1[3], ta, 5, v_dentro, 'loja.example/dois', null, 'etiqueta'),
    -- p6: contato antigo, deixou de novo depois de ver (contact_at): conta.
    (k1[4], ta, 6, v_dentro, 'loja.example/dois', v_dentro + interval '2 minutes', 'etiqueta'),
    -- p7: comprou um dia depois, e a linha só chega agora, depois do fim: conta.
    (k0[4], ta, 7, v_dentro, 'loja.example/dois', null, 'etiqueta'),
    -- p8: comprou depois do fim do teste: não conta. p9: comprou antes de ver: não conta.
    (k0[5], ta, 8, v_dentro, 'loja.example/dois', null, 'etiqueta'),
    (k0[6], ta, 9, v_dentro, 'loja.example/dois', null, 'etiqueta'),
    -- Anônimo na opção 1 (uma pessoa). Fora da conta: outra página, antes do teste, depois do fim, retroativa.
    (k1[5], ta, null, v_dentro, 'loja.example/dois', null, 'etiqueta'),
    (k1[6], ta, null, v_dentro, 'loja.example/tres', null, 'etiqueta'),
    (k1[6], ta, null, v_ini - interval '1 hour', 'loja.example/dois', null, 'etiqueta'),
    (k1[6], ta, null, v_fim + interval '1 hour', 'loja.example/dois', null, 'etiqueta'),
    (k1[6], ta, null, v_dentro, 'loja.example/dois', null, 'retroativo'),
    (k1[6], ta, null, v_dentro, 'loja.example/dois', null, 'semevento'),
    -- A loja B, no mesmo endereço, não entra.
    (k0[1], tb, null, v_dentro, 'loja.example/dois', v_dentro, 'etiqueta');

  insert into public.journey_visits (tenant_id, visitor_id, visit_key, person_id, started_at, last_at, surface, pages, contact_at, origin)
  select z.loja, g.id, lpad((row_number() over ())::text, 26, '0'),
         case when z.pessoa is null then null else ('5a7e0000-0000-4000-8000-00000000' || lpad(z.pessoa::text, 4, '0'))::uuid end,
         z.em, z.em, 'pagina', array[z.pagina], z.contato, case z.origem when 'semevento' then 'servidor' else z.origem end
    from zz_visitas z join public.journey_visitors g on g.tenant_id = z.loja and g.visitor_key = z.chave;

  -- O evento "pagina" da etiqueta, um por visita; a visita só do servidor não tem.
  insert into public.journey_events (tenant_id, visit_id, event_key, kind, at, host, path)
  select w.tenant_id, w.id, 'ev-' || w.visit_key, 'pagina', w.started_at,
         split_part(w.pages[1], '/', 1), substr(w.pages[1], strpos(w.pages[1], '/'))
    from public.journey_visits w
   where w.tenant_id in (ta, tb) and w.origin = 'etiqueta';

  insert into public.journey_keys (tenant_id, kind, value, person_id, source, first_seen_at, shared)
  select ta, 'telefone', '11900000' || lpad(c.pessoa::text, 2, '0'),
         ('5a7e0000-0000-4000-8000-00000000' || lpad(c.pessoa::text, 4, '0'))::uuid, c.fonte, c.em, c.dividida
    from (values
      (1, 'cadastro', v_dentro + interval '2 hours', false),  -- conta (opção 0)
      (3, 'cadastro', v_dentro + interval '1 hour', false),   -- conta (opção 1)
      (4, 'bling', v_dentro + interval '2 days', false),      -- importação do Bling não é contato novo
      (5, 'cadastro', v_ini - interval '30 days', false),     -- antigo
      (6, 'cadastro', v_ini - interval '30 days', false),     -- antigo, com contact_at novo
      (2, 'cadastro', v_dentro + interval '1 hour', false)) c(pessoa, fonte, em, dividida);

  insert into public.journey_sales (tenant_id, yampi_order_id, person_id, visitor_id, status, sold_at, value)
  select v.loja, v.pedido, v.pessoa, (select g.id from public.journey_visitors g where g.tenant_id = v.loja and g.visitor_key = v.chave),
         v.status, v.em, 10
    from (values
      (ta, 'p7', '5a7e0000-0000-4000-8000-000000000007'::uuid, null::text, 'paga', v_dentro + interval '1 day'),
      (ta, 'p7b', '5a7e0000-0000-4000-8000-000000000007'::uuid, null, 'paga', v_dentro + interval '2 days'),
      (ta, 'p8', '5a7e0000-0000-4000-8000-000000000008'::uuid, null, 'paga', v_fim + interval '1 day'),
      (ta, 'p9', '5a7e0000-0000-4000-8000-000000000009'::uuid, null, 'paga', v_dentro - interval '1 hour'),
      (ta, 'p5', '5a7e0000-0000-4000-8000-000000000005'::uuid, null, 'aberta', v_dentro + interval '1 day'),
      -- Só com o navegador, sem pessoa: a venda do anônimo k1[5].
      (ta, 'anon', null::uuid, k1[5], 'paga', v_dentro + interval '1 day'),
      (tb, 'b', null::uuid, k0[1], 'paga', v_dentro + interval '1 day')) v(loja, pedido, pessoa, chave, status, em);

  v_r := public.site_test_results(ta, t);
  -- Opção 0: p1, p7, p8, p9 (4 pessoas; convertem p1 e p7). Opção 1: p3, p4, p5, p6, anônimo (5; p3, p6 e anônimo).
  if v_r is distinct from '{"fora": 1, "opcoes": [{"pessoas": 4, "converteram": 2}, {"pessoas": 5, "converteram": 3}]}'::jsonb then
    raise exception 'FALHOU: resultado %', v_r;
  end if;
  if public.site_test_results(tb, t) is not null then
    raise exception 'FALHOU: a loja B leu o teste da A';
  end if;

  -- Venda só com data (12:00 de São Paulo) no dia em que a pessoa viu, mesmo vista à tarde: conta.
  update public.journey_visits set started_at = date_trunc('day', v_dentro at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo' + interval '15 hours'
   where tenant_id = ta and person_id = '5a7e0000-0000-4000-8000-000000000009';
  update public.journey_sales set sold_at = (date_trunc('day', v_dentro at time zone 'America/Sao_Paulo') + interval '12 hours') at time zone 'America/Sao_Paulo'
   where tenant_id = ta and yampi_order_id = 'p9';
  if public.site_test_results(ta, t) #>> '{opcoes,0,converteram}' is distinct from '3' then
    raise exception 'FALHOU: venda só com data no dia da visita ficou fora';
  end if;
  update public.journey_sales set forgotten_at = now() where tenant_id = ta and yampi_order_id = 'p9';
  if public.site_test_results(ta, t) #>> '{opcoes,0,converteram}' is distinct from '2' then
    raise exception 'FALHOU: venda esquecida contou';
  end if;
end $$;

-- 6) Quem chega pela bio e segue para a página conta; o que veio antes de ver a página não; contato do chat que o Bling
--    confirmou continua contando.
do $$
declare
  ta constant uuid := '5a7e0000-0000-4000-8000-00000000000a';
  t  constant uuid := '5a7e0000-0000-4000-8000-0000000000f2';
  v_ini constant timestamptz := now() - interval '10 days';
  v_em constant timestamptz := now() - interval '2 days';
  k text[];
  v_r jsonb;
  i int;
  v_visitante uuid;
  v_visita uuid;
  v_pessoa uuid;
begin
  insert into public.site_tests (id, tenant_id, page_id, field, part, options, addresses, status, started_at, ended_at)
  values (t, ta, '5a7e0000-0000-4000-8000-0000000000a2', 'titulo', 'chamada', '["Antigo", "Novo"]',
          array['loja.example/seis'], 'parado', v_ini, now() - interval '1 day');
  select array_agg(c.k order by c.k) into k
    from (select lpad((5000 + n)::text, 26, '0') as k from generate_series(1, 200) n) c
   where public.site_test_option(c.k, t, 2) = 0;

  -- q1: bio (servidor) e depois a página, sem contato. q2: deixou o contato no chat ANTES de ver. q3: chat depois de ver,
  -- e o Bling confirmou a chave. q4: só o navegador ligado pelo cadastro depois de ver.
  for i in 1..4 loop
    insert into public.journey_visitors (tenant_id, visitor_key) values (ta, k[i]) returning id into v_visitante;
    v_pessoa := ('5a7e0000-0000-4000-8000-00000000' || lpad((600 + i)::text, 4, '0'))::uuid;
    insert into public.journey_people (id, tenant_id) values (v_pessoa, ta);
    update public.journey_visitors set person_id = v_pessoa,
           person_via = case i when 1 then 'bling' when 4 then 'cadastro' else 'chat' end,
           person_at = case i when 2 then v_em - interval '10 minutes' when 1 then v_em - interval '30 days'
                              else v_em + interval '1 minute' end
     where id = v_visitante;
    insert into public.journey_visits (tenant_id, visitor_id, visit_key, person_id, started_at, last_at, surface, pages, origin,
                                       person_via, person_at)
    select ta, v_visitante, lpad((7000 + i)::text, 26, '0'), v_pessoa, v_em - interval '20 minutes', v_em, 'bio',
           array['loja.example/bio', 'loja.example/seis'], 'servidor', g.person_via, g.person_at
      from public.journey_visitors g where g.id = v_visitante
    returning id into v_visita;
    insert into public.journey_events (tenant_id, visit_id, event_key, kind, at, host, path) values
      (ta, v_visita, 'bio-' || i, 'pagina', v_em - interval '20 minutes', 'loja.example', '/bio'),
      (ta, v_visita, 'seis-' || i, 'pagina', v_em, 'loja.example', '/seis');
    insert into public.journey_keys (tenant_id, kind, value, person_id, source, first_seen_at)
    values (ta, 'telefone', '11900006' || lpad(i::text, 2, '0'), v_pessoa,
            case i when 2 then 'chat' else 'bling' end,
            case i when 2 then v_em - interval '10 minutes' else v_em - interval '30 days' end);
  end loop;

  v_r := public.site_test_results(ta, t);
  if v_r is distinct from '{"fora": 0, "opcoes": [{"pessoas": 4, "converteram": 2}, {"pessoas": 0, "converteram": 0}]}'::jsonb then
    raise exception 'FALHOU: resultado da bio/chat %', v_r;
  end if;
  delete from public.site_tests where id = t;

  -- Depois de 89 dias os eventos já foram apagados: vale a visita da etiqueta, sem evento.
  insert into public.site_tests (id, tenant_id, page_id, field, part, options, addresses, status, started_at, ended_at)
  values (t, ta, '5a7e0000-0000-4000-8000-0000000000a2', 'titulo', 'chamada', '["Antigo", "Novo"]',
          array['loja.example/velho'], 'parado', now() - interval '120 days', now() - interval '1 day');
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, started_at, last_at, surface, pages, origin)
  select ta, g.id, lpad('8001', 26, '0'), now() - interval '100 days', now(), 'pagina', array['loja.example/velho'], 'etiqueta'
    from public.journey_visitors g where g.tenant_id = ta and g.visitor_key = k[1];
  insert into public.journey_visits (tenant_id, visitor_id, visit_key, started_at, last_at, surface, pages, origin)
  select ta, g.id, lpad('8002', 26, '0'), now() - interval '10 days', now(), 'pagina', array['loja.example/velho'], 'etiqueta'
    from public.journey_visitors g where g.tenant_id = ta and g.visitor_key = k[2];
  if (select sum((o ->> 'pessoas')::int) from jsonb_array_elements(public.site_test_results(ta, t) -> 'opcoes') o) is distinct from 1 then
    raise exception 'FALHOU: visita antiga sem evento %', public.site_test_results(ta, t);
  end if;
  delete from public.site_tests where id = t;
end $$;

-- 7) Apagar a página leva o teste junto.
do $$
begin
  delete from public.site_pages where id = '5a7e0000-0000-4000-8000-0000000000a2';
  if exists (select 1 from public.site_tests where page_id = '5a7e0000-0000-4000-8000-0000000000a2') then
    raise exception 'FALHOU: o teste sobrou sem a página';
  end if;
end $$;

select string_agg(kind || '|' || nome || ' ' || sig, E'\n' order by kind, nome) as r
  from public.schema_signature() where nome ~ '^site_test';

rollback;
