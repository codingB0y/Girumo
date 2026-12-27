-- Conferência do PR 11 do Chat do site (migração 20261208120000_funil_segunda_chave.sql), nos DOIS bancos,
-- depois de aplicar. Rodar de apps\web (dev pode ser pelo executor; prod é do Igor, depois do migrate-prod):
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\funil-segunda-chave-check.sql
--
-- Existe porque o gate de drift não vê corpo de função, índice nem os `set` da função (o bloco 1 confere também os de
-- 20261225060000_funil_sem_laco_aninhado.sql). Tudo o que escreve fica entre begin e
-- rollback: duas lojas falsas (TA, TB, ids 5e9c0000-…), cadastros, entradas, pedidos e contatos do Bling.
-- Cada bloco levanta 'FALHOU: …' e o script para ali. Leitura sempre num comando separado da escrita
-- (função stable lê o snapshot do começo do comando). Datas fixas de janeiro de 2026; nada usa now().
-- Antes da migração o bloco 1 falha com 'FALHOU: índice site_captures_tenant_email_idx ausente': é o RED.
--
-- Dado inventado: telefones +5511900000xxx, e-mails @loja-exemplo.com.br, nada de loja real.
-- Pedido sem telefone = phone '' (orders.phone é not null default ''; o funil lê nullif(btrim(phone), '').

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('5e9c0000-0000-4000-8000-00000000000a', '5e9c0000-0000-4000-8000-00000000000a',
   'Loja Exemplo TA', 'check-segunda-chave-5e9c-ta'),
  ('5e9c0000-0000-4000-8000-00000000000b', '5e9c0000-0000-4000-8000-00000000000b',
   'Loja Exemplo TB', 'check-segunda-chave-5e9c-tb');

-- 1) Contrato: índice parcial, as duas funções com a regra nova, security definer, search_path vazio, laço
--    aninhado e JIT desligados, stable, devolvendo jsonb, e EXECUTE só do service_role.
do $$
declare
  v_funcao regprocedure;
begin
  if to_regclass('public.site_captures_tenant_email_idx') is null then
    raise exception 'FALHOU: índice site_captures_tenant_email_idx ausente';
  end if;
  if not exists (
    select 1 from pg_index i
     where i.indexrelid = 'public.site_captures_tenant_email_idx'::regclass
       and i.indrelid = 'public.site_captures'::regclass
       and pg_get_indexdef(i.indexrelid) like '%(tenant_id, email_hash)%'
       and pg_get_expr(i.indpred, i.indrelid) = '(email_hash IS NOT NULL)'
  ) then
    raise exception 'FALHOU: site_captures_tenant_email_idx precisa ser (tenant_id, email_hash) where email_hash is not null';
  end if;
  foreach v_funcao in array array[
    'public.attribution_report(uuid,date,date)'::regprocedure,
    'public.attribution_people(uuid,date,date,text,text,text)'::regprocedure
  ] loop
    if not exists (
      select 1 from pg_proc p
       where p.oid = v_funcao and p.prosecdef and p.provolatile = 's'
         and p.prorettype = 'jsonb'::regtype
         and p.proconfig @> array['search_path=""', 'enable_nestloop=off', 'jit=off']
    ) then
      raise exception 'FALHOU: % fora do contrato (security definer, stable, jsonb, search_path vazio, enable_nestloop e jit off)', v_funcao;
    end if;
    if (position('pedido_candidato' in pg_get_functiondef(v_funcao)) = 0
       or position('bc.tenant_id = p_tenant' in pg_get_functiondef(v_funcao)) = 0
       or position('bo.tenant_id = p_tenant' in pg_get_functiondef(v_funcao)) = 0) is not false then
      raise exception 'FALHOU: % sem a segunda chave (pedido_candidato, bling_orders e bling_contacts com a loja)', v_funcao;
    end if;
    if (has_function_privilege('anon', v_funcao, 'EXECUTE')
       or has_function_privilege('authenticated', v_funcao, 'EXECUTE')
       or not has_function_privilege('service_role', v_funcao, 'EXECUTE')
       or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = v_funcao and a.grantee = 0)) is not false then
      raise exception 'FALHOU: EXECUTE de % tem de ser só do service_role', v_funcao;
    end if;
  end loop;
