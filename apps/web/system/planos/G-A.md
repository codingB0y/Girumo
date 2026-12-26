# Montagem do G · PR A

## Contrato
- `GET /api/billing/montagem` (dona e admin da loja): `{ montagem: null | { venceEm, itens? } }`. `?lista=1` traz os nove itens, cada um `pronto`, `falta` ou `sem_leitura`.
- `GET | POST | DELETE /api/admin/tenants/[id]/montagem` (admin da plataforma): ver, abrir (repetir completa, sem mudar o prazo) e encerrar.
- `setup_orders`: uma aberta por loja. `closed_at` sem `settled_at` = fechou e ainda não voltou ao que era; o cron `encerramentos` termina.

## Passagem
- Com montagem aberta, `applyPlan` liga o G, seja qual for o plano pedido. Quem precisa desfazer usa `closeSetup` (`lib/billing/setup-order.ts`), nunca `applyPlan(null)`.
- `POST /api/admin/tenants/[id]/plan` responde 409 com montagem aberta.
- Teste que chama `applyPlan` com banco falso precisa da tabela `setup_orders`.
