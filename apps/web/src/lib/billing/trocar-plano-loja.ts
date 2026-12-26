import "server-only";

import type Stripe from "stripe";

import { linhasDosRecursos } from "@/components/home/conteudo";
import { openSetupOrder } from "@/lib/stores/setup-orders";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { yampiEmUso } from "@/lib/yampi/fora-do-plano";

import { linhaAtualDaLoja, planoDaAssinatura, planosPeloPreco } from "./plano-da-assinatura";
import { getStripePriceId } from "./plans";
import { getStripe } from "./stripe";
import { clienteDaCobranca } from "./tenant-customer";
import {
  chaveDaTroca,
  dataDaPreviaVale,
  decidirTroca,
  oQueMuda,
  paramsDaPrevia,
  paramsDaTroca,
  planoQueTroca,
  planosVivos,
  previaDaFatura,
  type DecisaoDaTroca,
  type FatosDaTroca,
  type Troca,
} from "./trocar-plano";
import { PREVIA_VENCIDA, type RecusaDaTroca, type RespostaDaPrevia } from "./trocar-plano-texto";
import { planShortLabel } from "./plan-catalog";

/**
 * A troca entre P e M: lê a loja e o Stripe na hora, e chama. Nada aqui escreve em `subscriptions` nem liga função: isso é do
 * webhook. Erro de leitura lança, e a rota responde 5xx: "não consegui ler" nunca vira "pode trocar".
 */

type Decidida = { decisao: DecisaoDaTroca; planId: string };

async function lerLinha(tenantId: string): Promise<FatosDaTroca["linha"]> {
  const { data, error } = await getSupabaseAdmin().from("subscriptions").select("status, metadata, plans(code)").eq("tenant_id", tenantId).maybeSingle();
  if (error) throw new Error(`subscriptions: ${error.message}`);
  if (!data) return null;
  const plano = data.plans as unknown as { code?: string } | null;
  return { status: data.status, planoDaLinha: plano?.code ?? null, metadata: data.metadata };
}

async function lerAssinaturas(tenantId: string): Promise<Stripe.Subscription[]> {
  const customer = await clienteDaCobranca(tenantId);
  if (!customer) return [];
  const todas: Stripe.Subscription[] = [];
  const expand = ["data.latest_invoice", "data.discounts.source.coupon"];
  for await (const s of getStripe().subscriptions.list({ customer, status: "all", limit: 100, expand })) todas.push(s);
  return todas;
}

/** `plans` é catálogo global: sem filtro de loja, de propósito (ver /api/plans). */
async function lerPlanoNovo(code: string): Promise<{ id: string; preco: Stripe.Price }> {
  const { data, error } = await getSupabaseAdmin().from("plans").select("id, stripe_price_id").eq("code", code).eq("active", true).maybeSingle();
  if (error) throw new Error(`plans: ${error.message}`);
  const priceId = (data?.stripe_price_id as string | null | undefined) ?? getStripePriceId(code);
  if (!data || !priceId) throw new Error(`plans: ${code} sem preço no Stripe`);
  return { id: String(data.id), preco: await getStripe().prices.retrieve(priceId) };
}

async function lerPlanoAtual(tenantId: string, vivas: readonly Stripe.Subscription[]): Promise<string | null> {
  if (vivas.length !== 1) return null;
  const supabase = getSupabaseAdmin();
  // A mesma regra do webhook: é ele que grava o plano depois.
  const plano = await planoDaAssinatura(vivas[0], planosPeloPreco(supabase), linhaAtualDaLoja(supabase, tenantId));
  if (plano.error) throw new Error(plano.error);
  return plano.planCode;
}

async function decidir(tenantId: string, alvo: string): Promise<Decidida> {
  const base: FatosDaTroca = { tenantId, alvo, assinaturas: [], planoAtual: null, linha: null, montagemAberta: false, precoNovo: null };
  const para = planoQueTroca(alvo);
  if (!para) return { decisao: decidirTroca(base), planId: "" };

  const [linha, montagem, assinaturas, novo] = await Promise.all([lerLinha(tenantId), openSetupOrder(tenantId), lerAssinaturas(tenantId), lerPlanoNovo(para.code)]);
  const planoAtual = await lerPlanoAtual(tenantId, planosVivos(assinaturas));
  const decisao = decidirTroca({ ...base, assinaturas, planoAtual, linha, montagemAberta: montagem !== null, precoNovo: novo.preco });
  return { decisao, planId: novo.id };
}

