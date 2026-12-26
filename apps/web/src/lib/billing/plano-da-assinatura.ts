import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";

import { metadataBase } from "./manual-grant";
import { normalizePlanCode } from "./plan-codes";

/**
 * Qual plano é uma assinatura do Stripe, nesta ordem:
 *
 * 1. o de `plans` com o preço que ela cobra;
 * 2. preço que saiu do catálogo: o que a loja já tem, se nada mudou na assinatura desde então;
 * 3. o `metadata` da compra, que não muda quando a loja troca de preço no portal.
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

/** O que o webhook gravou na linha da loja: de que assinatura, em que preço e que plano. */
export type LinhaAtual = {
  stripe_subscription_id: string | null;
  stripe_price_id: string | null;
  plano: { id: string; code: string } | null;
};

/** Só é chamada quando o preço não está no catálogo. */
export type LerLinhaAtual = () => Promise<{ linha: LinhaAtual | null; error: string | null }>;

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
  lerLinhaAtual: LerLinhaAtual,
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
  if (plano) return { planId: plano.id, planCode: plano.code, planName: plano.name, error: null };

  const atual = await lerLinhaAtual();
  if (atual.error) return { planId: null, planCode: null, planName: null, error: atual.error };
  const { linha } = atual;
  // Outra assinatura, ou preço que mudou desde então: o plano gravado não responde por este.
  if (!linha?.plano || linha.stripe_subscription_id !== subscription.id || linha.stripe_price_id !== priceId) return doMetadata;
  return { planId: linha.plano.id, planCode: linha.plano.code, planName: null, error: null };
}

/** O código e o nome para avisar a loja: os do plano do preço; sem ele, os que o metadata traz. */
export async function nomeDoPlanoDaAssinatura(
  subscription: Stripe.Subscription,
  planByPrice: PlanByPrice,
  lerLinhaAtual: LerLinhaAtual,
  nomePorId: (planId: string) => Promise<{ name: string | null; error: string | null }>,
): Promise<{ code: string | null; name: string | null; error: string | null }> {
  const plano = await planoDaAssinatura(subscription, planByPrice, lerLinhaAtual);
  const code = plano.planCode;
  if (plano.error || plano.planName || !plano.planId) return { code, name: plano.planName, error: plano.error };
  return { code, ...(await nomePorId(plano.planId)) };
}

/** `plans` é catálogo global: sem filtro de tenant, de propósito (ver /api/plans). */
export function planosPeloPreco(supabase: SupabaseClient): PlanByPrice {
  return async (priceId) => {
    const { data, error } = await supabase
      .from("plans")
      .select("id, code, name, active, sort_order")
      .eq("stripe_price_id", priceId);
    return { plans: data ?? [], error: error?.message ?? null };
  };
}

/**
 * O plano sai do `plan_code` do metadata, e não de `plan_id`: a concessão à mão troca o segundo por cima de uma assinatura
 * que segue cobrando o plano dela.
 */
export function linhaAtualDaLoja(supabase: SupabaseClient, tenantId: string): LerLinhaAtual {
  return async () => {
    const { data: linha, error } = await supabase
      .from("subscriptions")
      .select("stripe_subscription_id, stripe_price_id, metadata")
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (error) return { linha: null, error: error.message };
    if (!linha) return { linha: null, error: null };

    const { data: plano, error: planoError } = await supabase
      .from("plans")
      .select("id, code")
      .eq("code", normalizePlanCode(metadataBase(linha.metadata).plan_code))
      .maybeSingle();
    if (planoError) return { linha: null, error: planoError.message };
    const { stripe_subscription_id, stripe_price_id } = linha;
    return { linha: { stripe_subscription_id, stripe_price_id, plano }, error: null };
  };
}
