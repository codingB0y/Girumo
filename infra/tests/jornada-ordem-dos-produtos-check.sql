-- Conferência da ordem e dos textos da vitrine gravados separados (20261225240000_jornada_ordem_dos_produtos.sql), nos
-- DOIS bancos, depois de aplicar. Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\jornada-ordem-dos-produtos-check.sql
--
-- O gate de drift não vê ACL. Tudo o que escreve fica entre begin e rollback, em duas lojas falsas. Sem erro, a última
-- linha traz `r`. Dado inventado.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('5a7e0000-0000-4000-8000-0000000000a1', '5a7e0000-0000-4000-8000-0000000000a1', 'Loja Exemplo', 'check-ordem-a1'),
  ('5a7e0000-0000-4000-8000-0000000000a2', '5a7e0000-0000-4000-8000-0000000000a2', 'Loja Modelo', 'check-ordem-a2');

insert into public.store_products (tenant_id, sku_id, product_id, name, slug, price, showcase)
select t.id, s.sku, 1, 'Conjunto Exemplo', 'conjunto-exemplo', 10,
       '{"resumo":"antigo","selo":null,"ordem":5,"visivel":false,"noKit":["1 blusa"],"idades":null,"video":null}'::jsonb
  from (values ('5a7e0000-0000-4000-8000-0000000000a1'::uuid), ('5a7e0000-0000-4000-8000-0000000000a2'::uuid)) t(id),
       (values (101), (102), (103)) s(sku);

-- ACL: só o servidor executa.
do $$
declare
  v_f text;
begin
  foreach v_f in array array[
    'public.journey_product_order(uuid, jsonb)', 'public.journey_product_showcase(uuid, bigint, jsonb)'
  ] loop
    if to_regprocedure(v_f) is null then
      raise exception 'FALHOU: função % ausente', v_f;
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

do $$
declare
  c_loja constant uuid := '5a7e0000-0000-4000-8000-0000000000a1';
  c_outra constant uuid := '5a7e0000-0000-4000-8000-0000000000a2';
  c_antes constant jsonb := '{"resumo":"antigo","selo":null,"ordem":5,"visivel":false,"noKit":["1 blusa"],"idades":null,"video":null}';
  -- O que a aba do texto manda: a vitrine sem `ordem`.
  c_texto constant jsonb := '{"resumo":"novo","selo":"Novo","visivel":true,"noKit":[],"idades":null,"video":null}';
  v_salvos text[];
  v_ficou jsonb;
begin
  -- Ordem: só a chave `ordem`, só na loja pedida; SKU de fora não volta na lista.
  v_salvos := public.journey_product_order(c_loja, '[{"sku":"101","ordem":10},{"sku":"102","ordem":20},{"sku":"999","ordem":30}]');
  if (select array_agg(x order by x) from unnest(v_salvos) x) is distinct from array['101', '102'] then
    raise exception 'FALHOU: gravados %', v_salvos;
  end if;
  if ((select showcase from public.store_products where tenant_id = c_loja and sku_id = 101) <> c_antes || '{"ordem":10}') is not false then
    raise exception 'FALHOU: a ordem mexeu em outra chave';
  end if;
  if ((select showcase from public.store_products where tenant_id = c_loja and sku_id = 103) <> c_antes) is not false then
    raise exception 'FALHOU: SKU fora do pedido mudou';
  end if;
  if exists (select 1 from public.store_products where tenant_id = c_outra and showcase is distinct from c_antes) then
    raise exception 'FALHOU: a ordem mudou outra loja';
  end if;

  -- Duas abas, ordem primeiro (101, já com ordem 10) e depois o texto: os dois ficam.
  v_ficou := public.journey_product_showcase(c_loja, 101, c_texto);
  if v_ficou is distinct from c_texto || '{"ordem":10}' then
    raise exception 'FALHOU: o texto apagou a ordem: %', v_ficou;
  end if;

  -- Duas abas, texto primeiro (103) e depois a ordem: os dois ficam.
  perform public.journey_product_showcase(c_loja, 103, c_texto);
  perform public.journey_product_order(c_loja, '[{"sku":"103","ordem":40}]');
  if ((select showcase from public.store_products where tenant_id = c_loja and sku_id = 103) <> c_texto || '{"ordem":40}') is not false then
    raise exception 'FALHOU: a ordem apagou o texto';
  end if;

  if public.journey_product_showcase(c_loja, 999, c_texto) is not null then
    raise exception 'FALHOU: SKU de fora devolveu vitrine';
  end if;
  if exists (select 1 from public.store_products where tenant_id = c_outra and showcase is distinct from c_antes) then
    raise exception 'FALHOU: o texto mudou outra loja';
  end if;

  -- Sem ordem no banco continua sem (null), não some a chave.
  update public.store_products set showcase = '{}' where tenant_id = c_loja and sku_id = 102;
  if public.journey_product_showcase(c_loja, 102, c_texto) is distinct from c_texto || '{"ordem":null}' then
    raise exception 'FALHOU: SKU sem ordem';
  end if;
end $$;

select 'jornada-ordem-dos-produtos ok' as r;

rollback;
