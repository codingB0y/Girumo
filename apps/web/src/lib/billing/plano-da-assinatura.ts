import type Stripe from "stripe";

/**
 * Qual plano é uma assinatura do Stripe: o do preço que ela cobra. O `metadata` é o da compra e não muda quando a loja
 * troca de preço no portal, então só vale quando o preço não está no catálogo.
 */

export type PlanoDoPreco = {
  id: string;
  code: string;
  name: string;
  active: boolean;
  sort_order: number | null;
};

/** Todas as linhas de `plans` com o `stripe_price_id`: não há índice único. */
export type PlanByPrice = (priceId: string) => Promise<{ plans: PlanoDoPreco[]; error: string | null }>;

export type PlanoDaAssinatura = {
  planId: string | null;
  planCode: string | null;
  /** Só quando o preço achou o plano. */
  planName: string | null;
  error: string | null;
};

/** Ativas antes; depois `sort_order` (nulo no fim) e id. */
function melhor(a: PlanoDoPreco, b: PlanoDoPreco): number {
  if (a.active !== b.active) return a.active ? -1 : 1;
  const x = a.sort_order ?? Number.MAX_SAFE_INTEGER;
  const y = b.sort_order ?? Number.MAX_SAFE_INTEGER;
  return x - y || a.id.localeCompare(b.id);
}

export async function planoDaAssinatura(
  subscription: Stripe.Subscription,
  planByPrice: PlanByPrice,
): Promise<PlanoDaAssinatura> {
  const doMetadata = {
    planId: subscription.metadata.plan_id || null,
    planCode: subscription.metadata.plan_code || null,
    planName: null,
    error: null,
  };
  const priceId = subscription.items.data[0]?.price.id;
  if (!priceId) return doMetadata;

  const { plans, error } = await planByPrice(priceId);
  // "Não consegui ler" não é "não achei": quem chama devolve 5xx e o Stripe reenvia.
  if (error) return { planId: null, planCode: null, planName: null, error };

  const plano = plans.find((p) => p.id === doMetadata.planId) ?? [...plans].sort(melhor)[0];
  if (!plano) return doMetadata;
  return { planId: plano.id, planCode: plano.code, planName: plano.name, error: null };
}

/** O código e o nome para avisar a loja: os do plano do preço; sem ele, os que o metadata traz. */
export async function nomeDoPlanoDaAssinatura(
  subscription: Stripe.Subscription,
  planByPrice: PlanByPrice,
  nomePorId: (planId: string) => Promise<{ name: string | null; error: string | null }>,
): Promise<{ code: string | null; name: string | null; error: string | null }> {
  const plano = await planoDaAssinatura(subscription, planByPrice);
  const code = plano.planCode;
  if (plano.error || plano.planName || !plano.planId) return { code, name: plano.planName, error: plano.error };
  return { code, ...(await nomePorId(plano.planId)) };
}
