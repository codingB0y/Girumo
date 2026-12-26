-- 2026-12-26 — Planos P, M e G no banco. Contrato 6 de docs/superpowers/specs/2026-12-26-planos-p-m-g-design.md.
--
-- Quem já assina paga o mesmo: primeiro guarda o preço de hoje em cada assinatura do Stripe que ainda não tem um, e só
-- então troca nome, preço e limites das três linhas de `plans`. Os limites só sobem. O FREE, o `code`, o `sort_order` e o
-- `id` não mudam. O preço é o do dono do `stripe_price_id`, e não o de `plan_id`: plano dado à mão troca o segundo por cima de
-- uma assinatura que segue cobrando a dela. O G fica sem `stripe_price_id`: não se assina sozinho.
--
-- Idempotente: os preços da primeira parte são os de antes, escritos aqui e nunca lidos da linha, então rodar de novo não
-- grava o preço novo em assinatura antiga. Banco sem as linhas não falha. Prova: infra/tests/plan-catalog-check.sql.
-- Os valores da segunda parte são os de apps/web/src/lib/billing/plan-catalog.ts (plan-catalog-banco.test.ts compara).

update public.subscriptions as s
   set metadata = coalesce(s.metadata, '{}'::jsonb) || jsonb_build_object('price_cents', antes.price_cents)
  from public.plans as p
  join (values
    ('ESSENCIAL', 19700),
    ('GROWTH', 29700),
    ('PERFORMANCE_MAX', 49700)
  ) as antes (code, price_cents) on antes.code = p.code
 where s.stripe_price_id = p.stripe_price_id
   and s.stripe_subscription_id is not null
   and coalesce(jsonb_typeof(s.metadata -> 'price_cents'), 'null') = 'null';

update public.plans as p
   set name = novo.name,
       price_cents = novo.price_cents,
       limits = novo.limits,
       stripe_price_id = case when p.code = 'PERFORMANCE_MAX' then null else p.stripe_price_id end
  from (values
    ('ESSENCIAL', 'P · Grupos', 19700,
     '{"funnels": -1, "contacts": -1, "campaigns": -1, "uploads_mb": 5120, "team_members": 3, "whatsapp_instances": 1}'::jsonb),
    ('GROWTH', 'M · Grupos e anúncio', 29700,
     '{"funnels": -1, "contacts": -1, "campaigns": -1, "uploads_mb": 20480, "team_members": 10, "whatsapp_instances": 2}'::jsonb),
    ('PERFORMANCE_MAX', 'G · Tudo montado', 69700,
     '{"funnels": -1, "contacts": -1, "campaigns": -1, "uploads_mb": 51200, "team_members": 50, "whatsapp_instances": 2}'::jsonb)
  ) as novo (code, name, price_cents, limits)
 where p.code = novo.code;
