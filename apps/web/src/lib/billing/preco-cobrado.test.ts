import assert from "node:assert/strict";
import { test } from "node:test";

import { precoCobrado, soDadoAMao } from "./preco-cobrado";

const MANUAL = { granted_at: "2026-10-01T00:00:00.000Z" };

test("o preço guardado da loja vence o do plano, zero incluído", () => {
  assert.equal(precoCobrado({ status: "active", metadata: { price_cents: 9900 } }, 19700), 9900);
  assert.equal(precoCobrado({ status: "active", metadata: { price_cents: 0 } }, 19700), 0);
});

test("sem preço guardado válido, o do plano; sem plano, null", () => {
  for (const metadata of [null, "texto", [], {}, { price_cents: null }, { price_cents: "9900" }, { price_cents: -1 }, { price_cents: 99.5 }]) {
    assert.equal(precoCobrado({ status: "active", metadata }, 19700), 19700, JSON.stringify(metadata));
  }
  assert.equal(precoCobrado({ status: "active", metadata: {} }, null), null);
  assert.equal(precoCobrado({ status: "active", metadata: {} }, undefined), null);
});

test("dado à mão não paga nada, nem o preço de uma assinatura antiga cancelada", () => {
  const row = {
    status: "active",
    stripe_subscription_id: "sub_antiga",
    metadata: { manual_grant: MANUAL, stripe_status: "canceled", price_cents: 4900 },
  };
  assert.equal(soDadoAMao(row), true);
  assert.equal(precoCobrado(row, 19700), 0);
  assert.equal(soDadoAMao({ status: "active", metadata: { manual_grant: MANUAL } }), true);
});

test("dado à mão com assinatura viva no Stripe continua pagando", () => {
  const row = {
    status: "active",
    stripe_subscription_id: "sub_viva",
    metadata: { manual_grant: MANUAL, stripe_status: "active", price_cents: 14900 },
  };
  assert.equal(soDadoAMao(row), false);
  assert.equal(precoCobrado(row, 19700), 14900);
});

test("concessão revogada não é dado à mão", () => {
  assert.equal(soDadoAMao({ status: "active", metadata: { manual_grant: { ...MANUAL, revoked_at: "2026-10-02T00:00:00.000Z" } } }), false);
});

test("ganhou à mão, depois assinou e cancelou: não é mais dado à mão, e fica o preço que ela pagava", () => {
  const row = {
    status: "canceled",
    stripe_subscription_id: "sub_encerrada",
    metadata: { manual_grant: MANUAL, stripe_status: "canceled", price_cents: 14900 },
  };
  assert.equal(soDadoAMao(row), false);
  assert.equal(precoCobrado(row, 19700), 14900);
});
