import { strict as assert } from "node:assert";
import { test } from "node:test";
import type Stripe from "stripe";

import { PLAN_CATALOG, type PlanFeature } from "./plan-catalog";
import { planFeaturesChange, SWITCHES, type Switch } from "./plan-features";
import type { SavedSubscription } from "./plan-transition";
import { handleStripeEvent, type LogRow, type SubscriptionRow, type WebhookStore } from "./stripe-webhook";

/**
 * O plano liga o que promete, do evento do Stripe até as chaves. O banco é falso, mas guarda a linha e descarta evento
 * atrasado como o gatilho `subscriptions_reject_stale_event`; a regra que liga e desliga é a de verdade.
 */

const TENANT = "11111111-1111-1111-1111-111111111111";
const [P, M, G] = PLAN_CATALOG;
const PLANS = new Map([["plan_p", P], ["plan_m", M], ["plan_g", G]]);
const M_LIST = [...M.features];
const OFF = { journey: false, chat: false, instagram: false };
const M_ON = { journey: true, chat: true, instagram: false };
const ALL_ON = { journey: true, chat: true, instagram: true };

type Sub = { id: string; plan: string; status: Stripe.Subscription.Status; metadata: Record<string, string> };

function world(start: { switches?: Partial<Record<Switch, boolean>>; row?: SavedSubscription } = {}) {
  const state = {
    switches: { ...OFF, ...start.switches } as Record<Switch, boolean>,
    features: null as PlanFeature[] | null,
    row: start.row ?? (null as SavedSubscription | null),
    addonLive: false,
    /** Preço que saiu de `plans.stripe_price_id`. */
    offCatalog: new Set<string>(),
    applied: [] as (string | null)[],
    logs: [] as LogRow[],
    fail: null as "apply" | "upsert" | "read" | null,
    subs: new Map<string, Stripe.Subscription>(),
    trialHolder: null as string | null,
    cardTaken: false,
    /** Roda entre o `applyPlan` e o upsert: o outro evento que chega no meio. */
    between: null as (() => Promise<unknown>) | null,
  };
  const processed = new Set<string>();
  const ok = { error: null };
  const store: WebhookStore = {
    hasProcessedEvent: async (id) => ({ found: processed.has(id), error: null }),
    markEventProcessed: async ({ stripeEventId }) => (processed.add(stripeEventId), ok),
    currentSubscription: async () => ({ metadata: null, saved: state.row && { ...state.row }, error: state.fail === "read" ? "banco fora" : null }),
    // O preço diz o plano; o metadata fica no da compra, como no portal.
    planByPrice: async (priceId) => {
      const id = priceId.replace("price_", "");
      const plan = state.offCatalog.has(priceId) ? undefined : PLANS.get(id);
      return { plans: plan ? [{ id, code: plan.code, name: plan.name, active: true, sort_order: null }] : [], error: null };
    },
    async linhaAtual() {
      const plan = state.row && PLANS.get(state.row.planId);
      return {
        linha: state.row && { stripe_subscription_id: state.row.stripeSubscriptionId, stripe_price_id: state.row.stripePriceId, plano: plan ? { id: state.row.planId, code: plan.code } : null },
        error: null,
      };
    },
    async applyPlan({ planId, keepOldStore, onlyIfChanged }) {
      if (state.fail === "apply") return { unknownCode: null, error: "banco fora" };
      const plan = planId === null ? null : PLANS.get(planId);
      if (plan === undefined) return { unknownCode: "FREE", error: null };
      if (keepOldStore && state.features === null) return { unknownCode: null, error: null };
      const c = planFeaturesChange({ plan, switches: state.switches, current: state.features, instagramAddonLive: state.addonLive });
      if (onlyIfChanged && !c.turnOn.length && !c.turnOff.length && String(c.features) === String(state.features)) return { unknownCode: null, error: null };
      for (const s of c.turnOn) state.switches[s] = true;
      for (const s of c.turnOff) state.switches[s] = false;
      state.features = c.features;
      state.applied.push(planId);
      const between = state.between;
      state.between = null;
      await between?.();
      return { unknownCode: null, leftOn: c.features === null ? SWITCHES.filter((s) => state.switches[s]) : undefined, error: null };
    },
    closePaidSetup: async () => ({ closed: false, error: null }),
    planGivesInstagram: async () => ({ gives: state.features?.includes("instagram") ?? false, error: state.fail === "read" ? "banco fora" : null }),
    async upsertSubscription(row: SubscriptionRow) {
      if (state.fail === "upsert") return { error: "banco fora" };
      if (state.row?.stripeEventCreatedAt && row.stripe_event_created_at < state.row.stripeEventCreatedAt) return ok;
      state.row = { planId: row.plan_id, stripeSubscriptionId: row.stripe_subscription_id, stripePriceId: row.stripe_price_id, status: row.status, stripeEventCreatedAt: row.stripe_event_created_at };
      return ok;
    },
    insertLog: async (row) => (state.logs.push(row), ok),
    retrieveSubscription: async (id) => state.subs.get(id)!,
    trackFunnelEvent: async () => {},
    async claimTrial({ subscriptionId }) {
      state.trialHolder ??= subscriptionId;
      return { outcome: state.trialHolder === subscriptionId ? "same" : "lost", winnerId: state.trialHolder, error: null };
    },
    defaultCard: async () => ({ fingerprint: "fp_exemplo", last4: "4242" }),
    claimCardFingerprint: async () => ({ outcome: state.cardTaken ? "taken" : "ok", error: null }),
    cancelTrialSubscription: async ({ subscription, reason }) => {
      state.subs.set(subscription.id, { ...subscription, status: "canceled", metadata: { ...subscription.metadata, cancel_reason: reason } });
      return ok;
    },
    sendTrialEndingEmail: async () => ok,
    addonState: async () => ({ live: state.addonLive, customerOk: true, vivas: state.addonLive ? 1 : 0, error: null }),
    setAddonEnabled: async ({ enabled }) => ((state.switches.instagram = enabled), ok),
    markInstagramInviteUsed: async () => ok,
    cancelAddonSubscriptions: async () => ok,
  };

  let second = 1_798_000_000;
  let serial = 0;
  const subscription = ({ id, plan, status, metadata }: Sub): Stripe.Subscription =>
    ({ id, customer: "cus_exemplo", status, cancel_at_period_end: false, canceled_at: null, metadata: { tenant_id: TENANT, plan_id: PLANS.has(plan) ? "plan_p" : plan, ...metadata }, items: { data: [{ price: { id: `price_${plan}` } }] } }) as unknown as Stripe.Subscription;
  const send = (type: string, object: unknown, at = ++second, id = `evt_${++serial}`) =>
    handleStripeEvent({ id, type, created: at, data: { object } } as unknown as Stripe.Event, store);
  /** Evento de assinatura. */
  const event = (plan: string, status: Stripe.Subscription.Status = "active", o: { id?: string; at?: number; eventId?: string; metadata?: Record<string, string> } = {}) => {
    const sub = subscription({ id: o.id ?? "sub_1", plan, status, metadata: o.metadata ?? {} });
    state.subs.set(sub.id, sub);
    return send(status === "canceled" ? "customer.subscription.deleted" : "customer.subscription.updated", sub, o.at, o.eventId);
  };
  const checkout = (id: string, at?: number) => send("checkout.session.completed", { id: "cs_1", subscription: id, payment_status: "no_payment_required" }, at);
  const addon = () => send("customer.subscription.deleted", subscription({ id: "sub_addon", plan: "", status: "canceled", metadata: { addon: "instagram" } }));
  return { state, event, checkout, addon, now: () => second };
}

