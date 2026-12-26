import { dadoAMao, metadataBase, revokeBlockedByStripe } from "./manual-grant";

/** Quanto UMA loja paga. O preço de venda é o de `plans`; o desta pode ser outro. */

type Linha = { status: string | null; stripe_subscription_id?: string | null; metadata?: unknown };

/**
 * Plano dado à mão valendo, sem assinatura viva no Stripe cobrando por fora. O webhook nunca apaga o rastro da
 * concessão: sem olhar o status, quem ganhou, depois assinou e cancelou voltaria a parecer presente.
 */
export function soDadoAMao(row: Linha): boolean {
  return row.status === "active" && dadoAMao(row.metadata) && !revokeBlockedByStripe(row);
}

/** Em centavos. `metadata.price_cents` é o que o webhook leu da assinatura. */
export function precoCobrado(row: Linha, precoDoPlano: number | null | undefined): number | null {
  if (soDadoAMao(row)) return 0;
  const guardado = metadataBase(row.metadata).price_cents;
  if (typeof guardado === "number" && Number.isInteger(guardado) && guardado >= 0) return guardado;
  return precoDoPlano ?? null;
}
