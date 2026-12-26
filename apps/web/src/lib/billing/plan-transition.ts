/**
 * Quando um evento do Stripe muda o que o plano liga. Contrato 3 de `docs/superpowers/specs/2026-12-26-planos-p-m-g-design.md`.
 * Puro: recebe a linha de `subscriptions` de antes e a que vai entrar.
 */

/** O que a decisão lê da linha gravada. */
export type SavedSubscription = {
  planId: string;
  stripeSubscriptionId: string | null;
  stripePriceId: string | null;
  status: string;
  stripeEventCreatedAt: string | null;
};

/**
 * `rowFix`: a assinatura e o preço são os de antes, e só o plano da linha estava errado (troca feita no portal quando o plano
 * vinha do metadata). A loja não trocou de nada agora: a de antes, com lista nula, fica como está.
 */
export type PlanTransition = { apply: "plan"; planId: string; rowFix: boolean } | { apply: "none" } | null;

type NextSubscription = { planId: string; stripeSubscriptionId: string; stripePriceId: string | null; status: string; stripeEventCreatedAt: string };

/** O banco também descarta a escrita mais velha (`subscriptions_reject_stale_event`). Empate passa, aqui e lá. */
export function isStale(saved: SavedSubscription | null, next: Pick<NextSubscription, "stripeEventCreatedAt">): boolean {
  return !!saved?.stripeEventCreatedAt && Date.parse(next.stripeEventCreatedAt) < Date.parse(saved.stripeEventCreatedAt);
}

/**
 * `null` = nada muda: renovação, `past_due` e a volta dele, evento atrasado.
 *
 * `takesTheRow`: a assinatura retoma a linha que outra ocupava (a vencedora de dois testes). Se ela já está cancelada, o que a
 * outra ligou tem de sair, mesmo que a linha não seja dela.
 */
export function planTransition(
  saved: SavedSubscription | null,
  next: NextSubscription,
  { takesTheRow = false }: { takesTheRow?: boolean } = {},
): PlanTransition {
  if (isStale(saved, next)) return null;
  const sameSubscription = saved?.stripeSubscriptionId === next.stripeSubscriptionId;
  if (next.status === "canceled") {
    // Sem linha: o "assinou" pode ter ligado as funções e caído antes de gravar.
    if (!saved) return { apply: "none" };
    return saved.status !== "canceled" && (sameSubscription || takesTheRow) ? { apply: "none" } : null;
  }
  if (sameSubscription && saved?.planId === next.planId) return null;
  return { apply: "plan", planId: next.planId, rowFix: sameSubscription && saved?.stripePriceId === next.stripePriceId };
}
