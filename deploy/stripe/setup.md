# HUBFLOW Stripe - Setup Online

## Produtos

Criar no Stripe:

```txt
P · Grupos            R$ 197/mes   (plans.code ESSENCIAL)
M · Grupos e anúncio  R$ 297/mes   (plans.code GROWTH)
```

Cada produto tem um Price recorrente mensal. O nome e o preco saem de
`apps/web/src/lib/billing/plan-catalog.ts`. O G (`PERFORMANCE_MAX`, R$ 697/mes) e fechado
pelo WhatsApp: nao tem preco em `plans.stripe_price_id` nem variavel, e o checkout dele
responde 409. Quem ja assina num preco antigo continua nele: nao arquivar esse Price.

## Variaveis Vercel

Copiar os Price IDs para:

```txt
STRIPE_PRICE_ESSENCIAL=price_...
STRIPE_PRICE_GROWTH=price_...
```

Configurar tambem:

```txt
STRIPE_SECRET_KEY=sk_...
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_...
```

## Webhook

Endpoint:

```txt
https://app.seudominio.com/api/billing/webhook
```

Eventos (os 8 que `handleStripeEvent` trata; evento nao marcado aqui nunca chega ao
app, e nada avisa):

```txt
checkout.session.completed
checkout.session.async_payment_succeeded
checkout.session.async_payment_failed
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
customer.subscription.trial_will_end
invoice.paid
```

Depois de criar o webhook, copiar o signing secret:

```txt
STRIPE_WEBHOOK_SECRET=whsec_...
```

## Customer Portal (obrigatorio)

O portal abre com a configuracao PADRAO da conta. Se ela oferece trocar de plano,
`/api/billing/portal` usa uma copia dela com a troca desligada, que o app cria e mantem
igual a padrao no resto (metadata `uso: portal_sem_troca_de_plano`; nao editar). Se isso
falhar, abre a padrao e grava `billing.portal.falhou` em `logs`. "Cancelar
assinatura" no painel (`/painel/configuracoes/cancelar`) grava o motivo e abre esse
portal; sem cancelamento ligado nele, o cliente chega numa tela sem como cancelar.

Em Settings -> Billing -> Customer portal, nos modos teste E live (sao configuracoes
separadas):

- Cancelar assinaturas: LIGADO, modo "No fim do periodo de cobranca". O Stripe
  mantem a assinatura `active`/`trialing` com `cancel_at_period_end` ate o fim, e o
  painel le isso: "Assinatura cancelada — acesso ate DD/MM, sem nova cobranca"
  (estado `canceling`) ou "Teste cancelado — termina em DD/MM sem cobranca". Nao
  usar "Imediatamente": corta na hora o acesso que o cliente ja pagou.
- Motivo do cancelamento: opcional, o app ja pergunta antes de abrir o portal
  (log `billing.churn.reason`).
- Atualizar forma de pagamento e historico de faturas: LIGADOS ("Gerenciar cobranca").
- Return URL: o app manda (`/painel/configuracoes?billing=portal`), nao configurar.

Conferido em prod em 05/10/2026: cancelamento pelo portal no fim do periodo, de
ponta a ponta.

Limites conhecidos:

- Trocar entre P e M e so no painel (Configuracoes -> Plano, `/api/billing/trocar`): o portal nao
  oferece a troca. A diferenca dos dias entra na proxima fatura; nada e cobrado na hora. O webhook
  acha o plano pelo preco da assinatura (`plans.stripe_price_id`); preco que nao esta em `plans`
  mantem o plano do metadata. Para o G, ou saindo dele, e com a gente.
- Se a troca estiver ligada na configuracao padrao do portal, ela so pode oferecer os precos do P e do
  M: a copia do app a esconde, mas se a copia falhar abre a padrao. O preco do G fica fora.
- Cancelar o plano cancela o add-on Instagram no Stripe, e o Instagram desliga
  quando o add-on cai. Instagram ligado a mao (sem add-on) NAO desliga com o
  plano: desligar a mao.
- Cancelar o plano cancela tambem o add-on Recuperar no Stripe, e o Recuperar desliga
  quando o add-on cai. Recuperar liberado a mao pelo admin (sem assinatura) NAO desliga
  com o plano: desligar a mao em `/admin/tenants/[id]`.

## Add-on Recuperar

Assinatura separada do plano (`metadata.addon=recuperar`), R$ 127/mes, so por Checkout.
Criar o preco uma vez por modo (os precos de teste e live sao separados):

```txt
$env:STRIPE_SECRET_KEY = "sk_test_..."   # ou a chave live, no modo live
node infra/scripts/stripe-recuperar-preco.mjs
```

O script imprime `Modo: test` ou `Modo: LIVE` e a linha
`STRIPE_PRICE_RECUPERAR=price_...`. Rodar de novo nao duplica: o preco tem
`lookup_key` `recuperar_mensal` e e reaproveitado (a linha sai como `existia`).

Copiar o `price_...` do modo certo para a Vercel (Production e Preview) e para o
`apps/web/.env.local`:

```txt
STRIPE_PRICE_RECUPERAR=price_...
```

Sem a variavel a venda fica fechada: a oferta aparece como indisponivel e o checkout
responde 503.

Webhook: os eventos sao os mesmos 8 da lista acima, nada a acrescentar. Segue valendo
o `STRIPE_WEBHOOK_SECRET` do endpoint existente.

## Validacao

1. Rodar `npm run verify:online -- -AppUrl "https://app.seudominio.com"`.
2. Entrar no app com usuario Owner/Admin.
3. Abrir Configuracoes -> Plano e assinatura.
4. Iniciar checkout do P e do M em modo teste.
5. Confirmar que `subscriptions` foi atualizada no Supabase.
6. Confirmar evento `stripe.subscription.synced` em Auditoria.
7. Trocar de P para M e voltar, em Configuracoes -> Plano: o valor mostrado e o da proxima fatura
   no Stripe, e as funcoes ligam e desligam quando o webhook chega. Entre uma troca e outra, 2 minutos.
   Abrir Customer Portal.
8. Testar cancelamento no modo teste: Configuracoes -> Plano passa a mostrar
   "Assinatura cancelada — acesso ate DD/MM, sem nova cobranca" e some o link
   "Cancelar assinatura".

## Falhas Comuns

- Botao de checkout desabilitado: Price ID ausente na Vercel.
- `/api/health` degraded em `stripePrices`: algum `STRIPE_PRICE_*` ausente.
- Webhook retorna 400: `STRIPE_WEBHOOK_SECRET` incorreto ou evento sem assinatura valida.
- Assinatura nao atualiza: metadata ausente no Stripe Subscription ou webhook nao entregou.
