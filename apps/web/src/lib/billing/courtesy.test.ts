import assert from "node:assert/strict";
import test from "node:test";
import {
  addMonths,
  assinaturaViva,
  courtesyCreateParams,
  courtesyDecision,
  courtesyMetadata,
  courtesyResumesAt,
  courtesyUpdateParams,
  fraseDaCortesia,
  hasLiveSubscription,
  mesmoPlanoQueElaPaga,
  parseCourtesyMonths,
} from "./courtesy";

const AGORA = new Date("2026-10-05T12:00:00.000Z");

test("meses aceitos: inteiro de 1 a 36, como número ou texto", () => {
  assert.equal(parseCourtesyMonths(3), 3);
  assert.equal(parseCourtesyMonths("12"), 12);
  assert.equal(parseCourtesyMonths(36), 36);
  for (const ruim of [0, -1, 1.5, 37, "", " ", "abc", null, undefined, "2x"]) {
    assert.equal(parseCourtesyMonths(ruim), null, `aceitou ${String(ruim)}`);
  }
});

test("addMonths encosta no fim do mês curto", () => {
  assert.equal(addMonths(new Date("2026-01-31T10:00:00Z"), 1).toISOString(), "2026-02-28T10:00:00.000Z");
  assert.equal(addMonths(new Date("2026-11-15T10:00:00Z"), 3).toISOString(), "2027-02-15T10:00:00.000Z");
});

test("decisão: ativa e em teste recebem o cupom; morta ou ausente ganha assinatura nova", () => {
  assert.deepEqual(courtesyDecision({ status: "active", cancelScheduled: false }), { kind: "update" });
  assert.deepEqual(courtesyDecision({ status: "trialing", cancelScheduled: false }), { kind: "update" });
  assert.deepEqual(courtesyDecision(null), { kind: "create" });
  assert.deepEqual(courtesyDecision({ status: "canceled", cancelScheduled: false }), { kind: "create" });
  assert.deepEqual(courtesyDecision({ status: "incomplete_expired", cancelScheduled: false }), { kind: "create" });
});

test("decisão: recusa cobrança pendente e cancelamento agendado", () => {
  for (const status of ["past_due", "unpaid", "incomplete", "paused"] as const) {
    assert.equal(courtesyDecision({ status, cancelScheduled: false }).kind, "refuse", status);
  }
  // Voltar a cobrar quem pediu pra parar não é cortesia.
  assert.equal(courtesyDecision({ status: "active", cancelScheduled: true }).kind, "refuse");
});

test("criar só quando o Customer não tem assinatura viva no Stripe", () => {
  assert.equal(hasLiveSubscription([]), false);
  assert.equal(hasLiveSubscription(["canceled", "incomplete_expired"]), false);
  // A do Dashboard sem metadata, ou o checkout cujo webhook ainda não chegou.
  assert.equal(hasLiveSubscription(["canceled", "active"]), true);
  assert.equal(hasLiveSubscription(["past_due"]), true);
});

test("assinatura ativa: os meses grátis começam depois do período já pago", () => {
  const fimDoPeriodo = Date.parse("2026-10-20T00:00:00Z") / 1000;
  const volta = courtesyResumesAt({ status: "active", currentPeriodEnd: fimDoPeriodo, now: AGORA, months: 3 });
  assert.equal(volta.toISOString(), "2027-01-20T00:00:00.000Z");
});

test("assinatura nova ou em teste: os meses grátis começam agora", () => {
  const fimDoTeste = Date.parse("2026-10-09T00:00:00Z") / 1000;
  assert.equal(
    courtesyResumesAt({ status: "trialing", currentPeriodEnd: fimDoTeste, now: AGORA, months: 2 }).toISOString(),
    "2026-12-05T12:00:00.000Z",
  );
  assert.equal(
    courtesyResumesAt({ status: null, currentPeriodEnd: null, now: AGORA, months: 1 }).toISOString(),
    "2026-11-05T12:00:00.000Z",
  );
});

test("metadata leva o contrato do webhook e apaga motivo antigo", () => {
  const meta = courtesyMetadata({
    tenantId: "t1",
    planId: "p1",
    planCode: "GROWTH",
    months: 3,
    resumesAt: AGORA,
    adminEmail: "admin@girumo.com",
  });
  // Sem tenant_id/plan_id o webhook não grava a assinatura (missing_metadata).
  assert.equal(meta.tenant_id, "t1");
  assert.equal(meta.plan_id, "p1");
  assert.equal(meta.plan_code, "GROWTH");
  assert.equal(meta.courtesy_until, AGORA.toISOString());
  assert.equal(meta.courtesy_reason, "");
});

test("update: sem preço novo o item fica como está, e o teste é encerrado", () => {
  const base = { itemId: "si_1", couponId: "cortesia-100-3m", metadata: {} };

  const mesmoPlano = courtesyUpdateParams({ ...base, priceId: null, trialing: false });
  assert.equal("items" in mesmoPlano, false);
  assert.equal(mesmoPlano.trial_end, undefined);
  assert.deepEqual(mesmoPlano.discounts, [{ coupon: "cortesia-100-3m" }]);
  assert.equal(mesmoPlano.proration_behavior, "none");

  const outroPlano = courtesyUpdateParams({ ...base, priceId: "price_growth", trialing: true });
  assert.deepEqual(outroPlano.items, [{ id: "si_1", price: "price_growth" }]);
  assert.equal(outroPlano.trial_end, "now");
});

