import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";

import { encerrarWhatsapp } from "@/lib/jornada/conversa/desligar";
import { desligarJornada } from "@/lib/jornada/desligar-jornada";
import { desligarMeta } from "@/lib/jornada/gasto/meta-desligar";

import { applyPlan } from "./apply-plan";
import { dadoAMao } from "./manual-grant";
import { closeSetup } from "./setup-order";

/**
 * Para de cobrar e de postar em nome de uma loja: fecha no Stripe a página de
 * pagamento que estiver aberta, cancela toda assinatura viva dela (plano e
 * add-on do Instagram), apaga os agendamentos pendentes (inclusive os
 * que repetem todo dia), cancela os envios ainda na fila e encerra o plano que
 * não tem assinatura lá.
 *
 * Existe porque "deletar conta" e o suspender/excluir do admin mexiam só no
 * banco: o login sumia e o cartão seguia cobrado todo mês, sem ninguém para
 * abrir o portal e cancelar.
 *
 * O Stripe vem primeiro e, se falhar, nada mais muda: quem chama desiste (não
 * apaga o login, não suspende) e a loja fica inteira, como estava. Repetir é
 * seguro — assinatura já cancelada é pulada, agendamento apagado não volta.
 *
 * Desliga a Jornada (a loja encerrada deixa de ser lida por ela), a conexão de anúncios
 * da Meta e os números da API oficial do WhatsApp (custo). Reativar a loja não religa nada: o admin liga de novo.
 * Não desconecta o número na Evolution nem apaga os dados da loja. Chat, links e Bling seguem no ar, e sem a Jornada
 * o que eles mandam à Meta e ao Google não confere a resposta ao aviso (`podeMandar`).
 *
 * `stripe` é uma fábrica (`getStripe`) para a loja que nunca assinou não exigir
 * `STRIPE_SECRET_KEY` — em dev sem a chave, `getStripe()` lança.
 */

/** Status que já não cobram nem vão cobrar; todo o resto ainda pode virar fatura. */
const STATUS_FINAIS: ReadonlySet<Stripe.Subscription.Status> = new Set(["canceled", "incomplete_expired"]);

export type EncerramentoDaLoja =
  | { error: string }
  /**
   * `whatsappSaiu: false`: algum número pode ter ficado na Zernio; quem apaga a loja de vez não pode seguir.
   * `planoDado`: acabou também um plano que o admin tinha dado à mão. Reativar a loja não o traz de volta.
   */
  | { error: null; assinaturas: number; agendamentos: number; envios: number; planoDado: boolean; whatsappSaiu: boolean };

/**
 * Os customers da loja no Stripe: o dela e, quando é outro, o da assinatura que o webhook gravou no espelho. O dela é único
 * por loja (`organizations_stripe_customer_id_key`). O do espelho pode ter sido montado à mão no Dashboard e servir a duas.
 */
async function clientesNoStripe(supabase: SupabaseClient, tenantId: string): Promise<string[]> {
  const loja = await supabase.from("organizations").select("stripe_customer_id").eq("id", tenantId).eq("tenant_id", tenantId).maybeSingle();
  if (loja.error) throw new Error(`Falha ao ler a loja: ${loja.error.message}`);
  const espelho = await supabase.from("subscriptions").select("stripe_customer_id").eq("tenant_id", tenantId).maybeSingle();
  if (espelho.error) throw new Error(`Falha ao ler a assinatura da loja: ${espelho.error.message}`);
  const ids = [loja.data?.stripe_customer_id, espelho.data?.stripe_customer_id] as (string | null | undefined)[];
  return [...new Set(ids.filter((id): id is string => !!id))];
}

/** O que o app cria leva a loja nos metadados. O que diz ser de outra fica: quem encerra aquela é ela. */
const daLoja = (o: { metadata?: Stripe.Metadata | null }, tenantId: string) => (o.metadata?.tenant_id || tenantId) === tenantId;

async function assinaturasVivas(stripe: Stripe, customers: string[], tenantId: string): Promise<string[]> {
  const vivas: string[] = [];
  for (const customer of customers) {
    for await (const s of stripe.subscriptions.list({ customer, status: "all", limit: 100 })) {
      if (!STATUS_FINAIS.has(s.status) && daLoja(s, tenantId)) vivas.push(s.id);
    }
  }
  return vivas;
}

/**
 * A loja tem assinatura que cobra, ou ainda pode cobrar? Lê o Stripe, e não o espelho no banco: o webhook descarta a que foi
 * criada à mão no Dashboard e pode atrasar, e `past_due` não concede plano, mas segue cobrando. Erro sobe.
 */
export async function aindaCobra(i: { supabase: SupabaseClient; stripe: () => Stripe; tenantId: string }): Promise<boolean> {
  const customers = await clientesNoStripe(i.supabase, i.tenantId);
  return customers.length > 0 && (await assinaturasVivas(i.stripe(), customers, i.tenantId)).length > 0;
}

