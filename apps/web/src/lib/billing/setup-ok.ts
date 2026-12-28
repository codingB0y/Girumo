import "server-only";

import type Stripe from "stripe";

import { gravarAvisosAoAdmin } from "@/lib/stores/encerramentos";
import { openSetupOrder, type SetupOrder } from "@/lib/stores/setup-orders";
import { claimSetupOk, releaseSetupOk } from "@/lib/stores/setup-orders-ok";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { checkoutSessionParams } from "./checkout-session";
import { precoDoG, PrecoDoGErro } from "./preco-do-g";
import { G_PLAN } from "./setup-order-rule";
import { getAppUrl } from "./stripe";
import { isAddon } from "./stripe-webhook";
import { resolveTenantCustomerId } from "./tenant-customer";

/**
 * O ok da dona: o único lugar da montagem do G que cobra. Dois passos: `verOk` diz quanto sai hoje, e `darOk` cobra esse valor
 * ou recusa. Quem fecha a montagem como paga é o webhook, com a assinatura valendo.
 */

/** Quem tem o ok na mão enquanto o Stripe responde. Passou disto, a chamada morreu, e outra pode tentar. */
export const OK_EM_ANDAMENTO_MS = 2 * 60_000;
/** Por quanto tempo o valor mostrado vale. */
const VALOR_VALE_S = 15 * 60;
/** O mínimo do Stripe é 30 min; o minuto a mais cobre a diferença de relógio. */
const SESSAO_S = 31 * 60;
const FALTA_NOSSA = "Falta um passo do nosso lado, a nossa equipe já foi avisada.";
const DEAD: ReadonlySet<string> = new Set(["canceled", "incomplete_expired"]);

export class OkRecusado extends Error {
  constructor(readonly status: 402 | 409 | 503, mensagem: string) {
    super(mensagem);
  }
}

export type QuemDaOk = { tenantId: string; authUserId: string; actorUserId: string; email: string | null };
export type ValorDoOk = { jeito: "checkout" | "teste" | "assinatura"; hojeCents: number; porMesCents: number; vistoEm: number } | { jeito: "paga" };
export type ResultadoDoOk = { url: string } | { paga: true };

async function montagemNoPrazo(tenantId: string, agora: Date): Promise<SetupOrder> {
  const ordem = await openSetupOrder(tenantId);
  if (!ordem) throw new OkRecusado(409, "Não há montagem aberta nesta loja.");
  if (Date.parse(ordem.expires_at) <= agora.getTime()) throw new OkRecusado(409, "O prazo do ok passou. Nada foi cobrado. Chame a gente no WhatsApp para abrir de novo.");
  return ordem;
}

/** O dela e, se for outro, o que o webhook gravou: a assinatura viva pode estar em qualquer um. */
export async function clientesDaLoja(tenantId: string): Promise<string[]> {
  const ler = async (tabela: string, coluna: string) => {
    const { data, error } = await getSupabaseAdmin().from(tabela).select("stripe_customer_id").eq(coluna, tenantId).maybeSingle();
    if (error) throw new Error(`${tabela}: ${error.message}`);
    return (data as { stripe_customer_id?: string | null } | null)?.stripe_customer_id;
  };
  const ids = [await ler("organizations", "id"), await ler("subscriptions", "tenant_id")];
  return [...new Set(ids.filter((id): id is string => !!id))];
}

/** A assinatura de plano que ela tem agora, lida no Stripe: a linha do banco pode estar atrasada. */
async function assinaturaDaLoja(stripe: Stripe, tenantId: string): Promise<Stripe.Subscription | null> {
  const vivas: Stripe.Subscription[] = [];
  for (const customer of await clientesDaLoja(tenantId)) {
    for await (const s of stripe.subscriptions.list({ customer, status: "all", limit: 100, expand: ["data.latest_invoice"] })) {
      if (!DEAD.has(s.status) && !isAddon(s.metadata) && (s.metadata.tenant_id || tenantId) === tenantId) vivas.push(s);
    }
  }
  if (vivas.length > 1) throw new OkRecusado(409, "Encontramos duas assinaturas na sua loja. Chame a gente no WhatsApp antes de dar o ok.");
  return vivas[0] ?? null;
}

function conferirAssinatura(sub: Stripe.Subscription): Stripe.SubscriptionItem {
  if (sub.status !== "active" && sub.status !== "trialing") throw new OkRecusado(409, "Você tem um pagamento pendente. Acerte em Gerenciar cobrança, em Configurações › Plano, e volte aqui.");
  if (sub.cancel_at_period_end || sub.cancel_at != null) throw new OkRecusado(409, "Sua assinatura está marcada para cancelar. Desfaça em Gerenciar cobrança, em Configurações › Plano, e volte aqui.");
  // Boleto emitido deixa a assinatura ativa antes de o dinheiro entrar: trocar agora daria crédito pelo que ela ainda não pagou.
  const fatura = sub.latest_invoice;
  if (fatura && typeof fatura === "object" && fatura.status !== "paid") throw new OkRecusado(409, "Seu último pagamento ainda não caiu. Assim que ele for confirmado, volte aqui e dê o ok.");
  const [item, outro] = sub.items.data;
  if (!item || outro) throw new OkRecusado(409, "Chame a gente no WhatsApp antes de dar o ok: sua assinatura precisa de um acerto.");
  return item;
}