end $$;

-- 2) Sem e-mail é como antes: cadastros sem email_hash (e um contato do Bling COM e-mail) dão os números
--    da versão anterior (medidos com 20261010130100 e 20261011120000 no protótipo do plano).
insert into public.site_captures (tenant_id, whatsapp, event_id, utm_source, utm_campaign, utm_term, utm_content, created_at) values
  ('5e9c0000-0000-4000-8000-00000000000a', '+5511900000101', 'chk2-c1', 'ig', 'C1', 'S1', 'A1', '2026-01-05 10:00-03'),
  ('5e9c0000-0000-4000-8000-00000000000a', '+5511900000101', 'chk2-c2', 'fb', 'C1', 'S1', 'A2', '2026-01-06 10:00-03'),
  ('5e9c0000-0000-4000-8000-00000000000a', '+5511900000102', 'chk2-c3', 'ig', 'C2', null, null, '2026-01-05 12:00-03'),
  ('5e9c0000-0000-4000-8000-00000000000a', '+5511900000103', 'chk2-c4', null, null, null, null, '2026-01-07 09:00-03');
insert into public.leads (tenant_id, phone, name, source_group_name, entered_at) values
  ('5e9c0000-0000-4000-8000-00000000000a', '5511900000101', 'Ana Exemplo', 'VIP 1', '2026-01-06 11:00-03');
insert into public.orders (id, tenant_id, phone, value, created_at) values
  ('5e9c0000-0000-4000-8000-0000000002a1', '5e9c0000-0000-4000-8000-00000000000a', '5511900000101', 100, '2026-01-06 15:00-03'),
  ('5e9c0000-0000-4000-8000-0000000002a2', '5e9c0000-0000-4000-8000-00000000000a', '5511900000102', 50, '2026-01-08 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000002a3', '5e9c0000-0000-4000-8000-00000000000a', '', 70, '2026-01-06 16:00-03');
insert into public.bling_contacts (tenant_id, bling_contact_id, meta_hashes) values
  ('5e9c0000-0000-4000-8000-00000000000a', 990000201,
   jsonb_build_object('em', jsonb_build_array(encode(sha256(convert_to('sem-cadastro@loja-exemplo.com.br', 'UTF8')), 'hex'))));
insert into public.bling_orders (tenant_id, bling_order_id, bling_contact_id, order_id) values
  ('5e9c0000-0000-4000-8000-00000000000a', 990000203, 990000201, '5e9c0000-0000-4000-8000-0000000002a3');

do $$
declare
  r jsonb := public.attribution_report('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07');
  g jsonb := public.attribution_people('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07', 'C1', 'S1', 'A2');
begin
  if r->'total' is distinct from '{"cadastros": 4, "foram": 0, "entraram": 1, "ja_membros": 0, "compradores": 2, "pedidos": 2,
                    "pedidos_por_email": 0, "vendido": 150, "gasto": 0}'::jsonb then
    raise exception 'FALHOU: total sem e-mail mudou: %', r->'total';
  end if;
  if r->'fora' is distinct from '{"entradas_sem_cadastro": 0, "pedidos_sem_origem": 1, "vendido_sem_origem": 70}'::jsonb then
    raise exception 'FALHOU: fora sem e-mail mudou: %', r->'fora';
  end if;
  if (select jsonb_agg(jsonb_build_array(l->>'nivel', l->>'campanha', l->>'anuncio', (l->>'pedidos')::int, (l->>'pedidos_por_email')::int)
                       order by o)
        from jsonb_array_elements(r->'linhas') with ordinality x(l, o))
     is distinct from '[["campanha","C1",null,1,0],["conjunto","C1",null,1,0],["anuncio","C1","A1",0,0],["anuncio","C1","A2",1,0],
          ["campanha","C2",null,1,0],["conjunto","C2",null,1,0],["anuncio","C2",null,1,0],
          ["campanha",null,null,0,0],["conjunto",null,null,0,0],["anuncio",null,null,0,0]]'::jsonb then
    raise exception 'FALHOU: linhas sem e-mail mudaram: %', r->'linhas';
  end if;
  if jsonb_array_length(g->'compradores') is distinct from 1
     or g->'compradores'->0->>'telefone' is distinct from '5511900000101'
     or g->'compradores'->0->>'nome' is distinct from 'Ana Exemplo'
     or g->'compradores'->0->>'casou_por' is distinct from 'telefone'
     or (g->'compradores'->0->>'vendido')::numeric is distinct from 100
     or g->'sem_compra' is distinct from '[]'::jsonb then
    raise exception 'FALHOU: gaveta sem e-mail mudou: %', g;
  end if;
