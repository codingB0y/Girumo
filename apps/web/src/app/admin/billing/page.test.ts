import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { servirAdmin } from "@/test/admin-falso";

// O Next usa o runtime automático; sob o tsx o JSX vira `React.createElement` e procura no escopo global.
Object.assign(globalThis, { React });

const MANUAL = { granted_at: "2026-10-01T00:00:00.000Z" };
const COM_CORTESIA = { stripe_status: "active", price_cents: 19700, courtesy_until: "2099-01-01T00:00:00.000Z" };
const lojas: [string, string | null, object][] = [
  ["Loja Paga", "sub_paga", { stripe_status: "active", price_cents: 19700 }],
  ["Loja Cortesia", "sub_cortesia", COM_CORTESIA],
  ["Loja Antiga", "sub_antiga", { stripe_status: "active", price_cents: 9900 }],
  ["Loja Presente", "sub_cancelada", { manual_grant: MANUAL, stripe_status: "canceled", price_cents: 4900 }],
  ["Loja Presente Paga", "sub_viva", { manual_grant: MANUAL, stripe_status: "active", price_cents: 14900 }],
];
const mundo = servirAdmin({
  organizations: lojas.map(([name], i) => ({ id: `loja-${i}`, name })),
  plans: [{ id: "plano-1", code: "GROWTH", name: "Growth", price_cents: 19700 }],
  subscriptions: lojas.map(([, stripe_subscription_id, metadata], i) => ({
    id: `assinatura-${i}`,
    tenant_id: `loja-${i}`,
    plan_id: "plano-1",
    status: "active",
    created_at: "2026-10-01T00:00:00Z",
    stripe_subscription_id,
    metadata,
  })),
});

test("a lista mostra o que cada loja paga, e o MRR soma só isso", async () => {
  // Sem chave, a tela não fala com o Stripe.
  delete process.env.STRIPE_SECRET_KEY;
  const { default: AdminBillingPage } = await import("./page");
  const html = renderToStaticMarkup(await mundo.comoAdmin(() => AdminBillingPage()));

  const linha = (loja: string) => html.split(`>${loja}</td>`)[1].split("</tr>")[0];
  assert.match(linha("Loja Paga"), /R\$ 197,00/);
  assert.match(linha("Loja Cortesia"), /R\$ 197,00/);
  assert.match(linha("Loja Antiga"), /R\$ 99,00/);
  assert.match(linha("Loja Presente"), /Dado à mão/);
  assert.doesNotMatch(linha("Loja Presente"), /R\$/);
  assert.match(linha("Loja Presente Paga"), /R\$ 149,00/);
  // 197 + 197 + 99 + 0 + 149
  assert.match(html, />R\$ 642,00<\/p><p[^>]*>MRR estimado</);
});
