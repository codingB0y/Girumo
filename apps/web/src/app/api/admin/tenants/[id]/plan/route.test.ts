import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { PLAN_CATALOG } from "@/lib/billing/plan-catalog";
import { servirAdmin } from "@/test/admin-falso";
import type { Linha } from "@/test/postgrest-filtrante";

/** Conceder e revogar pelo admin ligam e desligam o que o plano dá, antes de gravar a assinatura. */

const LOJA = "11111111-1111-4111-8111-111111111111";
const M = "22222222-2222-4222-8222-222222222222";
const FREE = "33333333-3333-4333-8333-333333333333";
const settings: Linha[] = [];
const assinatura: Linha = { id: "sub-linha", tenant_id: LOJA, plan_id: FREE, status: "active", stripe_subscription_id: null, metadata: {} };
const montagens: Linha[] = [];
const mundo = servirAdmin({
  organizations: [{ id: LOJA, tenant_id: LOJA, name: "Loja Exemplo", stripe_customer_id: null }],
  plans: [{ id: M, code: "GROWTH", name: "Growth" }, { id: FREE, code: "FREE", name: "Free" }],
  subscriptions: [assinatura],
  tenant_settings: settings,
  setup_orders: montagens,
  ...Object.fromEntries(["ig_flows", "ig_runs", "notifications", "meta_ads_connections", "journey_whatsapp"].map((t) => [t, []])),
});

async function agir(corpo: unknown) {
  const { POST } = await import("./route");
  const { NextRequest } = await import("next/server");
  const antes = mundo.escritas.length;
  const res = await mundo.comoAdmin(() => POST(new NextRequest("http://x/", { method: "POST", body: JSON.stringify(corpo) }), { params: Promise.resolve({ id: LOJA }) }));
  const escritas = mundo.escritas.slice(antes).filter((e) => e.tabela === "tenant_settings" || e.tabela === "subscriptions");
  return { status: res.status, message: ((await res.json()) as { message?: string }).message, escritas };
}

beforeEach(() => {
  settings.length = montagens.length = 0;
  Object.assign(assinatura, { plan_id: FREE, status: "active" });
});

test("conceder o M liga Jornada e chat, e só depois grava a assinatura", async () => {
  const { status, escritas } = await agir({ action: "grant", planId: M });
  assert.equal(status, 200);
  assert.deepEqual(escritas.map((e) => e.tabela), ["tenant_settings", "subscriptions"]);
  const { journey_enabled, chat_enabled, plan_features } = escritas[0].corpo as Linha;
  assert.deepEqual({ journey_enabled, chat_enabled, plan_features }, { journey_enabled: true, chat_enabled: true, plan_features: [...PLAN_CATALOG[1].features] });
});

test("conceder de novo o plano que ela já tem não muda loja de antes; se estava cancelado, liga", async () => {
  Object.assign(assinatura, { plan_id: M });
  assert.deepEqual((await agir({ action: "grant", planId: M })).escritas.map((e) => e.tabela), ["subscriptions"]);
  Object.assign(assinatura, { status: "canceled" });
  assert.deepEqual((await agir({ action: "grant", planId: M })).escritas.map((e) => e.tabela), ["tenant_settings", "subscriptions"]);
});

test("revogar desliga o que o plano ligou, e não mexe em loja de antes", async () => {
  settings.push({ tenant_id: LOJA, journey_enabled: true, chat_enabled: true, instagram_enabled: false, instagram_disabled_at: null, plan_features: ["chat"] });
  const { escritas } = await agir({ action: "revoke" });
  const { chat_enabled, plan_features, ...resto } = escritas[0].corpo as Linha;
  assert.deepEqual([chat_enabled, plan_features, "journey_enabled" in resto], [false, [], false], "a Jornada estava fora da lista: à mão");

  settings[0] = { ...settings[0], chat_enabled: true, plan_features: null };
  assert.deepEqual((await agir({ action: "revoke" })).escritas.map((e) => e.tabela), ["subscriptions"]);
});

test("plano fora do catálogo: concede, não mexe nas funções e avisa", async () => {
  const { status, message, escritas } = await agir({ action: "grant", planId: FREE });
  assert.equal(status, 200);
  assert.deepEqual(escritas.map((e) => e.tabela), ["subscriptions"]);
  assert.match(message!, /não liga nem desliga funções/);
});

test("com a montagem do G aberta, conceder e revogar recusam sem gravar nada", async () => {
  montagens.push({ id: "m1", tenant_id: LOJA, closed_at: null });
  for (const corpo of [{ action: "grant", planId: M }, { action: "revoke" }]) {
    const { status, escritas } = await agir(corpo);
    assert.deepEqual([status, escritas], [409, []]);
  }
  montagens[0].closed_at = "2026-12-01T00:00:00Z";
  assert.equal((await agir({ action: "grant", planId: M })).status, 200);
});
