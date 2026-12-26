import type { Limits } from "./capability-limits";

/**
 * Os três tamanhos da Girumo: quanto cada um custa, quanto cabe e o que liga. Contrato em
 * `docs/superpowers/specs/2026-12-26-planos-p-m-g-design.md`. Puro (sem "server-only"): a página pública lê daqui.
 *
 * `code` é o do banco e do Stripe e não muda com o nome: quem já assina continua na mesma linha de `plans`. O preço é o
 * de quem entra agora; o de quem já paga vem da assinatura dela, nunca desta lista.
 */

export type PlanSize = "p" | "m" | "g";

export type PlanCode = "ESSENCIAL" | "GROWTH" | "PERFORMANCE_MAX";

/** O que um tamanho liga além do que os três têm. */
export type PlanFeature =
  /** Origem do pedido, ficha da cliente e funil (Jornada). */
  | "journey"
  /** Quanto cada anúncio gastou, vendeu e voltou. */
  | "ads"
  /** Os modelos de site além da página do grupo, que vem em todos. */
  | "full_site"
  | "chat"
  | "yampi"
  | "instagram"
  | "bling"
  /** Lista de compradoras para o Google Ads e a Meta. */
  | "audiences";

export type CatalogPlan = {
  code: PlanCode;
  size: PlanSize;
  name: string;
  priceCents: number;
  /** Negativo = sem teto, a convenção de `resolveLimitCheck`. */
  limits: Readonly<Required<Limits>>;
  features: readonly PlanFeature[];
  /** `trial`: ela assina sozinha, com teste. `assisted`: fechado com a gente, sem botão de assinar. */
  sale: "trial" | "assisted";
};

/** Grupo, pessoa e campanha não têm teto em nenhum tamanho: o preço não sobe porque a loja cresceu. */
const NO_CAP = { funnels: -1, contacts: -1, campaigns: -1 } as const;

const M_FEATURES = ["journey", "ads", "full_site", "chat", "yampi"] as const;

/** Do menor para o maior. */
export const PLAN_CATALOG: readonly [CatalogPlan, CatalogPlan, CatalogPlan] = [
  {
    code: "ESSENCIAL",
    size: "p",
    name: "Grupos",
    priceCents: 19_700,
    limits: { ...NO_CAP, uploads_mb: 5 * 1024, team_members: 3, whatsapp_instances: 1 },
    features: [],
    sale: "trial",
  },
  {
    code: "GROWTH",
    size: "m",
    name: "Grupos e anúncio",
    priceCents: 29_700,
    limits: { ...NO_CAP, uploads_mb: 20 * 1024, team_members: 10, whatsapp_instances: 2 },
    features: M_FEATURES,
    sale: "trial",
  },
  {
    code: "PERFORMANCE_MAX",
    size: "g",
    name: "Tudo montado",
    priceCents: 69_700,
    limits: { ...NO_CAP, uploads_mb: 50 * 1024, team_members: 50, whatsapp_instances: 2 },
    features: [...M_FEATURES, "instagram", "bling", "audiences"],
    sale: "assisted",
  },
];

/** `null` para código que não é de um tamanho à venda (o antigo FREE, por exemplo). */
export function planByCode(code: string | null | undefined): CatalogPlan | null {
  return PLAN_CATALOG.find((plan) => plan.code === code) ?? null;
}

/** Aceita a letra como vem da URL (`?plano=m`). Qualquer outra coisa é `null`. */
export function planBySize(size: string | null | undefined): CatalogPlan | null {
  const letter = size?.trim().toLowerCase();
  return PLAN_CATALOG.find((plan) => plan.size === letter) ?? null;
}

/** "M · Grupos e anúncio": o nome inteiro, igual ao que o banco guarda em `plans.name`. */
export function planLabel(plan: Pick<CatalogPlan, "size" | "name">): string {
  return `${plan.size.toUpperCase()} · ${plan.name}`;
}

/** "plano M": dentro de frase e onde o nome inteiro não cabe. */
export function planShortLabel(plan: Pick<CatalogPlan, "size">): string {
  return `plano ${plan.size.toUpperCase()}`;
}
