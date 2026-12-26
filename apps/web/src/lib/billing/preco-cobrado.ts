import { dadoAMao, metadataBase, revokeBlockedByStripe } from "./manual-grant";

/** Quanto UMA loja paga. O preço de venda é o de `plans`; o desta pode ser outro. */

type Linha = { stripe_subscription_id?: string | null; metadata?: unknown };

/** Plano dado à mão, sem assinatura viva no Stripe cobrando por fora. */
export function soDadoAMao(row: Linha): boolean {
  return dadoAMao(row.metadata) && !revokeBlockedByStripe(row);
}

/** Em centavos. `metadata.price_cents` é o que o webhook leu da assinatura. */
export function precoCobrado(row: Linha, precoDoPlano: number | null | undefined): number | null {
  if (soDadoAMao(row)) return 0;
  const guardado = metadataBase(row.metadata).price_cents;
  if (typeof guardado === "number" && Number.isInteger(guardado) && guardado >= 0) return guardado;
  return precoDoPlano ?? null;
}