export async function encerrarLoja(i: {
  supabase: SupabaseClient;
  stripe: () => Stripe;
  tenantId: string;
  /** Desliga a conexão de anúncios da Meta, que é cobrada da Girumo. Melhor esforço. */
  desligarMeta?: (tenantId: string) => Promise<unknown>;
  /** O mesmo para os números do WhatsApp do atendimento ligados pela API oficial. */
  encerrarWhatsapp?: (tenantId: string) => Promise<boolean>;
  /** Desliga o interruptor da Jornada. Melhor esforço. */
  desligarJornada?: (tenantId: string) => Promise<unknown>;
  /** Desliga o que o plano deu (`apply-plan.ts`). Melhor esforço. */
  tirarPlano?: (tenantId: string) => Promise<unknown>;
  /** Encerra a montagem do G que estiver aberta (`setup-order.ts`). Melhor esforço: se falhar, o cron encerra. */
  encerrarMontagem?: (tenantId: string) => Promise<unknown>;
}): Promise<EncerramentoDaLoja> {
  const { supabase, tenantId } = i;

  let customers: string[];
  try {
    customers = await clientesNoStripe(supabase, tenantId);
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }

  let canceladas: string[] = [];
  if (customers.length) {
    try {
      const stripe = i.stripe();
      // Antes das assinaturas: paga depois disto, a página aberta em outra aba viraria uma cobrança nova.
      const abertas: string[] = [];
      for (const customer of customers) {
        for await (const s of stripe.checkout.sessions.list({ customer, status: "open", limit: 100 })) if (daLoja(s, tenantId)) abertas.push(s.id);
      }
      for (const id of abertas) await stripe.checkout.sessions.expire(id);
      const vivas = await assinaturasVivas(stripe, customers, tenantId);
      // O webhook (`customer.subscription.deleted`) grava o `canceled` no espelho local.
      for (const id of vivas) await stripe.subscriptions.cancel(id);
      canceladas = vivas;
    } catch (err) {
      return { error: `Falha ao cancelar a assinatura no Stripe: ${err instanceof Error ? err.message : String(err)}` };
    }
  }

  const { data: agendamentos, error: agendamentosError } = await supabase
    .from("schedules")
    .delete()
    .eq("tenant_id", tenantId)
    .eq("status", "pending")
    .select("id");
  if (agendamentosError) return { error: `Falha ao cancelar agendamentos: ${agendamentosError.message}` };

  // Só `queued`: o que está `processing` já saiu para o WhatsApp (mesma regra de `cancelBroadcast`).
  const { data: envios, error: enviosError } = await supabase
    .from("engine_commands")
    .update({ status: "canceled" })
    .eq("tenant_id", tenantId)
    .eq("status", "queued")
    .select("id");
  if (enviosError) return { error: `Falha ao cancelar envios na fila: ${enviosError.message}` };

  // O webhook grava o cancelamento das assinaturas do Stripe. Isto cobre o plano que não tem uma: o que o admin deu à mão e o
  // antigo grátis. Sem isto a loja encerrada seguiria "com plano", e a exclusão dela esperaria para sempre.
  const { data: planos, error: planoError } = await supabase
    .from("subscriptions")
    .update({ status: "canceled" })
    .eq("tenant_id", tenantId)
    .neq("status", "canceled")
    .select("stripe_subscription_id, metadata");
  if (planoError) return { error: `Falha ao encerrar o plano: ${planoError.message}` };
  // Quem ganhou o plano e depois assinou guarda o rastro dos dois: o que acabou é o pago.
  const planoDado = (planos ?? []).some((p) => dadoAMao(p.metadata) && !canceladas.includes(p.stripe_subscription_id as string));

  // Depois do que pode falhar: se algo acima desistiu, a loja fica inteira.
  // A Jornada antes das conexões, como no interruptor do admin. Falha aqui não segura o encerramento.
  try {
    await (i.desligarJornada ?? desligarJornada)(tenantId);
  } catch (e) {
    console.error(`[billing/encerrar-loja] ${tenantId}: a Jornada ficou ligada: ${e instanceof Error ? e.message : String(e)}`);
  }
  const [, whatsappSaiu] = await Promise.all([(i.desligarMeta ?? desligarMeta)(tenantId), (i.encerrarWhatsapp ?? encerrarWhatsapp)(tenantId)]);

  // Antes do plano: com a montagem aberta, `applyPlan` mantém o G ligado.
  try {
    await (i.encerrarMontagem ?? ((id: string) => closeSetup(id, "cancelada")))(tenantId);
  } catch (e) {
    console.error(`[billing/encerrar-loja] ${tenantId}: a montagem do G ficou aberta: ${e instanceof Error ? e.message : String(e)}`);
  }

  // O webhook não faz isto por nós: a linha acima já está `canceled` quando ele chega, e o plano dado à mão nem tem webhook.
  // Reativada, a loja voltaria com as funções sem plano.
  try {
    await (i.tirarPlano ?? ((id: string) => applyPlan(id, null)))(tenantId);
  } catch (e) {
    console.error(`[billing/encerrar-loja] ${tenantId}: as funções do plano ficaram: ${e instanceof Error ? e.message : String(e)}`);
  }

  return {
    error: null, assinaturas: canceladas.length, agendamentos: agendamentos?.length ?? 0, envios: envios?.length ?? 0, planoDado, whatsappSaiu,
  };
}

/** O que o encerramento fez, para a resposta do admin. */
export function resumoDoEncerramento(e: { assinaturas: number; agendamentos: number; envios: number; planoDado: boolean }): string {
  const canceladas = `Canceladas: ${e.assinaturas} assinatura(s) no Stripe, ${e.agendamentos} agendamento(s) e ${e.envios} envio(s) na fila.`;
  return e.planoDado ? `${canceladas} O plano dado à mão também acabou: se reativar a loja, dê de novo.` : canceladas;
}
