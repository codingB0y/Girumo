import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  closeSetupOrder,
  insertSetupOrder,
  openSetupOrder,
  setupOrderById,
  stampSetupOrder,
  unsettledSetupOrder,
  type SetupOrder,
} from "@/lib/stores/setup-orders";

import { applyPlan, DEPS as APPLY_DEPS, undoSetup, type ApplyPlanDeps } from "./apply-plan";
import { buildManualGrant, buildManualRevoke, metadataBase } from "./manual-grant";
import { planByCode, type CatalogPlan } from "./plan-catalog";
import { fecharCheckoutDoOk } from "./setup-ok";
import { getStripe } from "./stripe";
import {
  G_PLAN,
  openDecision,
  previousSubscription,
  SETUP_DAYS,
  SETUP_REASON,
  setupReturn,
  type SetupClosedReason,
  type SetupSubscription,
} from "./setup-order-rule";

/**
 * Abrir e encerrar a montagem do G. Nada aqui escreve no Stripe: antes do ok da dona não existe assinatura nova, nem em teste.
 * Falha de leitura ou de gravação lança, e as duas pontas podem ser repetidas: a segunda vez completa o que ficou no meio.
 */

type SubscriptionRead = SetupSubscription & { id: string; updated_at: string };

async function readSubscription(tenantId: string): Promise<SubscriptionRead | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("subscriptions")
    .select("id, plan_id, status, stripe_subscription_id, cancel_at_period_end, canceled_at, metadata, updated_at")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(`subscriptions: ${error.message}`);
  const row = data as Omit<SubscriptionRead, "plan_code"> | null;
  return row && { ...row, plan_code: await planCode(row.plan_id) };
}

async function planCode(planId: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin().from("plans").select("code").eq("id", planId).maybeSingle();
  if (error) throw new Error(`plans: ${error.message}`);
  return (data as { code?: string } | null)?.code ?? null;
}

async function gPlanId(): Promise<string> {
  const { data, error } = await getSupabaseAdmin().from("plans").select("id").eq("code", G_PLAN.code).maybeSingle();
  if (error) throw new Error(`plans: ${error.message}`);
  if (!data) throw new Error("plans: o G não está no banco");
  return String((data as { id: string }).id);
}

export type OpenSetupResult = { ok: true; order: SetupOrder; already: boolean } | { ok: false; status: 404 | 409; error: string };

export async function openSetup(tenantId: string, adminUserId: string, now = new Date(), deps: ApplyPlanDeps = APPLY_DEPS): Promise<OpenSetupResult> {
  const { data: store, error } = await getSupabaseAdmin().from("organizations").select("status, closed_at").eq("id", tenantId).maybeSingle();
  if (error) throw new Error(`organizations: ${error.message}`);
  if (!store) return { ok: false, status: 404, error: "Loja não encontrada." };

  // A última pode ter fechado e parado no meio: o retrato de agora ainda seria o do G.
  const unsettled = await unsettledSetupOrder(tenantId);
  if (unsettled) await settleSetup(unsettled, null, now, deps);

  const [subscription, planId] = [await readSubscription(tenantId), await gPlanId()];
  const { status, closed_at } = store as { status: string | null; closed_at: string | null };
  const decision = openDecision({ storeClosed: !!closed_at || (status ?? "active") !== "active", subscription });
  if (decision.kind === "refuse") return { ok: false, status: 409, error: decision.error };

  let order = await openSetupOrder(tenantId);
  const already = order !== null;
  if (!order) {
    const before = await readFeatures(tenantId);
    const byHand = before.instagram && !before.list?.includes("instagram") && !(await deps.instagramAddonLive(tenantId));
    order = await insertSetupOrder(tenantId, {
      opened_by: adminUserId,
      expires_at: new Date(now.getTime() + SETUP_DAYS * 86_400_000).toISOString(),
      previous_subscription: previousSubscription(subscription),
      previous_instagram_by_hand: byHand,
      previous_plan_features: before.list,
    });
    // Outra aba abriu no meio: o retrato que vale é o dela.
    if (!order) order = await openSetupOrder(tenantId);
    if (!order) throw new Error("setup_orders: a montagem não abriu");
  }

  // Funções antes da assinatura, como no webhook e na concessão do admin.
  await applyPlan(tenantId, G_PLAN, deps);
  if (decision.kind === "manual") {
    const row = buildManualGrant({ tenantId, planId, adminUserId, reason: SETUP_REASON, currentMetadata: withoutStaleStripe(subscription), now });
    // Só sobre a linha que esta chamada leu: se ela assinou no meio, gravar por cima esconderia uma assinatura que cobra.
    const db = getSupabaseAdmin().from("subscriptions");
    const saved = subscription
      ? await db.update(row).eq("tenant_id", tenantId).eq("id", subscription.id).eq("updated_at", subscription.updated_at).select("id")
      : await db.insert(row).select("id");
    if (saved.error) throw new Error(`subscriptions: ${saved.error.message}`);
    if (!saved.data.length) throw new Error("subscriptions: a assinatura mudou no meio da abertura");
  }
  // Encerraram no meio disto: o que esta chamada ligou sai de novo.
  if ((await openSetupOrder(tenantId))?.id !== order.id) {
    await settleSetup(order, null, now, deps, { again: true });
    return { ok: false, status: 409, error: "A montagem foi encerrada enquanto abria. Abra de novo." };
  }
  return { ok: true, order, already };
}

