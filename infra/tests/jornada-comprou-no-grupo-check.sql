-- Conferência de quem comprou estando num grupo da loja (20261225290000_jornada_comprou_no_grupo.sql), nos DOIS bancos,
-- depois de aplicar. Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-comprou-no-grupo-check.sql
--
-- O gate de drift não vê ACL. Tudo o que escreve fica entre begin e rollback, em duas lojas falsas. Dado inventado.

begin;

do $$
declare
  c_f constant text := 'public.journey_sales_in_group(uuid, uuid[])';
begin
  if to_regprocedure(c_f) is null then
    raise exception 'FALHOU: função ausente';
  end if;
  if has_function_privilege('anon', c_f, 'EXECUTE') or has_function_privilege('authenticated', c_f, 'EXECUTE') then
    raise exception 'FALHOU: anon ou authenticated executa';
  end if;
  if not has_function_privilege('service_role', c_f, 'EXECUTE') then
    raise exception 'FALHOU: service_role não executa';
  end if;
  if (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = to_regprocedure(c_f)) is not true then
    raise exception 'FALHOU: sem security definer com search_path vazio';
  end if;
end $$;

insert into public.organizations (id, tenant_id, name, slug) values
  ('5a7e0000-0000-4000-8000-0000000000c1', '5a7e0000-0000-4000-8000-0000000000c1', 'Loja Exemplo', 'check-comprou-no-grupo-c1'),
  ('5a7e0000-0000-4000-8000-0000000000c2', '5a7e0000-0000-4000-8000-0000000000c2', 'Loja Modelo', 'check-comprou-no-grupo-c2');

do $$
declare
  c_loja constant uuid := '5a7e0000-0000-4000-8000-0000000000c1';
  c_outra constant uuid := '5a7e0000-0000-4000-8000-0000000000c2';
  -- A compra de todo caso, ao meio-dia, e a última leitura do grupo, uma semana depois.
  c_compra constant timestamptz := '2026-03-10 12:00:00-03';
  c_leitura constant timestamptz := '2026-03-17 04:00:00-03';
  v_pessoa uuid := gen_random_uuid();
  c record;
  v_todas uuid[];
  v_veio uuid[];
