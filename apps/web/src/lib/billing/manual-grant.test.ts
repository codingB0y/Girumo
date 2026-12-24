import assert from "node:assert/strict";
import test from "node:test";
import { buildManualGrant, buildManualRevoke, revokeBlockedByStripe } from "./manual-grant";
import { subscriptionAccess } from "./subscription-access";

const AGORA = new Date("2026-09-01T12:00:00.000Z");
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OUTRO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

test("concessao manual produz linha que CONCEDE o plano", () => {
  const row = buildManualGrant({
    tenantId: "t1",
    planId: "p1",
    adminUserId: ADMIN,
    now: AGORA,
  });

  assert.equal(row.status, "active");
  // O teste que importa nao e o literal acima: e o gate real dizer sim. Se
  // `subscriptionAccess` mudar de opiniao sobre "active", isto quebra aqui e
  // nao no cliente que ficou sem acesso depois de o admin clicar em conceder.
  assert.deepEqual(
    subscriptionAccess(
      { status: row.status, stripeStatus: null, periodEnd: null },
      AGORA,
    ),
    { grantsPlan: true, state: "active" },
  );
});

test("concessao preserva o metadata que ja existia", () => {
  const row = buildManualGrant({
    tenantId: "t1",
    planId: "p1",
    adminUserId: ADMIN,
    currentMetadata: { stripe_status: "incomplete_expired", outra: 1 },
    now: AGORA,
  });

  // `stripe_status` e lido por `subscriptionAccess` no ramo `unpaid`. Apagar
  // aqui transformaria um boleto pendente em inadimplente na proxima leitura.
  assert.equal(row.metadata.stripe_status, "incomplete_expired");
  assert.equal(row.metadata.outra, 1);
  assert.deepEqual(row.metadata.manual_grant, {
    granted_by: ADMIN,
    granted_at: AGORA.toISOString(),
    reason: null,
  });
});

test("metadata invalido no jsonb nao vira spread silencioso", () => {
  for (const invalido of ["texto", 42, ["a"], null]) {
    const row = buildManualGrant({
      tenantId: "t1",
      planId: "p1",
      adminUserId: ADMIN,
      currentMetadata: invalido,
      now: AGORA,
    });
    assert.ok(row.metadata.manual_grant, `metadata quebrou com ${JSON.stringify(invalido)}`);
  }
});

test("razao e aparada e limitada", () => {
  const row = buildManualGrant({
    tenantId: "t1",
    planId: "p1",
    adminUserId: ADMIN,
    reason: `  ${"x".repeat(400)}  `,
    now: AGORA,
  });
  const trail = row.metadata.manual_grant as { reason: string };
  assert.equal(trail.reason.length, 300);

  const vazia = buildManualGrant({
    tenantId: "t1",
    planId: "p1",
    adminUserId: ADMIN,
    reason: "   ",
    now: AGORA,
  });
  assert.equal((vazia.metadata.manual_grant as { reason: string | null }).reason, null);
});

test("revogacao NAO concede plano e mantem o rastro de quem concedeu", () => {
  const concedido = buildManualGrant({
    tenantId: "t1",
    planId: "p1",
    adminUserId: ADMIN,
    reason: "cortesia",
    now: AGORA,
  });

  const depois = new Date("2026-10-01T12:00:00.000Z");
  const row = buildManualRevoke({
    adminUserId: OUTRO,
    currentMetadata: concedido.metadata,
    now: depois,
  });

  assert.equal(
    subscriptionAccess({ status: row.status, stripeStatus: null, periodEnd: null }, depois)
      .grantsPlan,
    false,
  );
  assert.deepEqual(row.metadata.manual_grant, {
    granted_by: ADMIN,
    granted_at: AGORA.toISOString(),
    reason: "cortesia",
    revoked_by: OUTRO,
    revoked_at: depois.toISOString(),
  });
});

test("revogar concessao antiga nao leva adiante o e-mail de quem concedeu", () => {
  const depois = new Date("2026-10-01T12:00:00.000Z");
  const row = buildManualRevoke({
    adminUserId: OUTRO,
    currentMetadata: {
      stripe_status: "canceled",
      manual_grant: { granted_by: "antiga@exemplo.test", granted_at: AGORA.toISOString(), reason: "cortesia" },
    },
    now: depois,
  });

  assert.deepEqual(row.metadata, {
    stripe_status: "canceled",
    manual_grant: {
      granted_at: AGORA.toISOString(),
      reason: "cortesia",
      revoked_by: OUTRO,
      revoked_at: depois.toISOString(),
    },
  });
});

test("revogar e recusado com assinatura viva no Stripe: o webhook desfaria e o cartao seguiria cobrado", () => {
  const viva = { stripe_subscription_id: "sub_1", metadata: { stripe_status: "active" } };
  assert.equal(revokeBlockedByStripe(viva), true);
  assert.equal(revokeBlockedByStripe({ ...viva, metadata: { stripe_status: "past_due" } }), true);

  // Concessao manual por cima de assinatura que ja morreu: revogar e legitimo.
  assert.equal(revokeBlockedByStripe({ ...viva, metadata: { stripe_status: "canceled" } }), false);
  assert.equal(revokeBlockedByStripe({ ...viva, metadata: { stripe_status: "incomplete_expired" } }), false);
  // Concessao manual pura, sem Stripe; e metadata que nao e objeto.
  assert.equal(revokeBlockedByStripe({ stripe_subscription_id: null, metadata: { manual_grant: {} } }), false);
  assert.equal(revokeBlockedByStripe({ stripe_subscription_id: "sub_1", metadata: "lixo" }), false);
});