/** O que muda na assinatura. O mesmo objeto vai para a prévia e para a cobrança, senão os valores divergem. */
function mudanca(sub: Stripe.Subscription, itemId: string, priceId: string, vistoEm: number) {
  return {
    items: [{ id: itemId, price: priceId }],
    proration_behavior: "create_prorations" as const,
    ...(sub.status === "trialing" ? { trial_end: "now" as const } : { billing_cycle_anchor: "now" as const, proration_date: vistoEm }),
  };
}

async function valorDeHoje(stripe: Stripe, sub: Stripe.Subscription, priceId: string, vistoEm: number): Promise<number> {
  const item = conferirAssinatura(sub);
  const previa = await stripe.invoices.createPreview({ customer: String(sub.customer), subscription: sub.id, subscription_details: mudanca(sub, item.id, priceId, vistoEm) });
  return previa.amount_due;
}

/** Motivo nosso vira aviso no sino do admin, com o texto exato; a dona lê só que falta um passo. */
async function faltaNossa(ordem: SetupOrder, motivo: string): Promise<never> {
  console.error(`[montagem/ok] ${ordem.tenant_id}: ${motivo}`);
  await gravarAvisosAoAdmin([{ id: crypto.randomUUID(), type: "info", severity: "critical", tenant_id: ordem.tenant_id, title: "O ok da montagem do G parou", message: motivo.slice(0, 500) }]);
  throw new OkRecusado(503, FALTA_NOSSA);
}

async function preparar(stripe: Stripe, ordem: SetupOrder): Promise<{ planId: string; priceId: string; sub: Stripe.Subscription | null }> {
  let preco: { planId: string; priceId: string };
  try {
    preco = await precoDoG(stripe);
  } catch (e) {
    if (e instanceof PrecoDoGErro) return faltaNossa(ordem, e.message);
    throw e;
  }
  const sub = await assinaturaDaLoja(stripe, ordem.tenant_id);
  // Desconto de antes (a cortesia de 100%, por exemplo) valeria no G também: quem decide isso é gente.
  if (sub && jaPaga(sub, preco.priceId) === false && sub.discounts.length > 0) await faltaNossa(ordem, `A assinatura ${sub.id} tem desconto. Decida se ele vale no G antes do ok.`);
  return { ...preco, sub };
}

/** Erro que só a gente conserta: chave sem permissão, ou pedido que o Stripe não aceita. */
const eNosso = (e: unknown): boolean => ["StripePermissionError", "StripeAuthenticationError", "StripeInvalidRequestError"].includes((e as { type?: string } | null)?.type ?? "");

const jaPaga = (sub: Stripe.Subscription, priceId: string): boolean => sub.status === "active" && sub.items.data[0]?.price.id === priceId;

export async function verOk(stripe: Stripe, quem: QuemDaOk, agora = new Date()): Promise<ValorDoOk> {
  const ordem = await montagemNoPrazo(quem.tenantId, agora);
  try {
    const { priceId, sub } = await preparar(stripe, ordem);
    const vistoEm = Math.floor(agora.getTime() / 1000);
    const porMesCents = G_PLAN.priceCents;
    if (!sub) return { jeito: "checkout", hojeCents: porMesCents, porMesCents, vistoEm };
    if (jaPaga(sub, priceId)) return { jeito: "paga" };
    return { jeito: sub.status === "trialing" ? "teste" : "assinatura", hojeCents: await valorDeHoje(stripe, sub, priceId, vistoEm), porMesCents, vistoEm };
  } catch (e) {
    if (eNosso(e)) return faltaNossa(ordem, `O Stripe recusou a prévia do ok: ${(e as Error).message}`);
    throw e;
  }
}

