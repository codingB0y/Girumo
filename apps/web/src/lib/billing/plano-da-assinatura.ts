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

/** O que `subscriptions` guarda da loja, com o código do plano da linha. */
export type LinhaAtual = {
  plan_id: string;
  plan_code: string | null;
  stripe_subscription_id: string | null;
  stripe_price_id: string | null;
  metadata: unknown;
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

/**
 * A linha responde pela assinatura? Precisa ser a mesma assinatura, no mesmo preço, e o plano tem de ser o que o webhook
 * gravou: a concessão à mão troca `plan_id` por cima da assinatura, mas não o `plan_code` do metadata.
 */
function valeParaEsta(linha: LinhaAtual, subscriptionId: string, priceId: string): boolean {
  const gravado = metadataBase(linha.metadata).plan_code;
  return (
    linha.stripe_subscription_id === subscriptionId &&
    linha.stripe_price_id === priceId &&
    typeof gravado === "string" &&
    linha.plan_code !== null &&
    normalizePlanCode(gravado) === normalizePlanCode(linha.plan_code)
  );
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
  if (!atual.linha || !valeParaEsta(atual.linha, subscription.id, priceId)) return doMetadata;
  return { planId: atual.linha.plan_id, planCode: atual.linha.plan_code, planName: null, error: null };
}

/** O nome para avisar a loja: o do plano do preço; sem ele, o do id achado. */
export async function nomeDoPlanoDaAssinatura(
  subscription: Stripe.Subscription,
  planByPrice: PlanByPrice,
  lerLinhaAtual: LerLinhaAtual,
  nomePorId: (planId: string) => Promise<{ name: string | null; error: string | null }>,
): Promise<{ name: string | null; error: string | null }> {
  const plano = await planoDaAssinatura(subscription, planByPrice, lerLinhaAtual);
  if (plano.error || plano.planName || !plano.planId) return { name: plano.planName, error: plano.error };
  return nomePorId(plano.planId);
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

export function linhaAtualDaLoja(supabase: SupabaseClient, tenantId: string): LerLinhaAtual {
  return async () => {
    const { data, error } = await supabase
      .from("subscriptions")
      .select("plan_id, stripe_subscription_id, stripe_price_id, metadata, plans(code)")
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (error) return { linha: null, error: error.message };
    if (!data) return { linha: null, error: null };
    const { plans, ...linha } = data;
    return { linha: { ...linha, plan_code: (plans as unknown as { code: string } | null)?.code ?? null }, error: null };
  };
}