end $$;

-- 3) A regra nova, na campanha E de TA. Hash de e-mail = sha256 do e-mail já aparado e em minúsculas.
create temp table chk_email (nome text primary key, hash text not null) on commit drop;
insert into chk_email
select n, encode(sha256(convert_to(n || '@loja-exemplo.com.br', 'UTF8')), 'hex')
  from unnest(array['ana', 'bia', 'cris', 'dani', 'eva', 'fabi', 'gabi', 'hel', 'iris']) n;

insert into public.site_captures (tenant_id, whatsapp, event_id, utm_campaign, utm_term, utm_content, created_at, email_hash)
select '5e9c0000-0000-4000-8000-00000000000a', x.whatsapp, x.evento, 'E', 'S', x.anuncio, x.quando::timestamptz,
       (select e.hash from chk_email e where e.nome = x.email)
  from (values
    -- E1: outro telefone no pedido, mesmo e-mail -> casa pelo e-mail.
    ('+5511900000201', 'chk3-e1', 'A1', '2026-01-05 10:00-03', 'ana'),
    -- E2: casa pelos dois braços (e o e-mail vem repetido na lista): um crédito só, pelo telefone.
    ('+5511900000202', 'chk3-e2', 'A2', '2026-01-05 11:00-03', 'bia'),
    -- E3: empate de data; o de telefone (A3) vence o de e-mail (A4).
    ('+5511900000203', 'chk3-e3a', 'A3', '2026-01-05 12:00-03', null),
    ('+5511900000204', 'chk3-e3b', 'A4', '2026-01-05 12:00-03', 'cris'),
    -- E4: o cadastro do e-mail é mais novo que o do telefone: vence o mais novo (A6).
    ('+5511900000205', 'chk3-e4a', 'A5', '2026-01-05 13:00-03', null),
    ('+5511900000206', 'chk3-e4b', 'A6', '2026-01-06 09:00-03', 'dani'),
    -- E5: o contato tem o hash em maiúsculas e um prefixo: não casa.
    ('+5511900000207', 'chk3-e5', 'A7', '2026-01-05 14:00-03', 'eva'),
    -- E7: o e-mail está no contato de OUTRA loja com o mesmo bling_contact_id: não casa.
    ('+5511900000208', 'chk3-e7', 'A9', '2026-01-05 15:00-03', 'fabi'),
    -- E8: pedido sem telefone casa pelo e-mail; a pessoa é a chave do cadastro.
    ('+5511900000209', 'chk3-e8', 'A8', '2026-01-05 16:00-03', 'gabi'),
    -- E9: pedido 95 dias depois: fora da janela.
    ('+5511900000211', 'chk3-e9', 'A11', '2026-01-05 17:00-03', 'hel'),
    -- E10: entrou no grupo e comprou com outro telefone e o mesmo e-mail: sai de "sem compra".
    ('+5511900000210', 'chk3-e10', 'A12', '2026-01-06 08:00-03', 'iris')
  ) as x(whatsapp, evento, anuncio, quando, email);

