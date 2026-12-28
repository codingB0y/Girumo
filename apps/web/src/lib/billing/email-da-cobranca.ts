import "server-only";
import type Stripe from "stripe";

import type { CodigoLido } from "@/lib/auth/codigo-da-troca-de-email";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { getStripe } from "./stripe";
import { clienteDaCobranca } from "./tenant-customer";

/** O prazo da biblioteca é de 80 s por tentativa. */
const PRAZO: Stripe.RequestOptions = { timeout: 10_000, maxNetworkRetries: 2 };

const EVENTOS = {
  updated: { level: "info", message: "O e-mail da cobrança acompanhou a troca do e-mail de entrada." },
  failed: { level: "error", message: "O e-mail da cobrança não acompanhou a troca do e-mail de entrada." },
} as const;

/**
 * Depois da troca do e-mail de entrada: o cliente do Stripe de cada loja em que a pessoa é dona ou
 * admin passa para o novo, se ainda estiver com o
 * antigo. A loja que pôs outro e-mail na cobrança continua com o dela. Não lança: a troca já aconteceu, e uma loja que falha
 * não impede a outra. Repetir é seguro. Nenhum endereço vai para o registro, e do erro sai só o código: a mensagem pode levar um.
 */
export async function levarEmailParaCobranca(
  { authUserId, novo, saiDe }: Pick<CodigoLido, "authUserId" | "novo" | "saiDe">,
  stripe: () => Stripe = getStripe,
): Promise<void> {
  // Os papéis de `assertBillingRole`: quem não cuida da cobrança não muda para onde ela vai.
  const { data, error } = await getSupabaseAdmin()
    .from("memberships")
    .select("tenant_id")
    .eq("user_id", authUserId)
    .not("accepted_at", "is", null)
    .in("role", ["owner", "admin"]);
  if (error) {
    console.error(`[billing] troca de e-mail: as lojas de ${authUserId} não foram lidas:`, error.code);
    return;
  }

  for (const { tenant_id: tenantId } of data as { tenant_id: string }[]) {
    let cliente: string | null;
    try {
      cliente = await clienteDaCobranca(tenantId);
    } catch {
      await registrar(tenantId, "failed", { code: "banco" });
      continue;
    }
    if (!cliente) continue;

    try {
      const { customers } = stripe();
      const atual = await customers.retrieve(cliente, {}, PRAZO);
      if (atual.deleted || !saiDe(atual.email ?? undefined)) continue;
      await customers.update(cliente, { email: novo }, PRAZO);
    } catch (e) {
      const { code, type } = e as { code?: string; type?: string };
      await registrar(tenantId, "failed", { code: code ?? type ?? "desconhecido" });
      continue;
    }
    await registrar(tenantId, "updated", {});
  }
}

async function registrar(tenantId: string, qual: keyof typeof EVENTOS, metadata: { code?: string }): Promise<void> {
  const evento = `billing.customer_email.${qual}`;
  const { error } = await getSupabaseAdmin().from("logs").insert({ tenant_id: tenantId, event: evento, ...EVENTOS[qual], metadata });
  if (error) console.error(`[billing] ${evento} da loja ${tenantId} não foi gravado:`, error.code);
}