/**
 * Linha cancelada pode guardar o `stripe_status` de quando pagava (`encerrar-loja.ts`, com o aviso do Stripe perdido). Com o G à
 * mão por cima ela pareceria assinatura viva, e encerrar deixaria o G ligado.
 */
function withoutStaleStripe(subscription: SetupSubscription | null): unknown {
  const metadata = metadataBase(subscription?.metadata);
  return subscription?.status === "canceled" && metadata.stripe_status ? { ...metadata, stripe_status: "canceled" } : metadata;
}

async function readFeatures(tenantId: string): Promise<{ instagram: boolean; list: string[] | null }> {
  const { data, error } = await getSupabaseAdmin().from("tenant_settings").select("instagram_enabled, plan_features").eq("tenant_id", tenantId).maybeSingle();
  if (error) throw new Error(`tenant_settings: ${error.message}`);
  const row = data as { instagram_enabled?: boolean; plan_features?: string[] | null } | null;
  return { instagram: row?.instagram_enabled === true, list: row?.plan_features ?? null };
}

/**
 * Encerra a montagem sem pagamento e devolve a loja ao que era. `null`: não havia nada para encerrar. `onlyExpired`: só se o
 * prazo já passou na hora de gravar.
 */
export async function closeSetup(
  tenantId: string,
  reason: Exclude<SetupClosedReason, "paga">,
  { adminUserId = null, onlyExpired = false, now = new Date(), deps = APPLY_DEPS, closeCheckout = (o) => fecharCheckoutDoOk(getStripe, o) }: { adminUserId?: string | null; onlyExpired?: boolean; now?: Date; deps?: ApplyPlanDeps; closeCheckout?: (order: SetupOrder) => Promise<void> } = {},
): Promise<SetupOrder | null> {
  const open = await openSetupOrder(tenantId);
  // Fecha antes de desfazer: com ela aberta, um evento do Stripe no meio ligaria o G de novo.
  const closed = open ? await closeSetupOrder(tenantId, open.id, reason, { now, expiredBefore: onlyExpired ? now : undefined }) : null;
  if (closed) await closeCheckout(closed);
  const order = closed ?? (await unsettledSetupOrder(tenantId));
  if (order) await settleSetup(order, adminUserId, now, deps);
  return order;
}

/** Desfaz o que a montagem fechada ligou. Quem falhar no meio fica sem `settled_at`, e o cron termina. */
export async function settleSetup(order: SetupOrder, adminUserId: string | null, now = new Date(), deps: ApplyPlanDeps = APPLY_DEPS, { again = false }: { again?: boolean } = {}): Promise<void> {
  const tenantId = order.tenant_id;
  // A lista do cron pode ser de antes: outra chamada já desfez esta, e a loja pode até ter uma montagem nova.
  if (!again && (await setupOrderById(tenantId, order.id))?.settled_at) return;
  const subscription = await readSubscription(tenantId);
  const previous = order.previous_subscription;
  const target = setupReturn(subscription, previous);
  const planId = "planId" in target ? target.planId : null;
  const previousPlanId = previous && previous.status !== "canceled" ? previous.plan_id : null;

  await undoSetup(
    tenantId,
    planId ? await catalogPlan(planId) : null,
    { previous: order.previous_plan_features, samePlan: planId === previousPlanId, hadPlan: previousPlanId !== null, instagramByHand: order.previous_instagram_by_hand },
    deps,
  );

  if (subscription && (target.kind === "previous" || target.kind === "revoke")) {
    const patch = target.kind === "revoke"
      ? buildManualRevoke({ adminUserId, currentMetadata: subscription.metadata, now })
      : {
          plan_id: target.previous.plan_id,
          status: target.previous.status,
          cancel_at_period_end: target.previous.cancel_at_period_end,
          canceled_at: target.previous.canceled_at,
          metadata: withGrant(subscription.metadata, target.previous.manual_grant),
        };
    // `updated_at`: se ela assinou entre a leitura e aqui, a linha é a do Stripe, e não pode ser desfeita.
    const { data, error } = await getSupabaseAdmin().from("subscriptions").update(patch)
      .eq("tenant_id", tenantId).eq("id", subscription.id).eq("updated_at", subscription.updated_at).select("id");
    if (error) throw new Error(`subscriptions: ${error.message}`);
    if (!data.length) throw new Error("subscriptions: a assinatura mudou no meio do encerramento");
  }
  // Trocou de plano enquanto a loja voltava: o que foi gravado é de antes da troca. Sem o carimbo, a próxima vez acerta.
  if (target.kind === "stripe" || target.kind === "none") {
    if ((await readSubscription(tenantId))?.updated_at !== subscription?.updated_at) throw new Error("subscriptions: a assinatura mudou no meio do encerramento");
  }
  await stampSetupOrder(tenantId, order.id, "settled_at", now);
}

function withGrant(metadata: unknown, grant: object | null): Record<string, unknown> {
  const base = metadataBase(metadata);
  delete base.manual_grant;
  return grant ? { ...base, manual_grant: grant } : base;
}

/** Plano que o catálogo do código não tem (o antigo FREE) não liga nada. */
async function catalogPlan(planId: string): Promise<CatalogPlan | null> {
  return planByCode(await planCode(planId));
}
