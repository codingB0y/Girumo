import { PLAN_CATALOG, type CatalogPlan, type PlanFeature } from "./plan-catalog";

/**
 * O que muda na loja quando o plano muda. Contrato 3 de `docs/superpowers/specs/2026-12-26-planos-p-m-g-design.md`. Puro:
 * quem lê e grava é `apply-plan.ts`.
 *
 * A lista (`tenant_settings.plan_features`) separa o que o plano deu do que o admin ligou à mão: só o que está nela o
 * plano pode desligar. Nula é loja de antes desta regra.
 */

/** Os recursos que têm chave própria em `tenant_settings`. Os outros existem só na lista. */
export const SWITCHES = ["journey", "chat", "instagram"] as const satisfies readonly PlanFeature[];
export type Switch = (typeof SWITCHES)[number];

export type PlanFeaturesInput = {
  /** `null` = a loja ficou sem plano. */
  plan: Pick<CatalogPlan, "features"> | null;
  switches: Readonly<Record<Switch, boolean>>;
  /** Como está no banco: nome que o catálogo não conhece mais sai na próxima troca. */
  current: readonly string[] | null;
  /** Há add-on de Instagram sendo pago à parte? */
  instagramAddonLive: boolean;
};

export type PlanFeaturesChange = {
  features: PlanFeature[] | null;
  /** Só o que muda de verdade: chave que já está como deve não entra. */
  turnOn: Switch[];
  turnOff: Switch[];
};

/** Do menor para o maior tamanho, sem repetir: a lista sai sempre na mesma ordem. */
const ALL_FEATURES = PLAN_CATALOG[PLAN_CATALOG.length - 1].features;

const isSwitch = (feature: PlanFeature): feature is Switch => (SWITCHES as readonly PlanFeature[]).includes(feature);

export function planFeaturesChange({ plan, switches, current, instagramAddonLive }: PlanFeaturesInput): PlanFeaturesChange {
  // Cancelar não põe trava em loja de antes.
  if (!plan && current === null) return { features: null, turnOn: [], turnOff: [] };

  const change = { features: [] as PlanFeature[], turnOn: [] as Switch[], turnOff: [] as Switch[] };
  for (const feature of ALL_FEATURES) {
    const listed = current?.includes(feature) ?? false;
    if (plan?.features.includes(feature)) {
      // Ligada fora da lista é "à mão", e continua sendo: o plano que sair depois não a desliga. O Instagram entra
      // sempre, senão o fim do add-on o desligaria em quem passou a tê-lo no plano.
      const byHand = isSwitch(feature) && feature !== "instagram" && switches[feature] && !listed;
      if (!byHand) change.features.push(feature);
      if (isSwitch(feature) && !switches[feature]) change.turnOn.push(feature);
    } else if (listed && isSwitch(feature) && switches[feature] && !(feature === "instagram" && instagramAddonLive)) {
      change.turnOff.push(feature);
    }
  }
  return change;
}