const A_MAO = { manual_grant: { granted_at: "2026-10-01T00:00:00Z" } };

test("mesmo plano: com o preço no catálogo, quem decide é o preço", () => {
  const base = { planosDoPreco: ["growth"], planIdStripe: "essencial", linha: { plan_id: "essencial", metadata: {} } };
  assert.equal(mesmoPlanoQueElaPaga({ ...base, planId: "growth" }), true);
  assert.equal(mesmoPlanoQueElaPaga({ ...base, planId: "essencial" }), false);
});

test("mesmo plano: preço fora do catálogo cai no plano da compra ou no da linha", () => {
  const base = { planosDoPreco: [], planIdStripe: "essencial", linha: { plan_id: "growth", metadata: {} } };
  assert.equal(mesmoPlanoQueElaPaga({ ...base, planId: "essencial" }), true);
  assert.equal(mesmoPlanoQueElaPaga({ ...base, planId: "growth" }), true);
  assert.equal(mesmoPlanoQueElaPaga({ ...base, planId: "operacao" }), false);
});

test("mesmo plano: o dado à mão por cima da assinatura não é o que ela paga", () => {
  const base = { planosDoPreco: [], planIdStripe: "essencial", linha: { plan_id: "operacao", metadata: A_MAO } };
  assert.equal(mesmoPlanoQueElaPaga({ ...base, planId: "operacao" }), false);
  assert.equal(mesmoPlanoQueElaPaga({ ...base, planId: "essencial" }), true);
  assert.equal(mesmoPlanoQueElaPaga({ ...base, planIdStripe: undefined, linha: null, planId: "essencial" }), false);
});

const PLANOS = [
  { id: "essencial", code: "ESSENCIAL", price_cents: 19700 },
  { id: "operacao", code: "PERFORMANCE_MAX", price_cents: 49700 },
];
const LINHA = {
  status: "active",
  plan_id: "essencial",
  stripe_subscription_id: "sub_falsa",
  metadata: { stripe_status: "active", price_cents: 9900 } as Record<string, unknown>,
};

test("assinatura viva: o plano da linha e o preço que a loja paga", () => {
  assert.deepEqual(assinaturaViva(LINHA, PLANOS), { planId: "essencial", precoCents: 9900 });
  const emTeste = { ...LINHA, status: "trialing", metadata: { stripe_status: "trialing" } };
  assert.deepEqual(assinaturaViva(emTeste, PLANOS), { planId: "essencial", precoCents: 19700 });
});

test("assinatura viva: com plano dado à mão por cima, vale o da assinatura", () => {
  const linha = { ...LINHA, plan_id: "operacao", metadata: { ...LINHA.metadata, ...A_MAO, plan_code: "ESSENCIAL" } };
  assert.deepEqual(assinaturaViva(linha, PLANOS), { planId: "essencial", precoCents: 9900 });
  assert.equal(assinaturaViva({ ...linha, metadata: { ...A_MAO, stripe_status: "active" } }, PLANOS), null);
});

test("assinatura viva: sem assinatura cobrando, nada", () => {
  assert.equal(assinaturaViva(null, PLANOS), null);
  assert.equal(assinaturaViva({ ...LINHA, stripe_subscription_id: null }, PLANOS), null);
  for (const stripe_status of ["canceled", "past_due", undefined]) {
    assert.equal(assinaturaViva({ ...LINHA, metadata: { stripe_status } }, PLANOS), null, String(stripe_status));
  }
});

test("frase da tela: mesmo plano, outro plano e sem assinatura", () => {
  const base = { meses: 3, planoPrecoCents: 29700, assinatura: { planId: "essencial", precoCents: 9900 } };
  const reais = (frase: string) => frase.replace(/\u00a0/g, " ");

  assert.equal(
    reais(fraseDaCortesia({ ...base, planId: "essencial" })),
    "3 meses grátis na assinatura do Stripe. O preço que a loja paga não muda. No fim, volta a cobrança de R$ 99,00/mês no cartão salvo. Combine antes.",
  );
  assert.equal(
    reais(fraseDaCortesia({ ...base, planId: "growth" })),
    "3 meses grátis na assinatura do Stripe. O plano muda de vez. No fim, volta a cobrança de R$ 297,00/mês no cartão salvo. Combine antes.",
  );
  assert.equal(
    reais(fraseDaCortesia({ ...base, meses: 1, planId: "growth", assinatura: null })),
    "1 mês grátis na assinatura do Stripe. A cobrança começa depois, no preço do plano: R$ 297,00/mês. Combine antes.",
  );
  assert.match(
    fraseDaCortesia({ ...base, planId: "essencial", assinatura: { planId: "essencial", precoCents: null } }),
    /volta a cobrança do preço que a loja já paga/,
  );
});

test("create: usa o cartão salvo quando existe", () => {
  const base = { customerId: "cus_1", priceId: "price_growth", couponId: "cortesia-100-1m", metadata: {} };
  assert.equal(courtesyCreateParams({ ...base, paymentMethodId: "pm_1" }).default_payment_method, "pm_1");
  assert.equal("default_payment_method" in courtesyCreateParams({ ...base, paymentMethodId: null }), false);
});
