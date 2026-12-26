import assert from "node:assert/strict";
import { mock, test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { servirAdmin } from "@/test/admin-falso";

// O Next usa o runtime automático; sob o tsx o JSX vira `React.createElement` e procura no escopo global.
Object.assign(globalThis, { React });

const MANUAL = { granted_at: "2026-10-01T00:00:00.000Z" };
const COM_CORTESIA = { stripe_status: "active", price_cents: 19700, courtesy_until: "2099-01-01T00:00:00.000Z" };
const CASOS: Record<string, [string, object]> = {
  paga: ["sub_paga", { stripe_status: "active", price_cents: 19700 }],
  cortesia: ["sub_cortesia", COM_CORTESIA],
  antiga: ["sub_antiga", { stripe_status: "active", price_cents: 9900 }],
  presente: ["sub_cancelada", { manual_grant: MANUAL, stripe_status: "canceled", price_cents: 4900 }],
  "presente-paga": ["sub_viva", { manual_grant: MANUAL, stripe_status: "active", price_cents: 14900 }],
};
const ids = Object.keys(CASOS);
const mundo = servirAdmin({
  organizations: ids.map((id) => ({ id, name: `Loja ${id}`, slug: id, created_at: "2026-10-01T00:00:00Z", status: "active" })),
  memberships: [],
  instances: [],
  plans: [{ id: "plano-1", code: "GROWTH", name: "Growth", price_cents: 19700, active: true }],
  subscriptions: ids.map((id) => ({
    id: `assinatura-${id}`,
    tenant_id: id,
    plan_id: "plano-1",
    status: "active",
    created_at: "2026-10-01T00:00:00Z",
    stripe_subscription_id: CASOS[id][0],
    metadata: CASOS[id][1],
  })),
});

async function fichaDe(id: string): Promise<string> {
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const { default: AdminTenantDetailPage } = await import("./page");
  const tela = await mundo.comoAdmin(() => AdminTenantDetailPage({ params: Promise.resolve({ id }) }));
  const html = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, tela));
  return html;
}

/** O bloco da assinatura: do nome do plano até o selo de status. */
const assinaturaDe = async (id: string) => (await fichaDe(id)).split(">Assinaturas</h2>")[1].split(">Ativo</span>")[0];
/** A opção do plano no formulário de concessão. */
const opcaoDe = async (id: string) => (await fichaDe(id)).match(/<option[^>]*>.*?<\/option>/)?.[0] ?? "";

test("a ficha da loja mostra o que ela paga", async () => {
  // O falso não tem as tabelas das liberações: a página segue e registra o erro.
  mock.method(console, "error", () => {});

  assert.match(await assinaturaDe("paga"), /R\$ 197,00\/mês/);
  const cortesia = await assinaturaDe("cortesia");
  assert.match(cortesia, /R\$ 197,00\/mês/);
  assert.match(cortesia, /Cortesia/);
  assert.match(await assinaturaDe("antiga"), /R\$ 99,00\/mês/);
  const presente = await assinaturaDe("presente");
  assert.match(presente, /Dado à mão/);
  assert.doesNotMatch(presente, /R\$|Grátis/);
  assert.match(await assinaturaDe("presente-paga"), /R\$ 149,00\/mês/);
});

test("a concessão mostra, no plano da loja, o preço que ela paga", async () => {
  mock.method(console, "error", () => {});

  assert.match(await opcaoDe("antiga"), /R\$ 99,00\/mês/);
  // Sem assinatura viva (a presenteada cancelou), vale o preço de venda.
  assert.match(await opcaoDe("presente"), /R\$ 197,00\/mês/);
});
