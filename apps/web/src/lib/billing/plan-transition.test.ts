import assert from "node:assert/strict";
import { test } from "node:test";

import { planTransition, type SavedSubscription } from "./plan-transition";

const saved: SavedSubscription = { planId: "m", stripeSubscriptionId: "sub_1", stripePriceId: "price_m", status: "active", stripeEventCreatedAt: "2026-12-26T10:00:00+00:00" };
const next = { planId: "m", stripeSubscriptionId: "sub_1", stripePriceId: "price_m", status: "active", stripeEventCreatedAt: "2026-12-26T11:00:00.000Z" };

test("primeira assinatura, outra assinatura ou outro plano: aplica", () => {
  const apply = { apply: "plan", planId: "m", rowFix: false };
  assert.deepEqual(planTransition(null, next), apply);
  assert.deepEqual(planTransition({ ...saved, stripeSubscriptionId: "sub_0", status: "canceled" }, next), apply);
  assert.deepEqual(planTransition({ ...saved, stripeSubscriptionId: null, stripeEventCreatedAt: null }, next), apply);
  assert.deepEqual(planTransition({ ...saved, planId: "p", stripePriceId: "price_p" }, { ...next, status: "past_due" }), apply);
  assert.deepEqual(planTransition({ ...saved, planId: "p" }, next), { ...apply, rowFix: true }, "o preço já era esse");
});

test("renovação, past_due e a volta dele: nada", () => {
  for (const from of ["active", "trialing", "past_due", "unpaid"]) {
    for (const to of ["active", "trialing", "past_due", "unpaid"]) assert.equal(planTransition({ ...saved, status: from }, { ...next, status: to }), null);
  }
});

test("cancelou agora: tira. Cancelada de novo ou de outra assinatura: nada", () => {
  const canceled = { ...next, status: "canceled" };
  assert.deepEqual(planTransition(saved, canceled), { apply: "none" });
  assert.equal(planTransition({ ...saved, status: "canceled" }, canceled), null);
  assert.equal(planTransition({ ...saved, stripeSubscriptionId: "sub_2" }, canceled), null);
  assert.deepEqual(planTransition(null, canceled), { apply: "none" });
  assert.deepEqual(planTransition({ ...saved, stripeSubscriptionId: "sub_2" }, canceled, { takesTheRow: true }), { apply: "none" });
});

test("evento mais velho que o gravado não aplica; o do mesmo segundo aplica", () => {
  const other = { ...next, planId: "g", stripePriceId: "price_g" };
  assert.equal(planTransition(saved, { ...other, stripeEventCreatedAt: "2026-12-26T09:59:59.000Z" }), null);
  assert.equal(planTransition(saved, { ...other, status: "canceled", stripeEventCreatedAt: "2026-12-26T09:59:59.000Z" }), null);
  assert.deepEqual(planTransition(saved, { ...other, stripeEventCreatedAt: "2026-12-26T10:00:00.000Z" }), { apply: "plan", planId: "g", rowFix: false });
});