test("compra do M, do P e do G", async () => {
  for (const [plan, switches, features] of [["plan_m", M_ON, M_LIST], ["plan_p", OFF, []], ["plan_g", ALL_ON, [...G.features]]] as const) {
    const w = world();
    assert.equal((await w.event(plan, "trialing")).status, 200);
    assert.deepEqual([w.state.switches, w.state.features], [switches, features]);
  }
});

test("P, M, P, e M, G, M: liga e desliga a cada troca", async () => {
  const w = world();
  for (const [plan, switches] of [["plan_p", OFF], ["plan_m", M_ON], ["plan_p", OFF], ["plan_m", M_ON], ["plan_g", ALL_ON], ["plan_m", M_ON]] as const) {
    await w.event(plan);
    assert.deepEqual(w.state.switches, switches);
  }
});

test("cancelar desliga, e assinar de novo liga", async () => {
  const w = world();
  await w.event("plan_m");
  await w.event("plan_m", "canceled");
  assert.deepEqual([w.state.switches, w.state.features], [OFF, []]);
  await w.event("plan_m", "canceled");
  assert.deepEqual(w.state.applied, ["plan_m", null, null], "o segundo aviso de cancelamento só confere");
  await w.event("plan_m", "active", { id: "sub_2" });
  assert.deepEqual(w.state.switches, M_ON);
});

