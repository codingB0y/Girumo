import "server-only";

import type Stripe from "stripe";

import { openSetupOrder } from "@/lib/stores/setup-orders";
import { closePaidSetupOrder } from "@/lib/stores/setup-orders-ok";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { clientesDaLoja } from "./setup-ok";
import { G_PLAN } from "./setup-order-rule";
import { assinaturaVivaDoAddon } from "./stripe-webhook";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A linha da loja diz que ESTA assinatura é a do G, e ativa? Evento atrasado, que o banco descartou, não fecha nada. */
async function pagaOG(tenantId: string, subscriptionId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from("subscriptions").select("status, stripe_subscription_id, plan_id").eq("tenant_id", tenantId).maybeSingle();
  if (error) throw new Error(`subscriptions: ${error.message}`);
  if (data?.status !== "active" || data.stripe_subscription_id !== subscriptionId) return false;
  const plano = await getSupabaseAdmin().from("plans").select("code").eq("id", data.plan_id).maybeSingle();
  if (plano.error) throw new Error(`plans: ${plano.error.message}`);
  return plano.data?.code === G_PLAN.code;
}

/**
 * Fecha a montagem como paga. O add-on de Instagram sai antes: se cair no meio, a montagem segue aberta e o reenvio do Stripe
 * completa. O Instagram não pisca: o G já o tem na lista (`handleAddon`).
 */
export async function fecharMontagemPaga(stripe: () => Stripe, i: { tenantId: string; subscriptionId: string; veioDaMontagem: boolean; okBy: string | null }): Promise<boolean> {
  const ordem = await openSetupOrder(i.tenantId);
  // Sem montagem aberta ainda há o que fazer: ela pode ter fechado entre o ok e este aviso, e o add-on cobraria junto com o G.
  if ((!ordem && !i.veioDaMontagem) || !(await pagaOG(i.tenantId, i.subscriptionId))) return false;
  const vivas: { id: string; paga: boolean }[] = [];
  for (const customer of await clientesDaLoja(i.tenantId)) {
    for await (const s of stripe().subscriptions.list({ customer, status: "all", limit: 100 })) {
      if (assinaturaVivaDoAddon(s, "instagram", i.tenantId)) vivas.push({ id: s.id, paga: s.status === "active" });
    }
  }
  // `prorate` com `invoice_now`: o que ela pagou e não usou vira crédito, e abate a próxima cobrança. Atrasada não pagou.
  for (const { id, paga } of vivas) await stripe().subscriptions.cancel(id, paga ? { prorate: true, invoice_now: true } : {});
  if (!ordem) return false;
  await closePaidSetupOrder(i.tenantId, ordem.id, i.okBy && UUID.test(i.okBy) ? i.okBy : null, new Date());
  return true;
}
