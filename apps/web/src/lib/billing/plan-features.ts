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

export type SetupUndoInput = PlanFeaturesInput & {
  /** A lista de antes da montagem, nula inclusive. */
  previous: readonly string[] | null;
  /** O plano de agora é o mesmo de quando a montagem abriu. */
  samePlan: boolean;
  /** Havia plano quando a montagem abriu. Sem ele, o plano de agora é a primeira compra, e vale por inteiro. */
  hadPlan: boolean;
  /** O Instagram estava ligado à mão antes da montagem. */
  instagramByHand: boolean;
};

/**
 * O que muda quando a montagem do G acaba sem pagamento. Mesmo plano de antes: a lista volta a ser a que era, e desliga só o
 * que o G tinha ligado. Trocou de plano no meio: vale o plano novo. Nos dois casos, lista que era nula volta nula, e a loja
 * de antes não sai com trava que não tinha. A exceção é quem não tinha plano e assinou no meio: essa comprou, e não é de antes.
 */
export function setupUndoChange({ previous, samePlan, hadPlan, instagramByHand, ...i }: SetupUndoInput): PlanFeaturesChange {
  const keepsInstagram = instagramByHand || i.instagramAddonLive;
  if (!samePlan) {
    const change = planFeaturesChange(i);
    return {
      features: previous === null && (hadPlan || !i.plan) ? null : (change.features ?? []),
      turnOn: change.turnOn,
      turnOff: change.turnOff.filter((s) => !(s === "instagram" && keepsInstagram)),
    };
  }
  const listed = (feature: string): boolean => i.current?.includes(feature) ?? false;
  return {
    // Chave que o admin mexeu durante a montagem saiu da lista: é "à mão", e continua sendo.
    features: previous === null ? null : ALL_FEATURES.filter((f) => previous.includes(f) && (!isSwitch(f) || listed(f))),
    turnOn: [],
    turnOff: SWITCHES.filter((s) => i.switches[s] && listed(s) && !previous?.includes(s) && !(s === "instagram" && keepsInstagram)),
  };
}
