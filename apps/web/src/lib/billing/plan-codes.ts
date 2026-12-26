/**
 * Código canônico de plano, e o catálogo mínimo para semear banco vazio.
 *
 * Vive separado de `plans.ts` porque aquele importa "server-only" e não roda sob
 * `tsx --test` — mesma divisão que existe entre `capability-limits.ts` e
 * `entitlements.ts`. Aqui fica só dado puro e a normalização; o que fala com
 * env var ou com o banco é lá.
 *
 * O motivo de este arquivo existir: o mesmo plano estava escrito de três jeitos
 * no repo, e a divergência falhava **em silêncio** nos dois sentidos, porque
 * `=` em text no Postgres é case-sensitive e o código sempre tratava "não achei"
 * como "não faz nada":
 *
 * - `admin/tenants/create` procurava `code = 'free'`. Produção tem `FREE`, então
 *   o `if (freePlan)` dava falso e a rota criava o tenant **sem assinatura**,
 *   sem erro nenhum. Era a origem das organizações sem subscription.
 * - `admin/seed` gravava `free`/`essencial`/`growth`/`performance` minúsculos e
 *   depois procurava `planIds['free']` — que contra linhas `FREE` dá `undefined`
 *   e caía num `continue`. O seed **nunca criava subscription** em dev nem prod.
 *
 * Enquanto tenant sem assinatura era ilimitado (até o PR #148), nada disso
 * aparecia. Depois que a ausência passou a valer o teto do FREE, virou tenant
 * nascendo com `campaigns: 0` e `team_members: 1`.
 */
import { PLAN_CATALOG, planLabel } from "./plan-catalog";

/**
 * Código canônico do plano de entrada — o gratuito, enquanto ele existiu.
 *
 * Continua aqui depois do paid-first porque `provisionEntrySubscription` ainda
 * procura por ele: a decisão é reversível por desenho, e reativar um plano de
 * entrada tem que ser um UPDATE no catálogo, não um PR. Hoje a busca não acha
 * nada — o FREE está `active = false` nos dois bancos.
 */
export const FREE_PLAN_CODE = "FREE";

export function normalizePlanCode(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
}

/**
 * Catálogo semeado num banco vazio: o do código, no formato de `plans`.
 *
 * **Com `limits`**, que não são opcionais aqui: `plans.limits` é `NOT NULL DEFAULT '{}'`, e `tenantLimitsFrom` respeita
 * `{}` como "sem teto" quando existe assinatura. Semear plano sem `limits` entrega equipe e arquivos ilimitados.
 */
export const SEED_PLAN_CATALOG = PLAN_CATALOG.map((plan) => ({
  code: plan.code,
  name: planLabel(plan),
  price_cents: plan.priceCents,
  limits: { ...plan.limits },
}));
