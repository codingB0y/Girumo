import { customerDaLoja } from "@/lib/billing/instagram-contexto";
import { configuracaoDoPortal, motivoDaFalha, type AvisoDoPortal } from "@/lib/billing/portal-sem-troca";
import { getAppUrl, getStripe } from "@/lib/billing/stripe";
import { SYSTEM_TENANT_ID } from "@/lib/billing/stripe-webhook";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { assertBillingRole, getTenantContext } from "@/lib/supabase/tenant-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * O customer mora em `organizations` (é onde o checkout do plano e dos add-ons
 * grava). `subscriptions` só tem a cópia do webhook do plano: loja com plano
 * concedido à mão que assinou um add-on não tem linha útil ali, e sem este
 * ponteiro não conseguia pagar fatura em aberto nem cancelar o add-on.
 */
async function customerDoPortal(tenantId: string): Promise<string | null> {
  const doTenant = await customerDaLoja(tenantId);
  if (doTenant) return doTenant;

  const { data, error } = await getSupabaseAdmin()
    .from("subscriptions")
    .select("stripe_customer_id")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.stripe_customer_id as string | null | undefined) ?? null;
}

const MENSAGEM: Record<AvisoDoPortal["evento"], string> = {
  troca_ligada: "A troca de plano esta ligada na configuracao padrao do portal do Stripe.",
  falhou: "O portal abriu com a configuracao padrao: a do app falhou.",
  sem_padrao: "A conta do Stripe nao tem configuracao padrao do portal.",
};

/** Log da plataforma, sem loja nem cliente. Falhar aqui não pode segurar o portal. */
async function avisar(aviso: AvisoDoPortal): Promise<void> {
  const { evento, ...detalhes } = aviso;
  const tranquilo = aviso.evento === "troca_ligada" && aviso.resultado !== "nao_protegida";
  try {
    const { error } = await getSupabaseAdmin().from("logs").insert({
      tenant_id: SYSTEM_TENANT_ID,
      level: tranquilo ? "info" : "warn",
      event: `billing.portal.${evento}`,
      message: MENSAGEM[evento],
      metadata: detalhes,
    });
    if (error) console.error("[billing/portal] log falhou:", error.message);
  } catch (error) {
    console.error("[billing/portal] log falhou:", error);
  }
}

/** Abre sem a troca de plano. Se o Stripe recusar a configuração do app, abre com a padrão: é por aqui que se cancela. */
async function abrirPortal(customer: string) {
  const stripe = getStripe();
  const params = { customer, return_url: `${getAppUrl()}/painel/configuracoes?billing=portal` };
  const configuration = await configuracaoDoPortal(stripe, avisar);
  if (configuration) {
    try {
      return await stripe.billingPortal.sessions.create({ ...params, configuration }, { timeout: 8_000, maxNetworkRetries: 0 });
    } catch (error) {
      await avisar({ evento: "falhou", etapa: "abrir", motivo: motivoDaFalha(error) });
    }
  }
  return stripe.billingPortal.sessions.create(params);
}

export async function POST(req: Request) {
  try {
    const ctx = await getTenantContext(req);
    assertBillingRole(ctx);

    const customer = await customerDoPortal(ctx.tenantId);
    if (!customer) {
      return Response.json({ error: "Cliente Stripe nao encontrado para este tenant." }, { status: 404 });
    }

    const session = await abrirPortal(customer);

    return Response.json({ url: session.url });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error(error);
    return Response.json({ error: "Erro ao criar portal Stripe." }, { status: 500 });
  }
}
