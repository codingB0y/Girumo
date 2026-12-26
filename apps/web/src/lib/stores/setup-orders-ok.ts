import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/** O ok da montagem do G em `setup_orders`: quem está com a vez de cobrar, e o fechamento como paga. */
const TABLE = "setup_orders";

/**
 * Pega a vez de dar o ok. Devolve o carimbo dela, ou `null` se outra chamada está com a vez, a montagem fechou ou o prazo passou:
 * tudo conferido no mesmo comando.
 */
export async function claimSetupOk(tenantId: string, id: string, userId: string, now: Date, staleBefore: Date): Promise<string | null> {
  const stamp = now.toISOString();
  const { data, error } = await getSupabaseAdmin().from(TABLE).update({ ok_at: stamp, ok_by: userId })
    .eq("tenant_id", tenantId).eq("id", id).is("closed_at", null).gt("expires_at", stamp)
    .or(`ok_at.is.null,ok_at.lt.${staleBefore.toISOString()}`).select("id");
  if (error) throw new Error(`setup_orders: ${error.message}`);
  return data.length ? stamp : null;
}

/** Devolve a vez, só se ainda for a desta chamada. */
export async function releaseSetupOk(tenantId: string, id: string, stamp: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(TABLE).update({ ok_at: null, ok_by: null })
    .eq("tenant_id", tenantId).eq("id", id).is("closed_at", null).eq("ok_at", stamp);
  if (error) throw new Error(`setup_orders: ${error.message}`);
}

/** O G está pago: fecha a montagem, e não há o que desfazer. `okBy` é quem deu o ok, do metadata da assinatura. */
export async function closePaidSetupOrder(tenantId: string, id: string, okBy: string | null, now: Date): Promise<void> {
  const stamp = now.toISOString();
  const { error } = await getSupabaseAdmin().from(TABLE)
    .update({ closed_at: stamp, closed_reason: "paga", settled_at: stamp, ...(okBy ? { ok_by: okBy, ok_at: stamp } : {}) })
    .eq("tenant_id", tenantId).eq("id", id).is("closed_at", null);
  if (error) throw new Error(`setup_orders: ${error.message}`);
}
