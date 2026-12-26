import { dadoAMao, metadataBase, type ManualGrantTrail } from "./manual-grant";
import { planByCode, PLAN_CATALOG, type CatalogPlan } from "./plan-catalog";

/**
 * Montagem do G: quem pode abrir e o que é preciso guardar para desfazer. Puro: quem lê e grava é `setup-order.ts`.
 *
 * Nada é criado no Stripe antes do ok da dona, nem assinatura em teste: `trial_end` cobra sozinho no fim.
 */

export const G_PLAN: CatalogPlan = PLAN_CATALOG[2];
export const SETUP_REASON = "montagem do G";
export const SETUP_DAYS = 30;
export const SETUP_WARN_DAYS = 5;
const DAY_MS = 86_400_000;

export type SetupClosedReason = "paga" | "sem_ok" | "cancelada";

/** A linha de `subscriptions` como a montagem precisa dela. */
export type SetupSubscription = {
  plan_id: string;
  plan_code: string | null;
  status: string;
  stripe_subscription_id: string | null;
  cancel_at_period_end: boolean | null;
  canceled_at: string | null;
  metadata: unknown;
};

/** O que fica em `setup_orders.previous_subscription`. */
export type PreviousSubscription = {
  plan_id: string;
  status: string;
  /** Quem pagava no Stripe quando abriu. O que ela paga vem da linha de agora, nunca daqui. */
  stripe: boolean;
  cancel_at_period_end: boolean;
  canceled_at: string | null;
  manual_grant: ManualGrantTrail | null;
};

const STRIPE_DEAD: ReadonlySet<string> = new Set(["canceled", "incomplete_expired"]);

/**
 * Há assinatura no Stripe que cobra, ou ainda pode cobrar? Linha antiga sem `stripe_status` conta como viva, a menos que o
 * plano tenha sido dado à mão por cima: na dúvida, a montagem não mexe em `subscriptions`. Linha cancelada é morta mesmo com
 * o `stripe_status` de antes: `encerrar-loja.ts` a grava assim, e o webhook só acerta o resto depois.
 */
export function stripeLive(sub: Pick<SetupSubscription, "stripe_subscription_id" | "status" | "metadata"> | null): boolean {
  if (!sub?.stripe_subscription_id || sub.status === "canceled") return false;
  const raw = metadataBase(sub.metadata).stripe_status;
  if (typeof raw === "string") return !STRIPE_DEAD.has(raw);
  return !dadoAMao(sub.metadata);
}

export type OpenDecision = { kind: "manual" } | { kind: "stripe" } | { kind: "refuse"; error: string };

export function openDecision(i: { storeClosed: boolean; subscription: SetupSubscription | null }): OpenDecision {
  if (i.storeClosed) return { kind: "refuse", error: "Esta loja está encerrada. Reative antes de abrir a montagem." };
  const sub = i.subscription;
  if (!sub || !stripeLive(sub)) return { kind: "manual" };
  const raw = metadataBase(sub.metadata).stripe_status;
  const status = typeof raw === "string" ? raw : sub.status;
  if (status !== "active" && status !== "trialing") {
    return { kind: "refuse", error: "Esta loja tem cobrança pendente. Resolva o pagamento no Stripe antes de abrir a montagem." };
  }
  if (sub.cancel_at_period_end) {
    return { kind: "refuse", error: "A dona marcou o cancelamento da assinatura. Ela precisa desfazer no portal antes da montagem." };
  }
  // Plano dado à mão por cima de uma assinatura troca só a linha: o que ela paga ficou no metadata.
  const paid = dadoAMao(sub.metadata) ? String(metadataBase(sub.metadata).plan_code ?? "") : sub.plan_code;
  if (planByCode(paid)?.size === "g") return { kind: "refuse", error: "Esta loja já paga o G." };
  return { kind: "stripe" };
}

export function previousSubscription(sub: SetupSubscription | null): PreviousSubscription | null {
  if (!sub) return null;
  const trail = metadataBase(sub.metadata).manual_grant;
  return {
    plan_id: sub.plan_id,
    status: sub.status,
    stripe: stripeLive(sub),
    cancel_at_period_end: sub.cancel_at_period_end === true,
    canceled_at: sub.canceled_at,
    manual_grant: trail && typeof trail === "object" ? (trail as ManualGrantTrail) : null,
  };
}

/** Para onde a loja volta quando a montagem acaba sem pagamento. */
export type SetupReturn =
  /** Paga no Stripe: fica com os recursos do que paga, e a linha não muda. */
  | { kind: "stripe"; planId: string }
  /** Já tinha plano dado à mão antes da montagem: ele volta como era. */
  | { kind: "previous"; planId: string; previous: PreviousSubscription }
  /** O G à mão acaba, e a loja fica sem plano. */
  | { kind: "revoke" }
  /** Sem plano, e a linha já diz isso. */
  | { kind: "none" };

export function setupReturn(sub: SetupSubscription | null, previous: PreviousSubscription | null): SetupReturn {
  if (sub && stripeLive(sub)) return { kind: "stripe", planId: sub.plan_id };
  if (!sub || sub.status === "canceled") return { kind: "none" };
  if (previous && !previous.stripe && previous.status !== "canceled") return { kind: "previous", planId: previous.plan_id, previous };
  return { kind: "revoke" };
}

export function daysLeft(expiresAt: string, now: Date): number {
  return Math.max(0, Math.ceil((Date.parse(expiresAt) - now.getTime()) / DAY_MS));
}

/** Até quando ela pode dar o ok, no dia de São Paulo. */
export function setupDeadline(expiresAt: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(new Date(expiresAt));
}
