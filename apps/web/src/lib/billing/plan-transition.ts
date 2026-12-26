/**
 * Quando um evento do Stripe muda o que o plano liga. Contrato 3 de `docs/superpowers/specs/2026-12-26-planos-p-m-g-design.md`.
 * Puro: recebe a linha de `subscriptions` de antes e a que vai entrar.
 */

/** O que a decisão lê da linha gravada. */
export type SavedSubscription = {
  planId: string;
  stripeSubscriptionId: string | null;
  status: string;
  stripeEventCreatedAt: string | null;
};

export type PlanTransition = { apply: "plan"; planId: string } | { apply: "none" } | null;

/**
 * `null` = nada muda: renovação, `past_due` e a volta dele, evento atrasado.
 *
 * `takesTheRow`: a assinatura retoma a linha que outra ocupava (a vencedora de dois testes). Se ela já está cancelada, o que a
 * outra ligou tem de sair, mesmo que a linha não seja dela.
 */
export function planTransition(
  saved: SavedSubscription | null,
  next: { planId: string; stripeSubscriptionId: string; status: string; stripeEventCreatedAt: string },
  { takesTheRow = false }: { takesTheRow?: boolean } = {},
): PlanTransition {
  // O banco também descarta a escrita mais velha (`subscriptions_reject_stale_event`). Empate passa, aqui e lá.
  if (saved?.stripeEventCreatedAt && Date.parse(next.stripeEventCreatedAt) < Date.parse(saved.stripeEventCreatedAt)) return null;
  const sameSubscription = saved?.stripeSubscriptionId === next.stripeSubscriptionId;
  if (next.status === "canceled") {
    return saved && saved.status !== "canceled" && (sameSubscription || takesTheRow) ? { apply: "none" } : null;
  }
  return sameSubscription && saved?.planId === next.planId ? null : { apply: "plan", planId: next.planId };
}
