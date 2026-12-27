-- Conferência de quanto cada grupo vendeu (20261226100000_sales_by_group.sql), nos DOIS bancos, depois de aplicar.
-- Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\sales-by-group-check.sql
--
-- O gate de drift não vê ACL nem corpo de função. Tudo o que escreve fica entre begin e rollback, em duas lojas falsas:
-- uma com a Jornada ligada e outra sem. Dado inventado.

begin;

do $$
declare
  v_f text;
begin
  foreach v_f in array array[
    'public.sales_counted(uuid, timestamptz, timestamptz)', 'public.sales_first_group(uuid, uuid[], text[], timestamptz[])',
    'public.sales_by_group(uuid, timestamptz, timestamptz)', 'public.sales_months(uuid)', 'public.sales_by_campaign(uuid)',
    'public.journey_sales_in_group(uuid, uuid[])'] loop
    if to_regprocedure(v_f) is null then
      raise exception 'FALHOU: função ausente: %', v_f;
    end if;
    if has_function_privilege('anon', v_f, 'EXECUTE') or has_function_privilege('authenticated', v_f, 'EXECUTE') then
      raise exception 'FALHOU: anon ou authenticated executa %', v_f;
    end if;
    if not has_function_privilege('service_role', v_f, 'EXECUTE') then
      raise exception 'FALHOU: service_role não executa %', v_f;
    end if;
    if (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = to_regprocedure(v_f)) is not true then
      raise exception 'FALHOU: % sem security definer com search_path vazio', v_f;
    end if;
  end loop;
end $$;

insert into public.organizations (id, tenant_id, name, slug) values
  ('5a7e0000-0000-4000-8000-0000000000d1', '5a7e0000-0000-4000-8000-0000000000d1', 'Loja Exemplo', 'check-sales-by-group-d1'),
  ('5a7e0000-0000-4000-8000-0000000000d2', '5a7e0000-0000-4000-8000-0000000000d2', 'Loja Modelo', 'check-sales-by-group-d2');
insert into public.tenant_settings (tenant_id, journey_enabled) values
  ('5a7e0000-0000-4000-8000-0000000000d1', true), ('5a7e0000-0000-4000-8000-0000000000d2', false)
  on conflict (tenant_id) do update set journey_enabled = excluded.journey_enabled;

do $$
declare
  c_jornada constant uuid := '5a7e0000-0000-4000-8000-0000000000d1';
  c_sem     constant uuid := '5a7e0000-0000-4000-8000-0000000000d2';
  -- Março de 2026 em Brasília.
  c_de  constant timestamptz := '2026-03-01 00:00-03';
  c_ate constant timestamptz := '2026-04-01 00:00-03';
  -- As leituras: todo dia às 7h até 10/03, nenhuma por duas semanas, e de novo em 25 e 26/03.
  c_ultima constant timestamptz := '2026-03-26 07:00-03';
  v_loja  uuid;
  v_pessoa uuid := gen_random_uuid();
  v_bling uuid := gen_random_uuid();
  v_campanha uuid := gen_random_uuid();
  v_veio  text;
  v_total numeric;
  v_sales int;
  v_antes numeric;
  c record;
