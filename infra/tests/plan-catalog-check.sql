-- Prova de 20261226140000_plan_catalog_pmg.sql: monta o catálogo de antes, com lojas falsas em cada situação, roda a migração
-- duas vezes e compara. Tudo entre begin e rollback. Só no banco local (usa \ir, do psql):
--   psql <banco local> -X -q -v ON_ERROR_STOP=1 -f infra/tests/plan-catalog-check.sql

begin;

update public.plans set name = 'Essencial', price_cents = 19700, stripe_price_id = 'c4_preco_p', limits = '{"contacts": 2000}' where code = 'ESSENCIAL';
update public.plans set name = 'Growth', price_cents = 29700, stripe_price_id = 'c4_preco_m', limits = '{"contacts": 10000}' where code = 'GROWTH';
update public.plans set name = 'Operação', price_cents = 49700, stripe_price_id = 'c4_preco_g', limits = '{"contacts": 100000}' where code = 'PERFORMANCE_MAX';

create temp table c4_caso (n int, code text, status text, sub text, preco text, metadata jsonb, esperado jsonb) on commit drop;
insert into c4_caso values
  (1, 'ESSENCIAL', 'active', 'c4_sub_1', 'c4_preco_p', '{"stripe_status": "active"}', '19700'),
  (2, 'GROWTH', 'trialing', 'c4_sub_2', 'c4_preco_m', '{}', '29700'),
  (3, 'PERFORMANCE_MAX', 'active', 'c4_sub_3', 'c4_preco_g', '{}', '49700'),
  -- Em cortesia: o preço guardado é o que volta a ser cobrado.
  (4, 'PERFORMANCE_MAX', 'active', 'c4_sub_4', 'c4_preco_g', '{"courtesy_until": "2099-01-01"}', '49700'),
  -- O webhook já gravou, ou gravou nulo.
  (5, 'PERFORMANCE_MAX', 'active', 'c4_sub_5', 'c4_preco_g', '{"price_cents": 39700}', '39700'),
  (6, 'GROWTH', 'active', 'c4_sub_6', 'c4_preco_m', '{"price_cents": null}', '29700'),
  -- Dada à mão, sem Stripe; e num preço que não é o do plano: não dá para saber quanto paga, fica sem.
  (7, 'GROWTH', 'active', null, null, '{"manual_grant": {"reason": "teste"}}', null),
  (8, 'GROWTH', 'active', 'c4_sub_8', 'c4_preco_antigo', '{}', null),
  (9, 'ESSENCIAL', 'canceled', 'c4_sub_9', 'c4_preco_p', '{}', '19700'),
  -- G dado à mão por cima de uma assinatura do M: paga o M.
  (0, 'PERFORMANCE_MAX', 'active', 'c4_sub_0', 'c4_preco_m', '{"plan_code": "GROWTH", "manual_grant": {"reason": "teste"}}', '29700');

insert into public.organizations (id, name, slug)
  select ('91c40000-0000-4000-8000-00000000000' || n)::uuid, 'Loja Exemplo C4 ' || n, 'loja-exemplo-c4-' || n from c4_caso;
insert into public.subscriptions (tenant_id, plan_id, status, stripe_subscription_id, stripe_price_id, metadata)
  select ('91c40000-0000-4000-8000-00000000000' || c.n)::uuid, p.id, c.status::public.subscription_status, c.sub, c.preco, c.metadata
    from c4_caso c join public.plans p on p.code = c.code;

create temp table c4_antes on commit drop as select * from public.subscriptions;
create temp table c4_planos_antes on commit drop as select * from public.plans;

\ir ../../apps/web/supabase/migrations/20261226140000_plan_catalog_pmg.sql
create temp table c4_depois on commit drop as select tenant_id, metadata from public.subscriptions;

do $$
declare
  v_erro text;
begin
  -- Nenhuma assinatura mudou de plano, de status ou de preço no Stripe, nem perdeu nada do metadata.
  select string_agg(a.tenant_id::text, ', ') into v_erro
    from c4_antes a left join public.subscriptions d on d.id = a.id
   where (d.plan_id, d.status, d.stripe_price_id, d.stripe_subscription_id, d.current_period_end)
           is distinct from (a.plan_id, a.status, a.stripe_price_id, a.stripe_subscription_id, a.current_period_end)
      or d.metadata - 'price_cents' is distinct from a.metadata - 'price_cents';
  if v_erro is not null then raise exception 'FALHOU: a migração mexeu na assinatura de %', v_erro; end if;

  select string_agg(format('caso %s: %s', c.n, s.metadata -> 'price_cents'), '; ') into v_erro
    from c4_caso c join public.subscriptions s on s.tenant_id = ('91c40000-0000-4000-8000-00000000000' || c.n)::uuid
   where s.metadata -> 'price_cents' is distinct from c.esperado;
  if v_erro is not null then raise exception 'FALHOU: preço guardado errado: %', v_erro; end if;

  if exists (select 1 from public.plans where code = 'PERFORMANCE_MAX' and (stripe_price_id is not null or price_cents <> 69700))
     or (select array_agg(stripe_price_id order by code) from public.plans where code in ('ESSENCIAL', 'GROWTH'))
        is distinct from array['c4_preco_p', 'c4_preco_m'] then
    raise exception 'FALHOU: preço errado em plans';
  end if;

  -- Fora do pedido: o FREE inteiro, e id, sort_order e active dos outros.
  if exists (select 1 from c4_planos_antes a left join public.plans d on d.code = a.code
              where (d.id, d.sort_order, d.active) is distinct from (a.id, a.sort_order, a.active)
                 or (a.code = 'FREE' and (d.name, d.price_cents, d.limits) is distinct from (a.name, a.price_cents, a.limits))) then
    raise exception 'FALHOU: a migração mexeu no que não devia em plans';
  end if;
end $$;

-- De novo: com uma assinatura que entrou no G depois, sem preço guardado, a segunda rodada não inventa um.
insert into public.organizations (id, name, slug) values ('91c40000-0000-4000-8000-000000000010', 'Loja Exemplo C4 10', 'loja-exemplo-c4-10');
insert into public.subscriptions (tenant_id, plan_id, status, stripe_subscription_id, stripe_price_id)
  select '91c40000-0000-4000-8000-000000000010', id, 'active', 'c4_sub_10', 'c4_preco_g_novo' from public.plans where code = 'PERFORMANCE_MAX';
create temp table c4_planos_depois on commit drop as select code, name, price_cents, limits, stripe_price_id from public.plans;

\ir ../../apps/web/supabase/migrations/20261226140000_plan_catalog_pmg.sql

do $$
begin
  if exists (select 1 from c4_depois a join public.subscriptions d using (tenant_id) where d.metadata is distinct from a.metadata) then
    raise exception 'FALHOU: a segunda rodada mudou uma assinatura';
  end if;
  if ((select metadata from public.subscriptions where tenant_id = '91c40000-0000-4000-8000-000000000010') ? 'price_cents') is not false then
    raise exception 'FALHOU: a segunda rodada inventou preço';
  end if;
  if exists ((select * from c4_planos_depois) except (select code, name, price_cents, limits, stripe_price_id from public.plans)) then
    raise exception 'FALHOU: a segunda rodada mudou plans';
  end if;
end $$;

-- Banco sem as linhas: não falha.
delete from public.subscriptions;
delete from public.plans;
\ir ../../apps/web/supabase/migrations/20261226140000_plan_catalog_pmg.sql

select 'ok' as r;
rollback;