begin
  insert into public.groups (tenant_id, whatsapp_group_id, name, is_admin) values
    (c_loja, 'g1@g.us', 'Grupo Exemplo', true), (c_loja, 'g2@g.us', 'Grupo Dois', true),
    (c_loja, 'g3@g.us', 'Grupo que a loja não administra', false), (c_outra, 'g4@g.us', 'Grupo da outra loja', true),
    -- As duas lojas administram o mesmo grupo: cada uma tem a própria leitura dele.
    (c_outra, 'g1@g.us', 'Grupo Exemplo', true);
  -- Quem marca a hora da última leitura de cada grupo.
  insert into public.group_participants (tenant_id, whatsapp_group_id, participant_lid, phone, first_seen_at, last_seen_at) values
    (c_loja, 'g1@g.us', 'relogio', null, '2026-01-01', c_leitura), (c_loja, 'g2@g.us', 'relogio', null, '2026-01-01', c_leitura),
    (c_loja, 'g3@g.us', 'relogio', null, '2026-01-01', c_leitura), (c_outra, 'g4@g.us', 'relogio', null, '2026-01-01', c_leitura);

  create temp table casos (nome text, fone text, grupo text, visto timestamptz, ultimo timestamptz, admin boolean, conta boolean,
                           loja uuid default '5a7e0000-0000-4000-8000-0000000000c1', venda uuid default gen_random_uuid()) on commit drop;
  insert into casos (nome, fone, grupo, visto, ultimo, admin, conta) values
    ('continua no grupo',                    '5511900000101',                'g1@g.us', '2026-02-01', c_leitura, false, true),
    ('telefone no formato do WhatsApp',      '551190000102@s.whatsapp.net',  'g1@g.us', '2026-02-01', c_leitura, false, true),
    ('saiu depois de comprar',               '5511900000103',                'g1@g.us', '2026-02-01', c_compra + interval '1 day', false, true),
    ('saiu, com a leitura da véspera',       '5511900000104',                'g1@g.us', '2026-02-01', c_compra - interval '1 day', false, true),
    ('saiu antes de comprar',                '5511900000105',                'g1@g.us', '2026-02-01', c_compra - interval '3 days', false, false),
    ('só entrou depois de comprar',          '5511900000106',                'g1@g.us', c_compra + interval '1 minute', c_leitura, false, false),
    ('é da equipe',                          '5511900000107',                'g1@g.us', '2026-02-01', c_leitura, true, false),
    ('grupo que a loja não administra',      '5511900000108',                'g3@g.us', '2026-02-01', c_leitura, false, false),
    ('número da própria loja',               '5511900000109',                'g1@g.us', '2026-02-01', c_leitura, false, false),
    ('número conectado na Girumo',           '5511900000110',                'g1@g.us', '2026-02-01', c_leitura, false, false),
    ('telefone de mais de uma pessoa',       '5511900000111',                'g1@g.us', '2026-02-01', c_leitura, false, false),
    -- Onze dígitos, como um celular daqui: a chave dele é a de uma pessoa do DDD 15.
    ('de outro país',                        '15550000112',                  'g1@g.us', '2026-02-01', c_leitura, false, false),
    ('pediu para ser esquecida',             '5511900000113',                'g1@g.us', '2026-02-01', c_leitura, false, false);
  insert into public.group_participants (tenant_id, whatsapp_group_id, participant_lid, phone, is_admin, first_seen_at, last_seen_at)
    select loja, grupo, 'lid-' || fone, fone, admin, visto, ultimo from casos;
  -- Admin de um grupo é da equipe também onde não é admin; quem saiu de um e ficou no outro continua contando.
  insert into casos (nome, fone, conta) values ('admin do outro grupo', '5511900000114', false), ('ficou no outro grupo', '5511900000115', true),
                                               ('não está em grupo nenhum', '5511900000116', false);
  insert into public.group_participants (tenant_id, whatsapp_group_id, participant_lid, phone, is_admin, first_seen_at, last_seen_at) values
    (c_loja, 'g1@g.us', 'lid-114', '5511900000114', false, '2026-02-01', c_leitura),
    (c_loja, 'g2@g.us', 'lid-114', '5511900000114', true, '2026-02-01', c_leitura),
    (c_loja, 'g1@g.us', 'lid-115', '5511900000115', false, '2026-01-05', '2026-01-20'),
    (c_loja, 'g2@g.us', 'lid-115', '5511900000115', false, '2026-02-01', c_leitura);
  -- A outra loja: o mesmo telefone no grupo dela não faz a compra desta.
  insert into casos (nome, fone, conta) values ('só no grupo da outra loja', '5511900000117', false),
                                               ('no mesmo grupo, só na leitura da outra loja', '5511900000118', false);
  insert into public.group_participants (tenant_id, whatsapp_group_id, participant_lid, phone, first_seen_at, last_seen_at) values
    (c_outra, 'g4@g.us', 'lid-117', '5511900000117', '2026-02-01', c_leitura),
    (c_outra, 'g1@g.us', 'lid-118', '5511900000118', '2026-02-01', c_leitura);

  insert into public.journey_sales (id, tenant_id, bling_order_id, status, sold_at, value, phone_key, forgotten_at)
    select venda, loja, row_number() over (order by fone), 'paga', c_compra, 100,
           public.phone_key(fone), case when nome = 'pediu para ser esquecida' then now() end
      from casos;
  -- O que a função usa para os cortes de número.
  insert into public.journey_sites (tenant_id, site_key, own_keys) values (c_loja, 'gs_5a7e00000000000c', array[public.phone_key('5511900000109')])
    on conflict (tenant_id) do update set own_keys = excluded.own_keys;
  insert into public.instances (tenant_id, name, phone) values (c_loja, 'v5', '5511900000110');
  insert into public.journey_people (id, tenant_id) values (v_pessoa, c_loja);
  insert into public.journey_keys (tenant_id, kind, value, person_id, shared, source)
    values (c_loja, 'telefone', public.phone_key('5511900000111'), v_pessoa, true, 'cadastro');

  v_todas := array(select venda from casos);
  v_veio := public.journey_sales_in_group(c_loja, v_todas);
  for c in select * from casos loop
    if ((c.venda = any (v_veio)) <> c.conta) is not false then
      raise exception 'FALHOU: % (veio %)', c.nome, c.venda = any (v_veio);
    end if;
  end loop;

  -- Só as pedidas, e nada para a loja que não é a dona da venda.
  if array_length(public.journey_sales_in_group(c_loja, (select array_agg(venda) from casos where fone = '5511900000101')), 1) is distinct from 1 then
    raise exception 'FALHOU: devolveu venda que não foi pedida';
  end if;
  if public.journey_sales_in_group(c_outra, v_todas) is distinct from '{}'::uuid[] or public.journey_sales_in_group(c_loja, '{}') is distinct from '{}'::uuid[] then
    raise exception 'FALHOU: outra loja, ou nenhuma venda pedida';
  end if;
end $$;

rollback;

select 'ok' as r;