begin
  create temp table casos (nome text, fone text, em timestamptz, grupo text, so_jornada boolean default false,
                           valor int generated always as identity) on commit drop;
  insert into casos (nome, fone, em, grupo) values
    ('já estava antes da primeira leitura',              '5511900000201', '2026-03-05 12:00-03', 'g1@g.us'),
    ('entrou depois',                                    '5511900000202', '2026-03-05 12:00-03', 'g2@g.us'),
    ('comprou antes de entrar',                          '5511900000203', '2026-03-05 12:00-03', null),
    ('está em dois grupos: o primeiro em que foi vista', '5511900000204', '2026-03-05 12:00-03', 'g2@g.us'),
    ('dois grupos na mesma data: o menor id',            '5511900000205', '2026-03-05 12:00-03', 'g1@g.us'),
    ('entrou por um, já aparecia em outro depois',       '5511900000206', '2026-03-05 12:00-03', 'g2@g.us'),
    ('saiu e comprou depois',                            '5511900000207', '2026-03-05 12:00-03', null),
    ('comprou entre a última leitura e a seguinte',      '5511900000208', '2026-03-04 15:00-03', 'g1@g.us'),
    ('saiu do primeiro grupo e ficou no segundo',        '5511900000209', '2026-03-05 12:00-03', 'g2@g.us'),
    ('semanas sem leitura',                              '5511900000210', '2026-03-20 12:00-03', 'g1@g.us'),
    ('depois das semanas sem leitura, já não estava',    '5511900000211', '2026-03-25 12:00-03', null),
    ('é da equipe: admin de outro grupo',                '5511900000212', '2026-03-05 12:00-03', null),
    ('número conectado na Girumo',                       '5511900000213', '2026-03-05 12:00-03', null),
    -- Onze dígitos, como um celular daqui: a chave dele é a de uma pessoa do DDD 15.
    ('de outro país',                                    '15550000214',   '2026-03-05 12:00-03', null),
    ('grupo que a loja não administra',                  '5511900000215', '2026-03-05 12:00-03', null),
    ('grupo que saiu da lista da loja',                  '5511900000216', '2026-03-05 12:00-03', 'g8@g.us'),
    ('o outro número leu os grupos dele mais tarde',     '5511900000217', '2026-03-26 12:00-03', 'g1@g.us'),
    ('leitura que trouxe só o número da loja',           '5511900000220', '2026-03-26 12:00-03', 'g5@g.us'),
    ('já era membro de grupo que saiu da lista da loja', '5511900000224', '2026-03-05 12:00-03', 'g9@g.us'),
    ('sem o nono dígito na venda',                       '551100000218',  '2026-03-05 12:00-03', 'g1@g.us'),
    ('sem telefone',                                     '',              '2026-03-05 12:00-03', null),
    ('não está em grupo nenhum',                         '5511900000219', '2026-03-05 12:00-03', null),
    ('às 23h30 do dia 31 em Brasília',                   '5511900000201', '2026-03-31 23:30-03', 'g1@g.us');
  insert into casos (nome, fone, em, grupo, so_jornada) values
    ('telefone de duas pessoas',                         '5511900000221', '2026-03-05 12:00-03', null, true),
    ('número da loja nos ajustes',                       '5511900000222', '2026-03-05 12:00-03', null, true),
    ('pediu para ser esquecida',                         '5511900000223', '2026-03-05 12:00-03', null, true);

  foreach v_loja in array array[c_jornada, c_sem] loop
    insert into public.groups (tenant_id, whatsapp_group_id, name, is_admin) values
      (v_loja, 'g1@g.us', 'Grupo Exemplo', true), (v_loja, 'g2@g.us', 'Grupo Dois', true),
      (v_loja, 'g3@g.us', 'Grupo de fora', false), (v_loja, 'g4@g.us', 'Grupo do outro número', true),
      (v_loja, 'g5@g.us', 'Grupo Cinco', true);
    -- Quem marca as horas de leitura: uma pessoa que saiu em cada dia, sem telefone.
    insert into public.group_participants (tenant_id, whatsapp_group_id, participant_lid, phone, first_seen_at, last_seen_at)
      select v_loja, 'g1@g.us', 'relogio-' || d::date, null, '2026-02-01'::timestamptz, d
        from (select generate_series('2026-03-01 07:00-03'::timestamptz, '2026-03-10 07:00-03', '1 day') as d
              union all values ('2026-03-25 07:00-03'::timestamptz), (c_ultima)) x
      union all select v_loja, 'g2@g.us', 'relogio', null, '2026-02-01'::timestamptz, c_ultima
      union all select v_loja, 'g3@g.us', 'relogio', null, '2026-02-01'::timestamptz, c_ultima
      union all select v_loja, 'g4@g.us', 'relogio', null, '2026-02-01'::timestamptz, c_ultima + interval '2 hours';
    insert into public.group_participants (tenant_id, whatsapp_group_id, participant_lid, phone, is_admin, first_seen_at, last_seen_at) values
      (v_loja, 'g1@g.us', 'l201', '5511900000201@s.whatsapp.net', false, '2026-02-01', c_ultima),
      (v_loja, 'g1@g.us', 'l203', '5511900000203', false, '2026-03-06 07:00-03', c_ultima),
      (v_loja, 'g1@g.us', 'l204', '5511900000204', false, '2026-02-10', c_ultima),
      (v_loja, 'g2@g.us', 'l204', '5511900000204', false, '2026-02-01', c_ultima),
      (v_loja, 'g2@g.us', 'l205', '5511900000205', false, '2026-02-01', c_ultima),
      (v_loja, 'g1@g.us', 'l205', '5511900000205', false, '2026-02-01', c_ultima),
      (v_loja, 'g1@g.us', 'l206', '5511900000206', false, '2026-03-04 07:00-03', c_ultima),
      (v_loja, 'g1@g.us', 'l207', '5511900000207', false, '2026-02-01', '2026-03-03 07:00-03'),
      (v_loja, 'g1@g.us', 'l208', '5511900000208', false, '2026-02-01', '2026-03-04 07:00-03'),
      (v_loja, 'g1@g.us', 'l209', '5511900000209', false, '2026-02-01', '2026-03-02 07:00-03'),
      (v_loja, 'g2@g.us', 'l209', '5511900000209', false, '2026-02-20', c_ultima),
      (v_loja, 'g1@g.us', 'l210', '5511900000210', false, '2026-02-01', '2026-03-10 07:00-03'),
      (v_loja, 'g1@g.us', 'l211', '5511900000211', false, '2026-02-01', '2026-03-10 07:00-03'),
      (v_loja, 'g1@g.us', 'l212', '5511900000212', false, '2026-02-01', c_ultima),
      (v_loja, 'g2@g.us', 'l212', '5511900000212', true, '2026-02-01', c_ultima),
      (v_loja, 'g1@g.us', 'l213', '5511900000213', false, '2026-02-01', c_ultima),
      (v_loja, 'g1@g.us', 'l214', '15550000214', false, '2026-02-01', c_ultima),
      (v_loja, 'g3@g.us', 'l215', '5511900000215', false, '2026-02-01', c_ultima),
      (v_loja, 'g1@g.us', 'l217', '5511900000217', false, '2026-02-01', c_ultima),
      (v_loja, 'g1@g.us', 'l218', '5511900000218', false, '2026-02-01', c_ultima),
      -- A leitura de 26/03 deste grupo só trouxe o número da loja.
      (v_loja, 'g5@g.us', 'l220', '5511900000220', false, '2026-02-01', '2026-03-25 07:00-03'),
      (v_loja, 'g5@g.us', 'l213', '5511900000213', true, '2026-02-01', c_ultima),
      (v_loja, 'g9@g.us', 'l224', '5511900000224', false, '2026-02-01', c_ultima),
      (v_loja, 'g1@g.us', 'l221', '5511900000221', false, '2026-02-01', c_ultima),
      (v_loja, 'g1@g.us', 'l222', '5511900000222', false, '2026-02-01', c_ultima),
      (v_loja, 'g1@g.us', 'l223', '5511900000223', false, '2026-02-01', c_ultima);
    insert into public.leads (tenant_id, phone, source_group_id, source_group_name, entered_at) values
      (v_loja, '5511900000202', 'g2@g.us', 'Nome antigo do Grupo Dois', '2026-03-03 10:00-03'),
      (v_loja, '5511900000206', 'g2@g.us', 'Nome antigo do Grupo Dois', '2026-03-02 10:00-03'),
      (v_loja, '5511900000212', 'g2@g.us', 'Nome antigo do Grupo Dois', '2026-03-02 10:00-03'),
      (v_loja, '5511900000215', 'g3@g.us', 'Grupo de fora', '2026-03-02 10:00-03'),
      (v_loja, '5511900000216', 'g8@g.us', 'Grupo que saiu', '2026-03-02 10:00-03'),
      -- Contato sem grupo de origem (a vendedora anotou) não diz nada.
      (v_loja, '5511900000219', null, null, '2026-03-02 10:00-03');
    insert into public.instances (tenant_id, name, phone) values (v_loja, 'v1', '5511900000213');
    insert into public.orders (tenant_id, phone, value, created_at, group_name)
      select v_loja, fone, valor, em, 'nome copiado do contato' from casos where not so_jornada or v_loja = c_jornada;
    -- Meia-noite e dez do dia 1: já é abril.
    insert into public.orders (tenant_id, phone, value, created_at) values (v_loja, '5511900000201', 5000, '2026-04-01 00:10-03');
  end loop;
  -- O mesmo telefone em outra loja: o grupo dela não faz a compra desta.
  insert into public.group_participants (tenant_id, whatsapp_group_id, participant_lid, phone, first_seen_at, last_seen_at)
    values (c_sem, 'g4@g.us', 'l230', '5511900000230', '2026-02-01', c_ultima + interval '2 hours');
  insert into public.orders (tenant_id, phone, value, created_at) values (c_jornada, '5511900000230', 700, '2026-03-05 12:00-03');

  -- A Jornada já juntou quase tudo; a última venda sem telefone repetido ainda não chegou lá.
  insert into public.journey_sales (tenant_id, order_id, status, sold_at, value, phone_key, forgotten_at)
    select o.tenant_id, o.id, 'paga', o.created_at, o.value, case when o.phone <> '5511900000223' then public.phone_key(o.phone) end,
           case when o.phone = '5511900000223' then now() end
      from public.orders o where o.tenant_id = c_jornada and o.phone <> '5511900000204';
  insert into public.journey_sites (tenant_id, site_key, own_keys) values (c_jornada, 'gs_5a7e00000000000d', array[public.phone_key('5511900000222')])
    on conflict (tenant_id) do update set own_keys = excluded.own_keys;
  insert into public.journey_people (id, tenant_id) values (v_pessoa, c_jornada);
  insert into public.journey_keys (tenant_id, kind, value, person_id, shared, source)
    values (c_jornada, 'telefone', public.phone_key('5511900000221'), v_pessoa, true, 'cadastro');

  -- Caso a caso: cada venda sozinha no período dela, pela regra que as duas telas usam.
  foreach v_loja in array array[c_jornada, c_sem] loop
    for c in select x.*, o.id as pedido from casos x join public.orders o on o.tenant_id = v_loja and o.value = x.valor loop
      v_veio := (select f.whatsapp_group_id
                   from public.sales_counted(v_loja, c_de, c_ate) s
                   cross join lateral public.sales_first_group(v_loja, array[s.id], array[s.phone_key], array[s.sold_at]) f
                  where s.id = c.pedido);
      if v_veio is distinct from c.grupo then
        raise exception 'FALHOU: % (loja %): veio %, esperado %', c.nome, v_loja, v_veio, c.grupo;
      end if;
      -- O crédito da Jornada diz o mesmo.
      if (v_loja = c_jornada and exists (select 1 from public.journey_sales s where s.order_id = c.pedido)
         and (select public.journey_sales_in_group(c_jornada, array[s.id]) = array[s.id] from public.journey_sales s where s.order_id = c.pedido)
             <> (c.grupo is not null)) is not false then
        raise exception 'FALHOU: crédito e tela discordam: %', c.nome;
      end if;
    end loop;

    -- A soma fecha com o total de março, grupo por grupo.
    select sum(value), count(*) into v_antes, v_sales from public.orders where tenant_id = v_loja and created_at >= c_de and created_at < c_ate;
    if (select row(sum(g.total), sum(g.sales)) from public.sales_by_group(v_loja, c_de, c_ate) g) is distinct from row(v_antes, v_sales::bigint) then
      raise exception 'FALHOU: a soma não fecha com o total (loja %)', v_loja;
    end if;
    for c in select x.grupo, sum(x.valor)::numeric as total, count(*)::int as sales from casos x
              where x.grupo is not null group by x.grupo loop
      if not exists (select 1 from public.sales_by_group(v_loja, c_de, c_ate) g
                      where g.whatsapp_group_id = c.grupo and g.total = c.total and g.sales = c.sales) then
        raise exception 'FALHOU: total do grupo % (loja %)', c.grupo, v_loja;
      end if;
    end loop;
    if (select array_agg(g.group_name order by g.whatsapp_group_id) from public.sales_by_group(v_loja, c_de, c_ate) g where g.whatsapp_group_id is not null)
       is distinct from array['Grupo Exemplo', 'Grupo Dois', 'Grupo Cinco', 'Grupo que saiu', null] then
      raise exception 'FALHOU: nome do grupo (loja %)', v_loja;
    end if;
    -- Quem comprou duas vezes é uma compradora só.
    if (select g.sales - g.buyers from public.sales_by_group(v_loja, c_de, c_ate) g where g.whatsapp_group_id = 'g1@g.us') is distinct from 1 then
      raise exception 'FALHOU: compradoras (loja %)', v_loja;
    end if;
    if (public.sales_months(v_loja) <> array['2026-04', '2026-03']) is not false then
      raise exception 'FALHOU: meses com venda: %', public.sales_months(v_loja);
    end if;
  end loop;

  -- Bling e Yampi: o pedido que está nos dois lados é uma linha só, e soma uma vez.
  select sum(g.total) into v_antes from public.sales_by_group(c_jornada, c_de, c_ate) g;
  insert into public.orders (id, tenant_id, phone, value, created_at, source)
    values (v_bling, c_jornada, '5511900000201', 1000, '2026-03-06 12:00-03', 'bling');
  insert into public.journey_sales (tenant_id, order_id, bling_order_id, yampi_order_id, status, yampi_status, sold_at, value, phone_key)
    values (c_jornada, v_bling, 9001, 'y-9001', 'paga', 'paga', '2026-03-06 12:00-03', 1000, public.phone_key('5511900000201'));
  if ((select sum(g.total) from public.sales_by_group(c_jornada, c_de, c_ate) g) <> v_antes + 1000) is not false then
    raise exception 'FALHOU: venda no Bling e na Yampi contou duas vezes';
  end if;
  -- Só na Yampi: conta a paga. Cancelada, em aberto, e venda apagada em Vendas (sem id nenhum), não.
  insert into public.journey_sales (tenant_id, yampi_order_id, status, yampi_status, sold_at, value, phone_key) values
    (c_jornada, 'y-1', 'paga', 'paga', '2026-03-06 12:00-03', 2000, public.phone_key('5511900000201')),
    (c_jornada, 'y-2', 'cancelada', 'cancelada', '2026-03-06 12:00-03', 4000, public.phone_key('5511900000201')),
    (c_jornada, 'y-3', 'aberta', 'aberta', '2026-03-06 12:00-03', 8000, public.phone_key('5511900000201')),
    (c_jornada, null, 'paga', null, '2026-03-06 12:00-03', 16000, public.phone_key('5511900000201'));
  if ((select sum(g.total) from public.sales_by_group(c_jornada, c_de, c_ate) g) <> v_antes + 3000) is not false then
    raise exception 'FALHOU: venda só da Yampi';
  end if;
  -- Com o Bling ativo, a venda da Yampi espera chegar por ele.
  insert into public.bling_connections (tenant_id, status) values (c_jornada, 'ativa');
  if ((select sum(g.total) from public.sales_by_group(c_jornada, c_de, c_ate) g) <> v_antes + 1000) is not false then
    raise exception 'FALHOU: com o Bling ativo, a venda só da Yampi contou';
  end if;
  delete from public.bling_connections where tenant_id = c_jornada;
  -- Com a Jornada desligada, só orders.
  update public.tenant_settings set journey_enabled = false where tenant_id = c_jornada;
  if ((select sum(g.total) from public.sales_by_group(c_jornada, c_de, c_ate) g) <> v_antes + 1000) is not false then
    raise exception 'FALHOU: Jornada desligada somou venda da Yampi';
  end if;

  -- "Vendas desde o início" e por campanha: passa das 1.000 linhas, e a outra loja não entra.
  insert into public.campaigns (id, tenant_id, name) values (v_campanha, c_sem, 'Campanha Exemplo');
  select sum(value) into v_antes from public.orders where tenant_id = c_sem;
  insert into public.orders (tenant_id, phone, value, campaign_id, created_at)
    select c_sem, '', 1, v_campanha, '2026-05-10 12:00-03' from generate_series(1, 1200);
  if ((select row(x.total, x.sales) from public.sales_by_campaign(c_sem) x where x.campaign_id = v_campanha) is distinct from row(1200::numeric, 1200)
     or (select sum(x.total) from public.sales_by_campaign(c_sem) x) <> v_antes + 1200) is not false then
    raise exception 'FALHOU: soma por campanha';
  end if;
  if exists (select 1 from public.sales_by_group(c_sem, '2027-01-01', '2027-02-01')) then
    raise exception 'FALHOU: mês sem venda devolveu linha';
  end if;
end $$;

rollback;

select 'ok' as r;
