# Montagem do G · PR A

## Contrato
- `GET /api/billing/montagem` (dona e admin da loja): `{ montagem: null | { venceEm, itens? } }`. `?lista=1` traz os nove itens, cada um `pronto`, `falta` ou `sem_leitura`.
- `GET | POST | DELETE /api/admin/tenants/[id]/montagem` (admin da plataforma): ver, abrir (repetir completa, sem mudar o prazo) e encerrar.
- `setup_orders`: uma aberta por loja. `closed_at` sem `settled_at` = fechou e ainda não voltou ao que era; o cron `encerramentos` termina.

## Passagem
- Com montagem aberta, `applyPlan` liga o G, seja qual for o plano pedido. Quem precisa desfazer usa `closeSetup` (`lib/billing/setup-order.ts`), nunca `applyPlan(null)`.
- `POST /api/admin/tenants/[id]/plan` responde 409 com montagem aberta.
- Teste que chama `applyPlan` com banco falso precisa da tabela `setup_orders`.

# O ok do G · PR B

## Contrato
- `POST /api/billing/montagem`, só a dona: `{ etapa: "ver" }` devolve `{ jeito, hojeCents, porMesCents, vistoEm }`, ou `{ jeito: "paga" }`. `{ etapa: "ok", hojeCents, vistoEm }` devolve `{ url }` (página de pagamento) ou `{ paga: true }`.
- O preço do G é achado por `lookup_key` `girumo_g_mensal`, e o id fica em `plans.stripe_price_id`. Mudou o preço no catálogo? A chave precisa apontar para um preço novo no Stripe, senão o ok para e avisa o admin.

## Passagem
- Plano com `stripe_price_id` não é o mesmo que plano à venda: o G tem preço e não abre checkout comum (`fechadoComAGente`).
- Quem fecha a montagem como `paga` é o webhook (`lib/billing/setup-paga.ts`).
- Teste de cobrança importa `test/sem-rede.ts` antes do módulo testado.
