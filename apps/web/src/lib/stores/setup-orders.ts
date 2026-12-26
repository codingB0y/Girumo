import "server-only";

import type { PreviousSubscription, SetupClosedReason } from "@/lib/billing/setup-order-rule";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** Montagem do G (`setup_orders`). Só o servidor lê e escreve. Toda query de loja filtra `tenant_id`; as do cron olham todas. */
export type SetupOrder = {
  id: string;
  tenant_id: string;
  opened_by: string;
  opened_at: string;
  expires_at: string;
  previous_subscription: PreviousSubscription | null;
  previous_instagram_by_hand: boolean;
  /** Nula é loja de antes: volta a ser nula. */
  previous_plan_features: string[] | null;
  warned_at: string | null;
  ok_by: string | null;
  ok_at: string | null;
  closed_at: string | null;
  closed_reason: SetupClosedReason | null;
  settled_at: string | null;
  ended_notified_at: string | null;
};

const TABLE = "setup_orders";
const PAGE = 1000;
/** Ela deu o ok e o aviso do Stripe ainda não chegou: a montagem espera um dia antes de vencer. */
const OK_SEM_AVISO_MS = 86_400_000;
const UNIQUE_VIOLATION = "23505";

export async function openSetupOrder(tenantId: string): Promise<SetupOrder | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("*").eq("tenant_id", tenantId).is("closed_at", null).maybeSingle();
  if (error) throw new Error(`setup_orders: ${error.message}`);
  return (data as SetupOrder | null) ?? null;
}

export async function setupOrderById(tenantId: string, id: string): Promise<SetupOrder | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("*").eq("tenant_id", tenantId).eq("id", id).maybeSingle();
  if (error) throw new Error(`setup_orders: ${error.message}`);
  return (data as SetupOrder | null) ?? null;
}

/** A que fechou e ainda não terminou de devolver a loja ao que era. */
export async function unsettledSetupOrder(tenantId: string): Promise<SetupOrder | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE).select("*").eq("tenant_id", tenantId).not("closed_at", "is", null).is("settled_at", null)
    .order("opened_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`setup_orders: ${error.message}`);
  return (data as SetupOrder | null) ?? null;
}

export async function lastSetupOrder(tenantId: string): Promise<SetupOrder | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("*").eq("tenant_id", tenantId).order("opened_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`setup_orders: ${error.message}`);
  return (data as SetupOrder | null) ?? null;
}

export type NewSetupOrder = Pick<SetupOrder, "opened_by" | "expires_at" | "previous_subscription" | "previous_instagram_by_hand" | "previous_plan_features">;

/** `null`: outra aba abriu primeiro. */
export async function insertSetupOrder(tenantId: string, order: NewSetupOrder): Promise<SetupOrder | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).insert({ tenant_id: tenantId, ...order }).select("*").single();
  if (error?.code === UNIQUE_VIOLATION) return null;
  if (error) throw new Error(`setup_orders: ${error.message}`);
  return data as SetupOrder;
}

/** `null`: já não estava aberta. `expiredBefore` confere o prazo no mesmo comando: o ok que chegou antes não é atropelado. */
export async function closeSetupOrder(tenantId: string, id: string, reason: SetupClosedReason, { now, expiredBefore }: { now: Date; expiredBefore?: Date }): Promise<SetupOrder | null> {
  let query = getSupabaseAdmin().from(TABLE).update({ closed_at: now.toISOString(), closed_reason: reason })
    .eq("tenant_id", tenantId).eq("id", id).is("closed_at", null);
  if (expiredBefore) query = query.lt("expires_at", expiredBefore.toISOString()).or(`ok_at.is.null,ok_at.lt.${new Date(now.getTime() - OK_SEM_AVISO_MS).toISOString()}`);
  const { data, error } = await query.select("*").maybeSingle();
  if (error) throw new Error(`setup_orders: ${error.message}`);
  return (data as SetupOrder | null) ?? null;
}

export async function stampSetupOrder(tenantId: string, id: string, column: "settled_at" | "warned_at" | "ended_notified_at", now: Date): Promise<void> {
  const { error } = await getSupabaseAdmin().from(TABLE).update({ [column]: now.toISOString() }).eq("tenant_id", tenantId).eq("id", id);
  if (error) throw new Error(`setup_orders: ${error.message}`);
}

/** Abertas em loja que saiu do ar: `encerrar-loja.ts` não conseguiu encerrar a montagem na hora. */
export async function setupOrdersOfClosedStores(): Promise<Pick<SetupOrder, "id" | "tenant_id">[]> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("id, tenant_id, organizations!inner(status)")
    .is("closed_at", null).neq("organizations.status", "active").order("opened_at").limit(PAGE);
  if (error) throw new Error(`setup_orders: ${error.message}`);
  return data.map(({ id, tenant_id }) => ({ id: id as string, tenant_id: tenant_id as string }));
}

/** O que o cron tem para fazer hoje, de todas as lojas. */
export async function setupOrdersForCron(warnUntil: Date, notifySince: Date): Promise<{ open: SetupOrder[]; closed: SetupOrder[] }> {
  const read = async (which: "open" | "closed"): Promise<SetupOrder[]> => {
    const rows: SetupOrder[] = [];
    for (;;) {
      const base = getSupabaseAdmin().from(TABLE).select("*");
      const query = which === "open"
        ? base.is("closed_at", null).lt("expires_at", warnUntil.toISOString())
        // Ainda por desfazer, seja de quando for; ou só o e-mail do fim, enquanto ele ainda é notícia.
        : base.not("closed_at", "is", null).or(`settled_at.is.null,and(closed_reason.eq.sem_ok,ended_notified_at.is.null,closed_at.gte.${notifySince.toISOString()})`);
      const { data, error } = await query.order("opened_at").order("id").range(rows.length, rows.length + PAGE - 1);
      if (error) throw new Error(`setup_orders: ${error.message}`);
      rows.push(...(data as SetupOrder[]));
      if (data.length < PAGE) return rows;
    }
  };
  return { open: await read("open"), closed: await read("closed") };
}
