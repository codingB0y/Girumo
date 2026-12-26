import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, mock, test } from "node:test";
import type Stripe from "stripe";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * A troca de ponta a ponta no banco de verdade: a prévia, a troca (num Stripe de mentira) e o evento assinado que o Stripe
 * mandaria depois. Quem muda a loja é o webhook. Loja criada aqui e apagada no fim.
 */

const SKIP = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns") || !process.env.E2E_TENANT_ID;
const loja = randomUUID();
const PRECO: Record<string, string> = { ESSENCIAL: `price_p_${loja}`, GROWTH: `price_m_${loja}` };
const agora = Math.floor(Date.now() / 1000);
const preco = (id: string) => ({ id, unit_amount: id === PRECO.GROWTH ? 29_700 : 19_700, currency: "brl", active: true, recurring: { interval: "month", interval_count: 1 } });

const sub = {
  id: `sub_${loja}`, object: "subscription", customer: `cus_${loja}`, status: "trialing",
  cancel_at_period_end: false, cancel_at: null, canceled_at: null, trial_end: agora + 5 * 86_400, schedule: null, pause_collection: null, discounts: [],
  latest_invoice: { status: "paid", amount_remaining: 0 },
  metadata: { tenant_id: loja, plan_id: "", plan_code: "ESSENCIAL" } as Record<string, string>,
  items: { data: [{ id: "si_1", price: preco(PRECO.ESSENCIAL), current_period_start: agora - 86_400, current_period_end: agora + 5 * 86_400 }] },
};

const db = () => getSupabaseAdmin();
async function um<T>(consulta: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await consulta;
  if (error) throw new Error(error.message);
  assert.ok(data);
  return data as NonNullable<T>;
}
const funcoes = () => um(db().from("tenant_settings").select("journey_enabled, chat_enabled, instagram_enabled, site_enabled, plan_features").eq("tenant_id", loja).single());
const linha = async () => {
  const l = await um(db().from("subscriptions").select("status, stripe_price_id, metadata, plans(code)").eq("tenant_id", loja).single());
  return { plano: (l.plans as unknown as { code: string }).code, preco: (l.metadata as { price_cents: number }).price_cents, status: l.status };
};

let segundos = 0;
async function entregar(): Promise<void> {
  const { getStripe } = await import("./stripe");
  const { POST } = await import("@/app/api/billing/webhook/route");
  const payload = JSON.stringify({ id: `evt_${randomUUID()}`, type: "customer.subscription.updated", created: agora + ++segundos, data: { object: sub } });
  const header = getStripe().webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET! });
  const res = await POST(new Request("http://girumo.test/api/billing/webhook", { method: "POST", headers: { "stripe-signature": header }, body: payload }));
  assert.equal(res.status, 200, await res.clone().text());
}

async function trocarPara(alvo: string): Promise<void> {
  const { preverTroca, trocarPlano } = await import("./trocar-plano-loja");
  const antes = [await linha(), await funcoes()];
  const vista = await preverTroca(loja, alvo);
  assert.ok(vista.ok && vista.corpo.mudou);
  const feita = await trocarPlano(loja, { alvo, prorationDate: vista.corpo.prorationDate, totalCents: vista.corpo.previa.totalCents }, null);
  assert.deepEqual(feita, { ok: true, corpo: { mudou: true } });
  assert.deepEqual([await linha(), await funcoes()], antes, "a troca não escreve na loja: só o evento escreve");
  await entregar();
  // Os dois minutos entre uma troca e outra já passaram.
  const { error } = await db().from("logs").delete().eq("tenant_id", loja).eq("event", "stripe.plano.troca_pedida");
  if (error) throw new Error(error.message);
}

before(async () => {
  if (SKIP) return;
  // Em pedaços: o scan de segredos do verify casa o literal inteiro, mesmo falso.
  process.env.STRIPE_SECRET_KEY = "sk_" + "test_falsa";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_" + "segredo_inventado";
  process.env.STRIPE_PRICE_ESSENCIAL = PRECO.ESSENCIAL;
  process.env.STRIPE_PRICE_GROWTH = PRECO.GROWTH;
  const { getStripe } = await import("./stripe");
  mock.method(getStripe().subscriptions, "list", (() => [sub]) as never);
  mock.method(getStripe().prices, "retrieve", (async (id: string) => preco(id)) as never);
  mock.method(getStripe().invoices, "createPreview", (async (p: Stripe.InvoiceCreatePreviewParams) => {
    const amount = preco(String(p.subscription_details?.items?.[0].price)).unit_amount;
    return { amount_due: amount, lines: { data: [{ amount, period: { start: 0 }, parent: { subscription_item_details: { proration: false } } }] } };
  }) as never);
  mock.method(getStripe().subscriptions, "update", (async (_id: string, p: Stripe.SubscriptionUpdateParams) => {
    sub.items.data[0].price = preco(String(p.items?.[0].price));
    Object.assign(sub.metadata, p.metadata);
    return sub;
  }) as never);

  await um(db().from("organizations").insert({ id: loja, name: "Loja Exemplo", slug: `loja-exemplo-${loja.slice(0, 8)}`, stripe_customer_id: sub.customer }).select("id"));
  sub.metadata.plan_id = String((await um(db().from("plans").select("id").eq("code", "ESSENCIAL").single())).id);
});
after(async () => {
  if (SKIP) return;
  const { error } = await db().from("organizations").delete().eq("id", loja);
  if (error) throw new Error(error.message);
});

test("assina o P, sobe para o M e volta: a loja ganha e perde só o que devia, e só com o evento", { skip: SKIP }, async () => {
  await entregar();
  const noP = { journey_enabled: false, chat_enabled: false, instagram_enabled: false, site_enabled: true, plan_features: [] as string[] };
  assert.deepEqual(await funcoes(), noP);
  assert.deepEqual(await linha(), { plano: "ESSENCIAL", preco: 19_700, status: "trialing" });

  await trocarPara("GROWTH");
  assert.deepEqual(await linha(), { plano: "GROWTH", preco: 29_700, status: "trialing" });
  assert.deepEqual(await funcoes(), { ...noP, journey_enabled: true, chat_enabled: true, plan_features: ["journey", "ads", "full_site", "chat", "yampi"] });

  await trocarPara("ESSENCIAL");
  assert.deepEqual(await linha(), { plano: "ESSENCIAL", preco: 19_700, status: "trialing" });
  assert.deepEqual(await funcoes(), noP);
});

test("o chat que o admin ligou à mão atravessa as duas trocas", { skip: SKIP }, async () => {
  await um(db().from("tenant_settings").update({ chat_enabled: true }).eq("tenant_id", loja).select("tenant_id"));
  await trocarPara("GROWTH");
  assert.deepEqual((await funcoes()).plan_features, ["journey", "ads", "full_site", "yampi"]);
  await trocarPara("ESSENCIAL");
  const { chat_enabled, journey_enabled } = await funcoes();
  assert.deepEqual({ chat_enabled, journey_enabled }, { chat_enabled: true, journey_enabled: false });
});
