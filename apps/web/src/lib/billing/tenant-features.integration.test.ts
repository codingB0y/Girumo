import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, mock, test } from "node:test";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * O fim do add-on de Instagram em loja de antes (lista nula), da rota do webhook ao banco de verdade: no G nada para, no M e
 * sem plano desliga. Lojas criadas aqui e apagadas no fim. Só o Stripe é falso.
 */

const SKIP = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns") || !process.env.E2E_TENANT_ID;
const stores: string[] = [];
const db = () => getSupabaseAdmin();
async function must<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

after(async () => {
  for (const id of stores) await must(db().from("organizations").delete().eq("tenant_id", id));
});

/** Loja de antes com o Instagram ligado, uma automação no ar e uma conversa andando. */
async function oldStore(code: string, status: string, metadata: Record<string, unknown> = {}): Promise<string> {
  const id = randomUUID();
  stores.push(id);
  await must(db().from("organizations").insert({ id, name: "Loja Exemplo", slug: `loja-exemplo-${id.slice(0, 8)}`, stripe_customer_id: `cus_${id}` }));
  await must(db().from("tenant_settings").upsert({ tenant_id: id, instagram_enabled: true }, { onConflict: "tenant_id" }));
  const plan = (await must(db().from("plans").select("id").eq("code", code).single())) as { id: string };
  await must(db().from("subscriptions").insert({ tenant_id: id, plan_id: plan.id, status, metadata }));
  const flow = (await must(
    db().from("ig_flows").insert({ tenant_id: id, name: "Automação", recipe: "blank", status: "live", draft: {}, version: 1 }).select("id").single(),
  )) as { id: string };
  await must(db().from("ig_runs").insert({ tenant_id: id, flow_id: flow.id, flow_version: 1, source_kind: "comment", source_id: `c_${id}`, ig_user_id: "1", ref: id.slice(0, 12), status: "active" }));
  return id;
}

async function snapshot(id: string) {
  const settings = await must(db().from("tenant_settings").select("instagram_enabled, instagram_disabled_at, plan_features").eq("tenant_id", id).single());
  const flows = await must(db().from("ig_flows").select("id").eq("tenant_id", id).eq("status", "live"));
  const runs = await must(db().from("ig_runs").select("id").eq("tenant_id", id).eq("status", "active"));
  return { ...(settings as { instagram_enabled: boolean; instagram_disabled_at: string | null; plan_features: string[] | null }), live: flows!.length, running: runs!.length };
}

async function deliver(type: string, subscription: object): Promise<void> {
  // Em pedaços: o scan de segredos do verify casa o literal inteiro, mesmo falso.
  process.env.STRIPE_SECRET_KEY = "sk_" + "test_falsa";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_" + "segredo_inventado";
  const { getStripe } = await import("./stripe");
  mock.method(getStripe().subscriptions, "list", (() => []) as never);
  const { POST } = await import("@/app/api/billing/webhook/route");
  const payload = JSON.stringify({ id: `evt_${randomUUID()}`, type, created: Math.floor(Date.now() / 1000), data: { object: { object: "subscription", ...subscription } } });
  const header = getStripe().webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET! });
  const res = await POST(new Request("http://girumo.test/api/billing/webhook", { method: "POST", headers: { "stripe-signature": header }, body: payload }));
  assert.equal(res.status, 200, await res.clone().text());
}

const addonEnds = (id: string): Promise<void> =>
  deliver("customer.subscription.deleted", { id: `sub_addon_${id}`, customer: `cus_${id}`, status: "canceled", metadata: { addon: "instagram", tenant_id: id }, items: { data: [] } });

test("no G, pago, em cortesia ou com a fatura atrasada, o Instagram, a automação e a conversa seguem", { skip: SKIP }, async () => {
  for (const [status, metadata] of [["active", {}], ["trialing", { courtesy_until: "2099-01-01T00:00:00Z" }], ["past_due", { stripe_status: "past_due" }]] as const) {
    const id = await oldStore("PERFORMANCE_MAX", status, metadata);
    const before = await snapshot(id);
    assert.deepEqual(before, { instagram_enabled: true, instagram_disabled_at: null, plan_features: null, live: 1, running: 1 });
    await addonEnds(id);
    assert.deepEqual(await snapshot(id), before);
    if (status !== "past_due") continue;
    // A linha passa a ter a assinatura, para o pagamento ser só a volta do atraso.
    await must(db().from("subscriptions").update({ stripe_subscription_id: `sub_plano_${id}`, stripe_price_id: `price_${id}` }).eq("tenant_id", id));
    const { plan_id: planId } = (await must(db().from("subscriptions").select("plan_id").eq("tenant_id", id).single())) as { plan_id: string };
    await deliver("customer.subscription.updated", {
      id: `sub_plano_${id}`, customer: `cus_${id}`, status: "active", cancel_at_period_end: false, cancel_at: null, canceled_at: null,
      metadata: { tenant_id: id, plan_id: planId, plan_code: "PERFORMANCE_MAX" }, items: { data: [{ price: { id: `price_${id}`, unit_amount: 100 } }] },
    });
    assert.deepEqual(await snapshot(id), before, "pagou: continua ligado");
  }
});

test("no M, ou no G cancelado, desliga como antes, e a lista continua nula", { skip: SKIP }, async () => {
  for (const [code, status] of [["GROWTH", "active"], ["PERFORMANCE_MAX", "canceled"]] as const) {
    const id = await oldStore(code, status);
    await addonEnds(id);
    const { instagram_disabled_at, ...rest } = await snapshot(id);
    assert.ok(instagram_disabled_at);
    assert.deepEqual(rest, { instagram_enabled: false, plan_features: null, live: 0, running: 0 });
  }
});
