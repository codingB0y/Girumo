/**
 * Concessão manual de plano — a cortesia que o admin dá pela tela, sem Stripe.
 *
 * Vive separado da rota porque é decisão de cobrança: `entitlements.ts` lê
 * `subscriptions.status` para decidir teto, então errar o payload aqui libera
 * (ou tranca) plano pago sem passar por nenhum pagamento. E vive fora de
 * `entitlements.ts` porque aquele importa "server-only" e não roda sob
 * `tsx --test`.
 *
 * O que este módulo NÃO faz, de propósito:
 *
 * - **Não inventa prazo.** `subscriptionAccess` concede direto para `active`,
 *   sem olhar `current_period_end`. Gravar uma data de expiração aqui daria
 *   uma falsa sensação de cortesia temporária: o acesso continuaria valendo
 *   depois dela. Concessão manual vale até ser revogada, e a tela diz isso.
 * - **Não toca em `stripe_*`.** Se o tenant já teve assinatura real, o
 *   histórico fica: apagar o `stripe_subscription_id` faria o próximo webhook
 *   do Stripe não achar a linha e criar uma segunda, contra o
 *   `unique(tenant_id)`.
 *
 * Consequência que o admin precisa saber: se existir assinatura Stripe ativa
 * para este tenant, um evento futuro do Stripe sobrescreve o status concedido
 * aqui. `metadata.manual_grant` é o rastro que explica de onde veio o acesso.
 */

/**
 * O que fica registrado em `subscriptions.metadata.manual_grant`. A loja lê esta
 * linha (policy `subscriptions_select_owner_admin`), então quem fez entra pelo id
 * do Auth, nunca pelo e-mail.
 */
export type ManualGrantTrail = {
  /** Ausente quando a concessão revogada era antiga e só tinha o e-mail. */
  granted_by?: string;
  granted_at: string;
  reason: string | null;
  revoked_by?: string;
  revoked_at?: string;
};

/**
 * Metadata é jsonb: nada garante a forma. Um valor não-objeto (string, array,
 * número) viraria spread silencioso e apagaria o `stripe_status` que
 * `subscriptionAccess` lê — por isso a fronteira é validada, não presumida.
 */
export function metadataBase(current: unknown): Record<string, unknown> {
  if (!current || typeof current !== "object" || Array.isArray(current)) return {};
  return { ...(current as Record<string, unknown>) };
}

function limparRazao(reason: string | null | undefined): string | null {
  const t = reason?.trim();
  return t ? t.slice(0, 300) : null;
}

export type ManualGrantRow = {
  tenant_id: string;
  plan_id: string;
  status: "active";
  cancel_at_period_end: false;
  canceled_at: null;
  metadata: Record<string, unknown>;
};

export function buildManualGrant(input: {
  tenantId: string;
  planId: string;
  adminUserId: string;
  reason?: string | null;
  currentMetadata?: unknown;
  now: Date;
}): ManualGrantRow {
  const metadata = metadataBase(input.currentMetadata);
  const trail: ManualGrantTrail = {
    granted_by: input.adminUserId,
    granted_at: input.now.toISOString(),
    reason: limparRazao(input.reason),
  };
  metadata.manual_grant = trail;

  return {
    tenant_id: input.tenantId,
    plan_id: input.planId,
    status: "active",
    // Cortesia não tem cobrança agendada: deixar `cancel_at_period_end` ligado
    // de uma assinatura Stripe anterior faria a tela do lojista anunciar um
    // fim que não existe.
    cancel_at_period_end: false,
    canceled_at: null,
    metadata,
  };
}

/** O plano foi dado à mão, e ninguém revogou. */
export function dadoAMao(metadata: unknown): boolean {
  const rastro = metadataBase(metadataBase(metadata).manual_grant);
  return !!rastro.granted_at && !rastro.revoked_at;
}

/** Status crus do Stripe (`metadata.stripe_status`) em que a assinatura ainda pode cobrar. */
const STRIPE_VIVA: ReadonlySet<string> = new Set([
  "active",
  "trialing",
  "past_due",
  "unpaid",
  "incomplete",
  "paused",
]);

/**
 * Revogar só mexe no banco. Com assinatura viva no Stripe — paga, ou a cortesia
 * de `courtesy.ts` —, o próximo evento do webhook regrava `active` e o cartão
 * segue sendo cobrado: o admin acharia que encerrou algo que continua.
 */
export function revokeBlockedByStripe(row: {
  stripe_subscription_id?: string | null;
  metadata?: unknown;
}): boolean {
  if (!row.stripe_subscription_id) return false;
  const status = metadataBase(row.metadata).stripe_status;
  return typeof status === "string" && STRIPE_VIVA.has(status);
}

export type ManualRevokeRow = {
  status: "canceled";
  canceled_at: string;
  metadata: Record<string, unknown>;
};

/**
 * Revoga a cortesia. `plan_id` fica: é histórico de qual plano foi concedido, e
 * a coluna é NOT NULL — zerar exigiria escolher outro plano arbitrário.
 */
export function buildManualRevoke(input: {
  /** `null`: acabou sozinha (a montagem do G que venceu sem ok). */
  adminUserId: string | null;
  currentMetadata?: unknown;
  now: Date;
}): ManualRevokeRow {
  const metadata = metadataBase(input.currentMetadata);
  const base = metadataBase(metadata.manual_grant);
  // Rastro antigo tem o e-mail do admin no lugar do id: não volta para a linha.
  if (String(base.granted_by).includes("@")) delete base.granted_by;

  metadata.manual_grant = {
    ...base,
    ...(input.adminUserId ? { revoked_by: input.adminUserId } : {}),
    revoked_at: input.now.toISOString(),
  };

  return { status: "canceled", canceled_at: input.now.toISOString(), metadata };
}