test("falha ao aplicar ou ao gravar devolve erro, e o reenvio completa", async () => {
  for (const fail of ["apply", "upsert", "read"] as const) {
    const w = world();
    w.state.fail = fail;
    assert.equal((await w.event("plan_m", "active", { eventId: "evt_x", at: w.now() })).status, 500);
    assert.ok(!w.state.row);
    w.state.fail = null;
    assert.equal((await w.event("plan_m", "active", { eventId: "evt_x", at: w.now() })).status, 200);
    assert.deepEqual([w.state.switches, w.state.features, (w.state.row as SavedSubscription | null)?.planId], [M_ON, M_LIST, "plan_m"]);
  }
  const w = world();
  await w.event("plan_m");
  w.state.fail = "upsert";
  assert.equal((await w.event("plan_m", "canceled", { eventId: "evt_y" })).status, 500);
  w.state.fail = null;
  await w.event("plan_m", "canceled", { eventId: "evt_y" });
  assert.deepEqual([w.state.switches, w.state.features, w.state.row?.status], [OFF, [], "canceled"]);
});

test("o mesmo evento duas vezes, e a renovação, não aplicam de novo", async () => {
  const w = world();
  await w.event("plan_m", "active", { eventId: "evt_x" });
  assert.equal((await w.event("plan_m", "active", { eventId: "evt_x" })).body.duplicate, true);
  await w.event("plan_m");
  assert.deepEqual(w.state.applied, ["plan_m"]);
});

test("evento atrasado não aplica nem reativa", async () => {
  const w = world();
  await w.event("plan_p");
  const old = w.now();
  await w.event("plan_m");
  await w.event("plan_p", "active", { at: old });
  assert.deepEqual([w.state.switches, w.state.features], [M_ON, M_LIST]);
  await w.event("plan_g");
  await w.event("plan_p", "active", { at: old });
  assert.deepEqual([w.state.switches, w.state.features, w.state.applied], [ALL_ON, [...G.features], ["plan_p", "plan_m", "plan_g"]]);
  await w.event("plan_m", "canceled");
  await w.event("plan_m", "active", { at: old });
  assert.deepEqual(w.state.switches, OFF);
});