export async function darOk(stripe: Stripe, quem: QuemDaOk, visto: { hojeCents: number; vistoEm: number }, agora = new Date()): Promise<ResultadoDoOk> {
  const ordem = await montagemNoPrazo(quem.tenantId, agora);
  const segundos = Math.floor(agora.getTime() / 1000);
  if (visto.vistoEm > segundos || visto.vistoEm < segundos - VALOR_VALE_S) throw new OkRecusado(409, "O valor de hoje mudou. Confira de novo antes do ok.");

  // Uma chamada por vez: dois cliques e duas abas param aqui.
  const vez = await claimSetupOk(quem.tenantId, ordem.id, quem.actorUserId, agora, new Date(agora.getTime() - OK_EM_ANDAMENTO_MS));
  if (!vez) throw new OkRecusado(409, "Seu ok já está sendo registrado. Espere um instante e atualize a página.");
  const soltar = () => releaseSetupOk(quem.tenantId, ordem.id, vez);
  try {
    const { planId, priceId, sub } = await preparar(stripe, ordem);
    const metadata = { tenant_id: quem.tenantId, plan_id: planId, plan_code: G_PLAN.code, setup_order_id: ordem.id, ok_by: quem.actorUserId };
    if (sub && jaPaga(sub, priceId)) return { paga: true };
    if (sub) {
      const item = conferirAssinatura(sub);
      if ((await valorDeHoje(stripe, sub, priceId, visto.vistoEm)) !== visto.hojeCents) throw new OkRecusado(409, "O valor de hoje mudou. Confira de novo antes do ok.");
      // `error_if_incomplete`: o banco recusou, nada muda, e ela segue no plano que paga.
      await stripe.subscriptions.update(
        sub.id,
        { ...mudanca(sub, item.id, priceId, visto.vistoEm), metadata: { ...sub.metadata, ...metadata }, payment_behavior: "error_if_incomplete" },
        { idempotencyKey: `montagem-ok:${ordem.id}:${vez}` },
      );
      return { paga: true };
    }
    if (visto.hojeCents !== G_PLAN.priceCents) throw new OkRecusado(409, "O valor de hoje mudou. Confira de novo antes do ok.");
    const customerId = await resolveTenantCustomerId({ supabase: getSupabaseAdmin(), stripe, tenantId: quem.tenantId, email: quem.email, authUserId: quem.authUserId });
    const url = await checkoutDoG(stripe, { customerId, priceId, planId, ordem, metadata, agora });
    // Largou o checkout? A montagem segue aberta, e o próximo clique volta para a mesma página de pagamento.
    await soltar();
    return { url };
  } catch (e) {
    // Sem resposta do Stripe não dá para saber se cobrou: a vez fica presa uns minutos, e a próxima confere antes.
    const tipo = (e as { type?: string } | null)?.type;
    const semResposta = tipo === "StripeConnectionError" || tipo === "StripeAPIError";
    if (!semResposta) await soltar().catch((falha) => console.error(`[montagem/ok] ${quem.tenantId}: a vez ficou presa: ${(falha as Error).message}`));
    if (tipo === "StripeCardError") throw new OkRecusado(402, "O banco não aprovou, e nada foi cobrado. Troque o cartão em Gerenciar cobrança, em Configurações › Plano, e tente de novo.");
    if (eNosso(e)) return faltaNossa(ordem, `O Stripe recusou o ok: ${(e as Error).message}`);
    throw e;
  }
}

async function checkoutDoG(
  stripe: Stripe,
  i: { customerId: string; priceId: string; planId: string; ordem: SetupOrder; metadata: Record<string, string>; agora: Date },
): Promise<string> {
  for await (const s of stripe.checkout.sessions.list({ customer: i.customerId, status: "open", limit: 100 })) {
    if (s.metadata?.setup_order_id === i.ordem.id && s.url) return s.url;
    // Página de pagamento de outro plano esquecida em outra aba: paga depois do G, viraria uma segunda assinatura.
    if (s.mode === "subscription" && !isAddon(s.metadata) && s.metadata?.tenant_id === i.ordem.tenant_id) await stripe.checkout.sessions.expire(s.id);
  }
  const base = checkoutSessionParams({ customerId: i.customerId, priceId: i.priceId, appUrl: getAppUrl(), tenantId: i.ordem.tenant_id, planId: i.planId, planCode: G_PLAN.code, comTeste: false });
  const sessao = await stripe.checkout.sessions.create({
    ...base,
    // Só cartão: o boleto levaria dias para virar assinatura, e a montagem poderia vencer no meio.
    payment_method_types: ["card"],
    expires_at: Math.floor(i.agora.getTime() / 1000) + SESSAO_S,
    cancel_url: `${getAppUrl()}/painel/montagem`,
    metadata: i.metadata,
    subscription_data: { metadata: i.metadata },
  });
  if (!sessao.url) throw new Error("o Stripe não devolveu a página de pagamento");
  return sessao.url;
}

/** A montagem acabou: a página de pagamento dela, se estiver aberta em outra aba, fecha. Melhor esforço: ela vence em meia hora. */
export async function fecharCheckoutDoOk(stripe: () => Stripe, ordem: Pick<SetupOrder, "id" | "tenant_id">): Promise<void> {
  try {
    for (const customer of await clientesDaLoja(ordem.tenant_id)) {
      for await (const s of stripe().checkout.sessions.list({ customer, status: "open", limit: 100 })) {
        if (s.metadata?.setup_order_id === ordem.id) await stripe().checkout.sessions.expire(s.id);
      }
    }
  } catch (e) {
    console.error(`[montagem/ok] ${ordem.tenant_id}: a página de pagamento ficou aberta: ${e instanceof Error ? e.message : String(e)}`);
  }
}
