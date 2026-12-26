import "server-only";

import { after } from "next/server";

import { desligarWhatsapp } from "@/lib/jornada/conversa/desligar";
import { desligarMeta } from "@/lib/jornada/gasto/meta-desligar";
import { invalidarSiteDaLoja } from "@/lib/modelos/cache";
import { pauseLiveFlows } from "@/lib/stores/ig-flows";
import { stopActiveRuns } from "@/lib/stores/ig-runs";
import { openSetupOrder } from "@/lib/stores/setup-orders";
import { apagarAvisosDeFonte } from "@/lib/stores/jornada-alertas";
import { esquecerJornada } from "@/lib/stores/jornada-sites";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { planByCode, type CatalogPlan } from "./plan-catalog";
import { planFeaturesChange, setupUndoChange, SWITCHES, type PlanFeaturesChange, type Switch } from "./plan-features";
import { G_PLAN } from "./setup-order-rule";
import { getStripe } from "./stripe";
import { assinaturaVivaDoAddon } from "./stripe-webhook";

/** Quanto a resposta ao Stripe espera pela Zernio, que sozinha pode levar meio minuto. O resto termina depois dela. */
const ZERNIO_WAIT_MS = 4_000;

const COLUMN: Record<Switch, string> = { journey: "journey_enabled", chat: "chat_enabled", instagram: "instagram_enabled" };

type SettingsRow = {
  journey_enabled: boolean;
  chat_enabled: boolean;
  instagram_enabled: boolean;
  instagram_disabled_at: string | null;
  plan_features: string[] | null;
};

/** Lido no Stripe, e não no evento: o mesmo critério de `addonState` no webhook. */
async function instagramAddonLive(tenantId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from("organizations").select("stripe_customer_id").eq("id", tenantId).maybeSingle();
  if (error) throw new Error(error.message);
  const customer = (data as { stripe_customer_id?: string | null } | null)?.stripe_customer_id;
  if (!customer) return false;
  for await (const s of getStripe().subscriptions.list({ customer, status: "all", limit: 100 })) {
    if (assinaturaVivaDoAddon(s, "instagram", tenantId)) return true;
  }
  return false;
}

/** O número do WhatsApp o cron tenta de novo; a conexão da Meta, ninguém, e ela segue sendo cobrada. Fica no log do admin. */
async function logMetaLeftBehind(tenantId: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from("logs").insert({
    tenant_id: tenantId,
    level: "error",
    event: "billing.plano.meta_nao_desligou",
    message: "O plano mudou, mas a conexão da Meta não foi desligada.",
    metadata: {},
  });
  if (error) console.error(`[billing/plano] ${tenantId}: a conexão da Meta ficou, e o log falhou: ${error.message}`);
}

export const DEPS = {
  setupOpen: async (tenantId: string): Promise<boolean> => (await openSetupOrder(tenantId)) !== null,
  instagramAddonLive,
  forgetJourney: esquecerJornada,
  /** `revalidateTag` lança fora de uma requisição do Next. O plano já valeu, e o cache vence sozinho em 5 min. */
  invalidateSite: (tenantId: string): void => {
    try {
      invalidarSiteDaLoja(tenantId);
    } catch (e) {
      console.error(`[billing/plano] ${tenantId}: o cache do site ficou: ${e instanceof Error ? e.message : String(e)}`);
    }
  },
  clearSourceAlerts: apagarAvisosDeFonte,
  disconnectMeta: desligarMeta,
  logMetaLeftBehind,
  disconnectWhatsapp: desligarWhatsapp,
  pauseLiveFlows,
  stopActiveRuns,
  /** Segura a função no ar até a tarefa acabar, com a resposta já entregue. */
  later: (task: Promise<unknown>): void => after(() => task),
  zernioWaitMs: ZERNIO_WAIT_MS,
};
export type ApplyPlanDeps = typeof DEPS;
export type ApplyPlanOptions = {
  /** Loja de antes (lista nula) fica como está. */
  keepOldStore?: boolean;
  /** Se a loja já está como o plano manda, não grava nem repete os efeitos: é a conferência depois de gravar a assinatura. */
  onlyIfChanged?: boolean;
};

/**
 * Liga o que o plano promete e desliga só o que o plano anterior tinha ligado (`plan-features.ts`). `null` = a loja ficou sem
 * plano. Lança se não deu para ler ou gravar: quem chama no webhook devolve erro, e o Stripe reenvia.
 *
 * Com a montagem do G aberta, o que vale é o G, seja qual for o plano: uma troca de P para M no meio dela não desliga nada.
 *
 * Pode rodar de novo com o mesmo plano: a segunda vez não muda a lista nem as chaves, e refaz o que ficou no meio.
 */
export async function applyPlan(
  tenantId: string,
  chosen: CatalogPlan | null,
  deps: ApplyPlanDeps = DEPS,
  { keepOldStore = false, onlyIfChanged = false }: ApplyPlanOptions = {},
): Promise<PlanFeaturesChange & { leftOn?: Switch[] }> {
  const { row, current, switches } = await readSettings(tenantId);
  if (keepOldStore && current === null) return { features: null, turnOn: [], turnOff: [] };
  const plan = (await deps.setupOpen(tenantId)) ? G_PLAN : chosen;

  // O Stripe só é consultado quando a resposta decide alguma coisa.
  const losesInstagram = switches.instagram && (current?.includes("instagram") ?? false) && !plan?.features.includes("instagram");
  const change = planFeaturesChange({
    plan,
    switches,
    current,
    instagramAddonLive: losesInstagram && (await deps.instagramAddonLive(tenantId)),
  });
  // Loja de antes: o que está ligado conta como "à mão" e não desliga. Quem chamou avisa o que ficou no ar sem ninguém pagar.
  if (change.features === null) return { ...change, leftOn: SWITCHES.filter((s) => switches[s]) };
  // Só para o aviso: o Stripe fora do ar não segura a compra, e na dúvida avisa.
  const keepsInstagram =
    current === null && switches.instagram && !plan?.features.includes("instagram") && !(await deps.instagramAddonLive(tenantId).catch(() => false));
  if (onlyIfChanged && !change.turnOn.length && !change.turnOff.length && String(change.features) === String(current)) return change;

  await saveChange(tenantId, row, change, { site: plan !== null });

  // Daqui para baixo não depende do que ESTA chamada mudou, e sim de como a loja ficou: se a anterior morreu depois de gravar,
  // o reenvio já acha a chave desligada, e o resto tem de sair assim mesmo.
  await settle(
    tenantId,
    SWITCHES.filter((s) => current !== null && !plan?.features.includes(s) && (!switches[s] || change.turnOff.includes(s))),
    deps,
  );
  return keepsInstagram ? { ...change, leftOn: ["instagram"] } : change;
}