test("checkout e assinatura ao mesmo tempo: a lista e as chaves saem iguais", async () => {
  const w = world();
  w.state.subs.set("sub_1", { id: "sub_1", customer: "cus_exemplo", status: "trialing", metadata: { tenant_id: TENANT, plan_id: "plan_m" }, items: { data: [] } } as unknown as Stripe.Subscription);
  const at = w.now() + 1;
  const [a, b] = await Promise.all([w.checkout("sub_1", at), w.event("plan_m", "trialing", { at })]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.deepEqual([w.state.switches, w.state.features], [M_ON, M_LIST]);
});

test("cancelou enquanto o plano era aplicado: vale a linha que ficou", async () => {
  const w = world();
  await w.event("plan_p");
  const at = w.now() + 1;
  w.state.between = () => w.event("plan_p", "canceled", { at: at + 1 });
  await w.event("plan_m", "active", { at });
  assert.equal(w.state.row?.status, "canceled");
  assert.deepEqual([w.state.switches, w.state.features], [OFF, []]);
});

test("trocou enquanto o cancelamento era aplicado: a linha final é a cancelada, e o M não fica ligado", async () => {
  const w = world();
  await w.event("plan_p");
  const at = w.now() + 1;
  w.state.between = () => w.event("plan_m", "active", { at });
  await w.event("plan_p", "canceled", { at: at + 1 });
  assert.deepEqual([w.state.row?.status, w.state.switches, w.state.features], ["canceled", OFF, []]);
});

test("ligou, o cancelamento passou na frente e a conferência falhou: o reenvio atrasado desliga", async () => {
  const w = world();
  await w.event("plan_p");
  const at = w.now() + 1;
  w.state.between = async () => {
    await w.event("plan_p", "canceled", { at: at + 1 });
    w.state.switches = { ...M_ON };
    w.state.features = [...M_LIST];
    w.state.fail = "read";
  };
  assert.equal((await w.event("plan_m", "active", { at, eventId: "evt_x" })).status, 500);
  w.state.fail = null;
  assert.equal((await w.event("plan_m", "active", { at, eventId: "evt_x" })).status, 200);
  assert.deepEqual([w.state.switches, w.state.features], [OFF, []]);
});

test("ligou e não gravou, e o cancelamento chegou antes do reenvio: desliga", async () => {
  const w = world();
  w.state.fail = "upsert";
  await w.event("plan_m", "active", { eventId: "evt_x", at: 1_798_000_001 });
  w.state.fail = null;
  await w.event("plan_m", "canceled", { at: 1_798_000_009 });
  await w.event("plan_m", "active", { eventId: "evt_x", at: 1_798_000_001 });
  assert.deepEqual([w.state.row?.status, w.state.switches, w.state.features], ["canceled", OFF, []]);
});

test("loja de antes que tinha trocado de preço no portal: a renovação acerta o plano da linha e não muda mais nada", async () => {
  for (const plan of ["plan_p", "plan_m"]) {
    const w = world({ switches: { chat: true }, row: { planId: "plan_g", stripeSubscriptionId: "sub_1", stripePriceId: `price_${plan}`, status: "active", stripeEventCreatedAt: "2026-12-01T00:00:00+00:00" } });
    await w.event(plan);
    assert.deepEqual([w.state.row?.planId, w.state.switches, w.state.features, w.state.applied], [plan, { ...OFF, chat: true }, null, []]);
  }
});

test("teste que perde a trava do cartão: liga, é cancelado e desliga", async () => {
  const w = world();
  w.state.cardTaken = true;
  await w.event("plan_m", "trialing");
  await w.checkout("sub_1");
  await w.event("plan_m", "canceled", { metadata: { cancel_reason: "trial_card_reused" } });
  assert.deepEqual([w.state.switches, w.state.features], [OFF, []]);
});

test("segundo teste da mesma conta: volta para o plano da vencedora, ou para nada se ela já acabou", async () => {
  for (const [winner, switches] of [["trialing", M_ON], ["canceled", OFF]] as const) {
    const w = world();
    await w.event("plan_m", "trialing", { id: "sub_win" });
    await w.checkout("sub_win");
    if (winner === "canceled") await w.event("plan_m", "canceled", { id: "sub_win" });
    await w.event("plan_g", "trialing", { id: "sub_lose" });
    assert.deepEqual(w.state.switches, ALL_ON);
    await w.checkout("sub_lose");
    assert.deepEqual([w.state.switches, w.state.row?.stripeSubscriptionId], [switches, "sub_win"]);
  }
});

test("Jornada ligada à mão atravessa tudo sem desligar", async () => {
  const w = world({ switches: { journey: true } });
  let id = 1;
  for (const [plan, status] of [["plan_m", "trialing"], ["plan_p", "active"], ["plan_g", "active"], ["plan_m", "past_due"], ["plan_m", "canceled"], ["plan_m", "active"], ["plan_m", "canceled"]] as const) {
    await w.event(plan, status, { id: `sub_${id}` });
    if (status === "canceled") id++;
    assert.equal(w.state.switches.journey, true);
    assert.ok(!w.state.features?.includes("journey"));
  }
});

test("loja de antes: renovação, past_due e a volta dele não aplicam nada, e cancelar também não a muda", async () => {
  const w = world({ switches: ALL_ON, row: { planId: "plan_m", stripeSubscriptionId: "sub_1", stripePriceId: "price_plan_m", status: "active", stripeEventCreatedAt: "2026-12-01T00:00:00+00:00" } });
  for (const status of ["active", "past_due", "active", "unpaid", "active"] as const) await w.event("plan_m", status);
  assert.deepEqual(w.state.applied, []);
  await w.event("plan_m", "canceled");
  assert.deepEqual([w.state.switches, w.state.features], [ALL_ON, null]);
  await w.event("plan_m", "canceled");
  const warnings = w.state.logs.filter((l) => l.event === "billing.plano.loja_de_antes_cancelou");
  assert.deepEqual(warnings.map((l) => [l.tenant_id, l.level, l.metadata.ligado]), [[TENANT, "warn", ["journey", "chat", "instagram"]]], "um aviso só, mesmo com dois eventos");
});

test("o preço do G sai do catálogo: a renovação de quem paga o G não desliga nada", async () => {
  const w = world();
  await w.event("plan_g");
  w.state.offCatalog.add("price_plan_g");
  await w.event("plan_g");
  assert.deepEqual([w.state.row?.planId, w.state.switches, w.state.applied], ["plan_g", ALL_ON, ["plan_g"]]);
});

test("plano fora do catálogo: avisa e não mexe no que está ligado", async () => {
  const w = world();
  await w.event("plan_m");
  assert.equal((await w.event("plan_de_outro_tempo")).status, 200);
  assert.deepEqual(w.state.switches, M_ON);
  assert.equal(w.state.row?.planId, "plan_de_outro_tempo");
  assert.ok(w.state.logs.some((l) => l.event === "stripe.plano.fora_do_catalogo"));
});

test("fim do add-on de Instagram: segue com o Instagram na lista, e desliga sem ele (loja de antes: tenant-features.test.ts)", async () => {
  for (const [plan, on] of [["plan_g", true], ["plan_m", false], [null, false]] as const) {
    const w = world({ switches: { instagram: true } });
    w.state.addonLive = true;
    if (plan) await w.event(plan);
    w.state.addonLive = false;
    assert.equal((await w.addon()).status, 200);
    assert.equal(w.state.switches.instagram, on, String(plan));
  }
  const w = world({ switches: { instagram: true } });
  w.state.fail = "read";
  assert.equal((await w.addon()).status, 500, "não deu para ler a lista: o Stripe reenvia, e nada desliga");
  assert.equal(w.state.switches.instagram, true);
});