insert into public.leads (tenant_id, phone, entered_at) values
  ('5e9c0000-0000-4000-8000-00000000000a', '5511900000210', '2026-01-06 09:00-03');

insert into public.orders (id, tenant_id, phone, value, created_at) values
  ('5e9c0000-0000-4000-8000-0000000003e1', '5e9c0000-0000-4000-8000-00000000000a', '5511900000901', 10, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e2', '5e9c0000-0000-4000-8000-00000000000a', '5511900000202', 20, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e3', '5e9c0000-0000-4000-8000-00000000000a', '5511900000203', 30, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e4', '5e9c0000-0000-4000-8000-00000000000a', '5511900000205', 40, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e5', '5e9c0000-0000-4000-8000-00000000000a', '5511900000902', 50, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e6', '5e9c0000-0000-4000-8000-00000000000a', '5511900000903', 60, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e7', '5e9c0000-0000-4000-8000-00000000000a', '5511900000904', 70, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e8', '5e9c0000-0000-4000-8000-00000000000a', '', 80, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e9', '5e9c0000-0000-4000-8000-00000000000a', '5511900000905', 90, '2026-04-10 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003ea', '5e9c0000-0000-4000-8000-00000000000a', '5511900000906', 100, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003b1', '5e9c0000-0000-4000-8000-00000000000b', '', 110, '2026-01-06 12:00-03');

insert into public.bling_contacts (tenant_id, bling_contact_id, meta_hashes)
select x.loja::uuid, x.contato, x.hashes
  from (values
    ('5e9c0000-0000-4000-8000-00000000000a', 990000301, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'ana')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000302, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'bia'), (select hash from chk_email where nome = 'bia')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000303, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'cris')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000304, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'dani')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000305, jsonb_build_object('em', jsonb_build_array(upper((select hash from chk_email where nome = 'eva')), left((select hash from chk_email where nome = 'eva'), 63)))),
    -- "em" que não é lista: a função não quebra e o pedido não casa.
    ('5e9c0000-0000-4000-8000-00000000000a', 990000306, jsonb_build_object('em', (select hash from chk_email where nome = 'ana'))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000307, '{}'::jsonb),
    ('5e9c0000-0000-4000-8000-00000000000b', 990000307, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'fabi')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000308, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'gabi')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000309, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'hel')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000310, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'iris')))),
    ('5e9c0000-0000-4000-8000-00000000000b', 990000311, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'ana'))))
  ) as x(loja, contato, hashes);

insert into public.bling_orders (tenant_id, bling_order_id, bling_contact_id, order_id) values
  ('5e9c0000-0000-4000-8000-00000000000a', 990000401, 990000301, '5e9c0000-0000-4000-8000-0000000003e1'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000402, 990000302, '5e9c0000-0000-4000-8000-0000000003e2'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000403, 990000303, '5e9c0000-0000-4000-8000-0000000003e3'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000404, 990000304, '5e9c0000-0000-4000-8000-0000000003e4'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000405, 990000305, '5e9c0000-0000-4000-8000-0000000003e5'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000406, 990000306, '5e9c0000-0000-4000-8000-0000000003e6'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000407, 990000307, '5e9c0000-0000-4000-8000-0000000003e7'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000408, 990000308, '5e9c0000-0000-4000-8000-0000000003e8'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000409, 990000309, '5e9c0000-0000-4000-8000-0000000003e9'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000410, 990000310, '5e9c0000-0000-4000-8000-0000000003ea'),
  ('5e9c0000-0000-4000-8000-00000000000b', 990000411, 990000311, '5e9c0000-0000-4000-8000-0000000003b1');

do $$
declare
  r jsonb := public.attribution_report('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07');
  rb jsonb := public.attribution_report('5e9c0000-0000-4000-8000-00000000000b', '2026-01-05', '2026-01-07');
  v_linhas jsonb;
  g jsonb;