/**
 * A montagem do G acabou sem pagamento: a loja volta ao que era (`setupUndoChange`). `plan` é o de agora. Chamar com a
 * montagem já fechada, senão o próximo evento do Stripe liga o G de novo. Lança como `applyPlan`, e pode repetir.
 */
export async function undoSetup(
  tenantId: string,
  plan: CatalogPlan | null,
  before: { previous: readonly string[] | null; samePlan: boolean; hadPlan: boolean; instagramByHand: boolean },
  deps: ApplyPlanDeps = DEPS,
): Promise<PlanFeaturesChange> {
  const { row, current, switches } = await readSettings(tenantId);
  const change = setupUndoChange({
    ...before,
    plan,
    switches,
    current,
    instagramAddonLive: switches.instagram && !before.instagramByHand && (await deps.instagramAddonLive(tenantId)),
  });
  await saveChange(tenantId, row, change, { site: false });
  await settle(tenantId, SWITCHES.filter((s) => (!switches[s] && !change.turnOn.includes(s)) || change.turnOff.includes(s)), deps);
  return change;
}

type Settings = { row: SettingsRow | null; current: string[] | null; switches: Record<Switch, boolean> };

async function readSettings(tenantId: string): Promise<Settings> {
  const { data, error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .select("journey_enabled, chat_enabled, instagram_enabled, instagram_disabled_at, plan_features")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as SettingsRow | null;
  return {
    row,
    current: row?.plan_features ?? null,
    switches: { journey: row?.journey_enabled === true, chat: row?.chat_enabled === true, instagram: row?.instagram_enabled === true },
  };
}

async function saveChange(tenantId: string, row: SettingsRow | null, change: PlanFeaturesChange, { site }: { site: boolean }): Promise<void> {
  // Um upsert só: a chave ligada sem o nome na lista viraria "à mão" para sempre. E só as chaves que mudam, para não desfazer
  // o que o admin mexeu entre a leitura e aqui.
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { tenant_id: tenantId, plan_features: change.features, updated_at: now };
  if (site) patch.site_enabled = true;
  for (const s of change.turnOn) patch[COLUMN[s]] = true;
  for (const s of change.turnOff) patch[COLUMN[s]] = false;
  // O carimbo começa os 30 dias até as Pessoas serem apagadas: ligar limpa, e desligar não reinicia a contagem.
  if (change.turnOn.includes("instagram")) patch.instagram_disabled_at = null;
  if (change.turnOff.includes("instagram")) patch.instagram_disabled_at = row?.instagram_disabled_at ?? now;
  const saved = await getSupabaseAdmin().from("tenant_settings").upsert(patch, { onConflict: "tenant_id" });
  if (saved.error) throw new Error(saved.error.message);
}

/** O que cada chave desligada leva junto. */
async function settle(tenantId: string, off: Switch[], deps: ApplyPlanDeps): Promise<void> {
  deps.forgetJourney(tenantId);
  deps.invalidateSite(tenantId);
  if (off.includes("instagram")) {
    await deps.pauseLiveFlows(tenantId);
    await deps.stopActiveRuns(tenantId);
  }
  if (off.includes("journey")) {
    await deps.clearSourceAlerts(tenantId);
    const meta = async (): Promise<void> => {
      if (!(await deps.disconnectMeta(tenantId))) await deps.logMetaLeftBehind(tenantId);
    };
    await waitAtMost(Promise.all([meta(), deps.disconnectWhatsapp(tenantId)]), deps);
  }
}

/**
 * O mesmo, a partir da linha de `plans`. Plano que o catálogo do código não tem (o antigo FREE) não aplica nada, e nunca vira
 * `null`, que tiraria o que a loja tem. Devolve o código não aplicado, para o aviso no log.
 */
export async function applyPlanById(tenantId: string, planId: string, deps: ApplyPlanDeps = DEPS, options: ApplyPlanOptions = {}): Promise<{ unknownCode: string | null; leftOn?: Switch[] }> {
  const { data, error } = await getSupabaseAdmin().from("plans").select("code").eq("id", planId).maybeSingle();
  if (error) throw new Error(error.message);
  const code = (data as { code?: string } | null)?.code ?? "";
  const plan = planByCode(code);
  if (!plan) return { unknownCode: code || "sem código" };
  const { leftOn } = await applyPlan(tenantId, plan, deps, options);
  return { unknownCode: null, leftOn };
}

async function waitAtMost(task: Promise<unknown>, { later, zernioWaitMs }: ApplyPlanDeps): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const late = Symbol();
  const first = await Promise.race([task, new Promise<symbol>((resolve) => (timer = setTimeout(() => resolve(late), zernioWaitMs)))]);
  clearTimeout(timer);
  if (first === late) later(task);
}
