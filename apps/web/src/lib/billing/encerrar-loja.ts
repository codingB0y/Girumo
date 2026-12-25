import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";

import { encerrarWhatsapp } from "@/lib/jornada/conversa/desligar";
import { desligarJornada } from "@/lib/jornada/desligar-jornada";
import { desligarMeta } from "@/lib/jornada/gasto/meta-desligar";

/**
 * Para de cobrar e de postar em nome de uma loja: fecha no Stripe a página de
 * pagamento que estiver aberta, cancela toda assinatura viva do customer dela
 * (plano e add-on do Instagram), apaga os agendamentos pendentes (inclusive os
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
  /** `whatsappSaiu: false`: algum número pode ter ficado na Zernio; quem apaga a loja de vez não pode seguir. */
  | { error: null; assinaturas: number; agendamentos: number; envios: number; whatsappSaiu: boolean };

/** O customer mora no tenant e é único por loja (`organizations_stripe_customer_id_key`): o que é dele é desta loja. */
async function clienteNoStripe(supabase: SupabaseClient, tenantId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("organizations")
    .select("stripe_customer_id")
    .eq("id", tenantId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(`Falha ao ler a loja: ${error.message}`);
  return (data?.stripe_customer_id as string | null | undefined) ?? null;
}

async function assinaturasVivas(stripe: Stripe, customer: string): Promise<string[]> {
  const vivas: string[] = [];
  for await (const s of stripe.subscriptions.list({ customer, status: "all", limit: 100 })) {
    if (!STATUS_FINAIS.has(s.status)) vivas.push(s.id);
  }
  return vivas;
}

/**
 * A loja tem assinatura que cobra, ou ainda pode cobrar? Lê o Stripe, e não o espelho no banco: o webhook descarta a que foi
 * criada à mão no Dashboard e pode atrasar, e `past_due` não concede plano, mas segue cobrando. Erro sobe.
 */
export async function aindaCobra(i: { supabase: SupabaseClient; stripe: () => Stripe; tenantId: string }): Promise<boolean> {
  const customer = await clienteNoStripe(i.supabase, i.tenantId);
  return customer !== null && (await assinaturasVivas(i.stripe(), customer)).length > 0;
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
}): Promise<EncerramentoDaLoja> {
  const { supabase, tenantId } = i;

  let customer: string | null;
  try {
    customer = await clienteNoStripe(supabase, tenantId);
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }

  let assinaturas = 0;
  if (customer) {
    try {
      const stripe = i.stripe();
      // Antes das assinaturas: paga depois disto, a página aberta em outra aba viraria uma cobrança nova.
      const abertas: string[] = [];
      for await (const s of stripe.checkout.sessions.list({ customer, status: "open", limit: 100 })) abertas.push(s.id);
      for (const id of abertas) await stripe.checkout.sessions.expire(id);
      const vivas = await assinaturasVivas(stripe, customer);
      // O webhook (`customer.subscription.deleted`) grava o `canceled` no espelho local.
      for (const id of vivas) await stripe.subscriptions.cancel(id);
      assinaturas = vivas.length;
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
  const { error: planoError } = await supabase.from("subscriptions").update({ status: "canceled" }).eq("tenant_id", tenantId).neq("status", "canceled");
  if (planoError) return { error: `Falha ao encerrar o plano: ${planoError.message}` };

  // Depois do que pode falhar: se algo acima desistiu, a loja fica inteira.
  // A Jornada antes das conexões, como no interruptor do admin. Falha aqui não segura o encerramento.
  try {
    await (i.desligarJornada ?? desligarJornada)(tenantId);
  } catch (e) {
    console.error(`[billing/encerrar-loja] ${tenantId}: a Jornada ficou ligada: ${e instanceof Error ? e.message : String(e)}`);
  }
  const [, whatsappSaiu] = await Promise.all([(i.desligarMeta ?? desligarMeta)(tenantId), (i.encerrarWhatsapp ?? encerrarWhatsapp)(tenantId)]);

  return { error: null, assinaturas, agendamentos: agendamentos?.length ?? 0, envios: envios?.length ?? 0, whatsappSaiu };
}

/** O que o encerramento fez, para a resposta do admin. */
export function resumoDoEncerramento(e: { assinaturas: number; agendamentos: number; envios: number }): string {
  return `Canceladas: ${e.assinaturas} assinatura(s) no Stripe, ${e.agendamentos} agendamento(s) e ${e.envios} envio(s) na fila.`;
}
