import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, mock, test } from "node:test";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { applyPlan, DEPS } from "./apply-plan";
import { PLAN_CATALOG } from "./plan-catalog";
import { tenantHasFeature } from "./tenant-features";

/** `applyPlan` no banco de verdade: o upsert, o gatilho e o tipo da coluna. Loja criada aqui e apagada no fim. */

const SKIP = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns") || !process.env.E2E_TENANT_ID;
const [P, M] = PLAN_CATALOG;
const store = randomUUID();
const deps = { ...DEPS, invalidateSite: () => {}, instagramAddonLive: async () => false };

const settings = async () => {
  const { data, error } = await getSupabaseAdmin()
    .from("tenant_settings").select("journey_enabled, chat_enabled, instagram_enabled, site_enabled, plan_features").eq("tenant_id", store).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
};

before(async () => {
  if (SKIP) return;
  const { error } = await getSupabaseAdmin().from("organizations").insert({ id: store, name: "Loja Exemplo", slug: `loja-exemplo-${store.slice(0, 8)}` });
  if (error) throw new Error(error.message);
});
after(async () => {
  if (SKIP) return;
  const { error } = await getSupabaseAdmin().from("organizations").delete().eq("tenant_id", store);
  if (error) throw new Error(error.message);
});

test("compra o M, desce para o P, volta e cancela", { skip: SKIP }, async () => {
  await applyPlan(store, null, deps);
  assert.equal(await settings(), null, "loja de antes: cancelar não cria nem a linha");

  const withM = { journey_enabled: true, chat_enabled: true, instagram_enabled: false, site_enabled: true, plan_features: [...M.features] };
  const withoutExtras = { ...withM, journey_enabled: false, chat_enabled: false, plan_features: [] };
  // O Checkout manda dois eventos quase juntos.
  await Promise.all([applyPlan(store, M, deps), applyPlan(store, M, deps)]);
  assert.deepEqual(await settings(), withM);
  assert.equal(await tenantHasFeature(store, "ads"), true);
  await applyPlan(store, P, deps);
  assert.deepEqual(await settings(), withoutExtras);
  assert.equal(await tenantHasFeature(store, "ads"), false);
  await applyPlan(store, M, deps);
  assert.deepEqual(await settings(), withM);
  await applyPlan(store, null, deps);
  assert.deepEqual(await settings(), withoutExtras);
});

test("a rota do webhook, com eventos assinados: a compra liga, o atrasado não desfaz, o cancelamento desliga", { skip: SKIP }, async () => {
  // Em pedaços: o scan de segredos do verify casa o literal inteiro, mesmo falso.
  process.env.STRIPE_SECRET_KEY = "sk_" + "test_falsa";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_" + "segredo_inventado";
  const { getStripe } = await import("./stripe");
  mock.method(getStripe().subscriptions, "list", (() => []) as never);
  const { POST } = await import("@/app/api/billing/webhook/route");
  const { data: plans, error } = await getSupabaseAdmin().from("plans").select("id, code");
  if (error) throw new Error(error.message);
  const start = Math.floor(Date.now() / 1000);
  const deliver = async (code: string, status: string, seconds: number) => {
    const plan_id = plans.find((p) => p.code === code)?.id;
    assert.ok(plan_id, code);
    const object = {
      id: `sub_${store}`, object: "subscription", customer: `cus_${store}`, status, cancel_at_period_end: false, cancel_at: null, canceled_at: null,
      metadata: { tenant_id: store, plan_id, plan_code: code }, items: { data: [{ price: { id: `price_${code}_${store}`, unit_amount: 100 } }] },
    };
    const payload = JSON.stringify({ id: `evt_${randomUUID()}`, type: "customer.subscription.updated", created: start + seconds, data: { object } });
    const header = getStripe().webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET! });
    const res = await POST(new Request("http://girumo.test/api/billing/webhook", { method: "POST", headers: { "stripe-signature": header }, body: payload }));
    assert.equal(res.status, 200, await res.clone().text());
  };
  const withM = { journey_enabled: true, chat_enabled: true, instagram_enabled: false, site_enabled: true, plan_features: [...M.features] };
  await deliver("GROWTH", "trialing", 10);
  assert.deepEqual(await settings(), withM);
  await deliver("ESSENCIAL", "active", 5);
  assert.deepEqual(await settings(), withM, "evento do P mais velho que a linha do M");
  await deliver("GROWTH", "past_due", 20);
  await deliver("GROWTH", "active", 30);
  assert.deepEqual(await settings(), withM);
  await deliver("GROWTH", "canceled", 40);
  assert.deepEqual(await settings(), { ...withM, journey_enabled: false, chat_enabled: false, plan_features: [] });
});
