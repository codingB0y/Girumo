import { planByCode } from "@/lib/billing/plan-catalog";
import { fechadoComAGente } from "@/lib/billing/plan-display";
import {
  subscriptionAccess,
  subscriptionNotice,
  type SubscriptionAccess,
  type SubscriptionState,
} from "@/lib/billing/subscription-access";

/**
 * Os campos de `GET /api/subscription` que decidem o que a aba Plano diz.
 *
 * A rota só manda o que as telas usam: campo novo aqui tem de entrar lá. Sem `metadata`
 * e `current_period_end` não dá para separar boleto emitido (que CONCEDE acesso) de
 * cobrança falhada; sem `cancel_at_period_end`, o teste cancelado no portal (termina
 * sem cobrar) vira o teste que cobra no 8º dia — e a tela anuncia uma cobrança que
 * não vem.
 */
export type LinhaDaAssinatura = {
  status?: string;
  metadata?: { stripe_status?: string | null; cancel_reason?: string | null } | null;
  current_period_end?: string | null;
  cancel_at_period_end?: boolean | null;
};

export type EstadoDoPlano = SubscriptionAccess & { recado: string };

/**
 * Linha carregada → acesso e frase da aba Plano.
 *
 * Fora da página para ser testado: os campos do `subscriptionAccess` são opcionais,
 * então esquecer um deles compila — e esquecer `cancel_at_period_end` ou o fim do
 * período no recado faria Configurações anunciar a 1ª cobrança a quem já cancelou.
 */
export function estadoDoPlano(sub: LinhaDaAssinatura | null, agora: Date): EstadoDoPlano | null {
  if (!sub) return null;
  const periodEnd = sub.current_period_end ?? null;
  const acesso = subscriptionAccess(
    {
      status: sub.status ?? null,
      stripeStatus: sub.metadata?.stripe_status ?? null,
      periodEnd,
      cancelReason: sub.metadata?.cancel_reason ?? null,
      cancelAtPeriodEnd: sub.cancel_at_period_end ?? null,
    },
    agora,
  );
  return { ...acesso, recado: subscriptionNotice(acesso.state, periodEnd) };
}

/**
 * A loja está no plano fechado com a gente: subir, descer ou passar do teto é conversa. Pagamento atrasado também conta: a
 * assinatura segue viva no Stripe e o checkout recusaria qualquer outra. Só a cancelada volta a assinar sozinha.
 */
export function estaNoFechado(codigo: string | null, vigente: boolean, estado: SubscriptionState | null): boolean {
  return fechadoComAGente(codigo) && (vigente || estado === "payment_failed" || estado === "pending_expired");
}

/** Estados em que não sobra assinatura para trocar: aí ela assina de novo, pelo checkout. */
const SEM_ASSINATURA: ReadonlySet<SubscriptionState> = new Set(["none", "canceled", "trial_card_reused"]);

/** A loja está no P ou no M e tem o que trocar? Quem confere de verdade é `GET /api/billing/trocar`, que lê o Stripe. */
export function trocaNoPainel(codigo: string | null, estado: SubscriptionState | null): boolean {
  return planByCode(codigo)?.sale === "trial" && estado !== null && !SEM_ASSINATURA.has(estado);
}