async function lerFuncoes(tenantId: string) {
  const [{ data, error }, emUso] = await Promise.all([
    getSupabaseAdmin().from("tenant_settings").select("journey_enabled, chat_enabled, instagram_enabled, plan_features").eq("tenant_id", tenantId).maybeSingle(),
    yampiEmUso(tenantId),
  ]);
  if (error) throw new Error(`tenant_settings: ${error.message}`);
  return {
    switches: { journey: data?.journey_enabled === true, chat: data?.chat_enabled === true, instagram: data?.instagram_enabled === true },
    lista: (data?.plan_features as string[] | null | undefined) ?? null,
    yampiEmUso: emUso,
  };
}

const recusar = (d: Extract<DecisaoDaTroca, { tipo: "recusa" }>): RecusaDaTroca => ({ code: d.code, saida: d.saida, error: d.error });

type Resultado<T> = { ok: true; corpo: T } | { ok: false; recusa: RecusaDaTroca };

/** O que muda e quanto custa. Só lê. */
export async function preverTroca(tenantId: string, alvo: string, agora = new Date()): Promise<Resultado<RespostaDaPrevia>> {
  const { decisao, planId } = await decidir(tenantId, alvo);
  if (decisao.tipo === "recusa") return { ok: false, recusa: recusar(decisao) };
  if (decisao.tipo === "nada_muda") return { ok: true, corpo: { mudou: false } };

  const { sub, de, para, precoNovo } = decisao;
  const troca: Troca = { sub, precoNovo, planId, planCode: para.code, prorationDate: Math.floor(agora.getTime() / 1000), agora };
  const [fatura, funcoes] = await Promise.all([getStripe().invoices.createPreview(paramsDaPrevia(troca)), lerFuncoes(tenantId)]);
  const { ganha, perde, fica } = oQueMuda({ de, para, ...funcoes });
  return {
    ok: true,
    corpo: {
      mudou: true,
      sentido: para.priceCents > de.priceCents ? "subir" : "descer",
      de: de.code,
      para: para.code,
      prorationDate: troca.prorationDate,
      previa: previaDaFatura(fatura, troca),
      ganha: linhasDosRecursos(ganha),
      perde: linhasDosRecursos(perde),
      fica: linhasDosRecursos(fica),
      soltaConexoes: perde.includes("journey"),
    },
  };
}

/** Troca, com a prévia que ela viu na mão. `totalCents` é o da tela: se a conta de agora é outra, ela confere de novo. */
export async function trocarPlano(
  tenantId: string,
  pedido: { alvo: string; prorationDate: unknown; totalCents: unknown },
  autor: string | null,
  agora = new Date(),
): Promise<Resultado<{ mudou: boolean }>> {
  const { decisao, planId } = await decidir(tenantId, pedido.alvo);
  if (decisao.tipo === "recusa") return { ok: false, recusa: recusar(decisao) };
  // O segundo clique chega aqui: a primeira troca já está no Stripe.
  if (decisao.tipo === "nada_muda") return { ok: true, corpo: { mudou: false } };

  const { sub, de, para, precoNovo } = decisao;
  if (!dataDaPreviaVale(pedido.prorationDate, sub, agora)) return { ok: false, recusa: PREVIA_VENCIDA };
  const troca: Troca = { sub, precoNovo, planId, planCode: para.code, prorationDate: pedido.prorationDate, agora };
  const conta = await getStripe().invoices.createPreview(paramsDaPrevia(troca));
  if (conta.amount_due !== pedido.totalCents) return { ok: false, recusa: PREVIA_VENCIDA };

  await getStripe().subscriptions.update(sub.id, paramsDaTroca(troca), { idempotencyKey: chaveDaTroca(troca) });

  const { error } = await getSupabaseAdmin().from("logs").insert({
    tenant_id: tenantId,
    actor_user_id: autor,
    level: "info",
    event: "stripe.plano.trocado",
    message: `Plano trocado no painel: do ${planShortLabel(de)} para o ${planShortLabel(para)}.`,
    metadata: { stripe_subscription_id: sub.id, de: de.code, para: para.code },
  });
  // O Stripe já mudou: falhar aqui faria ela trocar de novo.
  if (error) console.error(`[billing/trocar] ${tenantId}: o registro da troca falhou: ${error.message}`);
  return { ok: true, corpo: { mudou: true } };
}
