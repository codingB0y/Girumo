import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

import { precoCobrado } from "./preco-cobrado";
import type { TrialFacts } from "./trial";

/**
 * Os fatos que decidem o teste grátis de um tenant.
 *
 * Erro de leitura SOBE: em caminho de cobrança, "não consegui ler" virar "nunca
 * testou" entregaria um segundo teste de graça — é o mesmo defeito de forma que
 * `getTenantLimits` já teve.
 */
export async function readTrialFacts(supabase: SupabaseClient, tenantId: string): Promise<TrialFacts> {
  const [org, sub] = await Promise.all([
    supabase
      .from("organizations")
      .select("trial_subscription_id")
      .eq("id", tenantId)
      .eq("tenant_id", tenantId)
      .maybeSingle(),
    supabase
      .from("subscriptions")
      .select("status, stripe_subscription_id, current_period_end, cancel_at_period_end, metadata, plans(code, name, price_cents)")
      .eq("tenant_id", tenantId)
      .maybeSingle(),
  ]);

  if (org.error) throw org.error;
  if (sub.error) throw sub.error;

  // Sem a linha da organização não há como saber se já testou: "nunca testou" seria chute.
  if (!org.data) throw new Error(`organizacao ${tenantId} nao encontrada`);

  const linha = sub.data;
  const plano = (linha?.plans ?? null) as { code?: string | null; name?: string | null; price_cents?: number | null } | null;
  const meta = (linha?.metadata ?? null) as { cancel_reason?: string | null } | null;

  return {
    trialSubscriptionId: (org.data?.trial_subscription_id as string | null | undefined) ?? null,
    subscription: linha
      ? {
          status: (linha.status as string | null) ?? null,
          stripeSubscriptionId: (linha.stripe_subscription_id as string | null) ?? null,
          periodEnd: (linha.current_period_end as string | null) ?? null,
          cancelReason: meta?.cancel_reason ?? null,
          planCode: plano?.code ?? null,
          planName: plano?.name ?? null,
          priceCents: precoCobrado(linha, plano?.price_cents),
          cancelAtPeriodEnd: linha.cancel_at_period_end === true,
        }
      : null,
  };
}