begin
  select jsonb_object_agg(l->>'anuncio', jsonb_build_array((l->>'pedidos')::int, (l->>'pedidos_por_email')::int, (l->>'compradores')::int))
    into v_linhas
    from jsonb_array_elements(r->'linhas') l
   where l->>'nivel' = 'anuncio' and l->>'campanha' = 'E';
  if v_linhas is distinct from '{"A1": [1, 1, 1], "A2": [1, 0, 1], "A3": [1, 0, 1], "A4": [0, 0, 0], "A5": [0, 0, 0], "A6": [1, 1, 1],
                   "A7": [0, 0, 0], "A8": [1, 1, 1], "A9": [0, 0, 0], "A11": [0, 0, 0], "A12": [1, 1, 1]}'::jsonb then
    raise exception 'FALHOU: crédito por anúncio da campanha E (pedidos, por e-mail, compradores): %', v_linhas;
  end if;
  if (select jsonb_build_array((l->>'pedidos')::int, (l->>'pedidos_por_email')::int, (l->>'vendido')::numeric)
        from jsonb_array_elements(r->'linhas') l where l->>'nivel' = 'campanha' and l->>'campanha' = 'E')
     is distinct from '[6, 4, 280]'::jsonb then
    raise exception 'FALHOU: campanha E deveria ter 6 pedidos, 4 só pelo e-mail, 280 vendidos';
  end if;
  if (r->'total'->>'pedidos')::int is distinct from 8 or (r->'total'->>'pedidos_por_email')::int is distinct from 4 then
    raise exception 'FALHOU: total de TA deveria ter 8 pedidos e 4 pelo e-mail: %', r->'total';
  end if;
  -- e5 (hash diferente), e6 ("em" não é lista), e7 (outra loja) e o pedido sem origem do bloco 2.
  if r->'fora' is distinct from '{"entradas_sem_cadastro": 0, "pedidos_sem_origem": 4, "vendido_sem_origem": 250}'::jsonb then
    raise exception 'FALHOU: fora de TA: %', r->'fora';
  end if;
  if (rb->'total'->>'pedidos')::int is distinct from 0 or (rb->'fora'->>'pedidos_sem_origem')::int is distinct from 1 then
    raise exception 'FALHOU: TB não tem cadastro e não pode receber crédito: %', rb;
  end if;

  g := public.attribution_people('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07', 'E', 'S', 'A1');
  if jsonb_array_length(g->'compradores') is distinct from 1 or g->'compradores'->0->>'casou_por' is distinct from 'email'
     or g->'compradores'->0->>'telefone' is distinct from '5511900000901' then
    raise exception 'FALHOU: gaveta de A1 (casou pelo e-mail): %', g;
  end if;
  g := public.attribution_people('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07', 'E', 'S', 'A2');
  if jsonb_array_length(g->'compradores') is distinct from 1 or g->'compradores'->0->>'casou_por' is distinct from 'telefone'
     or (g->'compradores'->0->>'pedidos')::int is distinct from 1 then
    raise exception 'FALHOU: gaveta de A2 (dois braços, um pedido, pelo telefone): %', g;
  end if;
  g := public.attribution_people('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07', 'E', 'S', 'A8');
  if jsonb_array_length(g->'compradores') is distinct from 1 or g->'compradores'->0->'telefone' is distinct from 'null'::jsonb
     or g->'compradores'->0->>'casou_por' is distinct from 'email' then
    raise exception 'FALHOU: gaveta de A8 (pedido sem telefone, pelo e-mail): %', g;
  end if;
  g := public.attribution_people('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07', 'E', 'S', 'A12');
  if jsonb_array_length(g->'compradores') is distinct from 1 or g->'sem_compra' is distinct from '[]'::jsonb then
    raise exception 'FALHOU: gaveta de A12 (entrou e comprou com outro telefone): %', g;
  end if;
  g := public.attribution_people('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07', 'E', 'S', 'A9');
  if g->'compradores' is distinct from '[]'::jsonb then
    raise exception 'FALHOU: gaveta de A9 recebeu venda pelo contato de outra loja: %', g;
  end if;
end $$;

select true as ok;

rollback;
