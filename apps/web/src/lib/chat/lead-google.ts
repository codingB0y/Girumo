import "server-only";

import { contaDeServico } from "@/lib/google/conta-de-servico";
import { enviarConversao, type ConversaoDoGoogle, type ResultadoDoEnvio } from "@/lib/google/data-manager";
import { marcarEvento } from "@/lib/stores/chat-sessions";

/**
 * Conversão do chat do site no Google Ads pela Data Manager API, no molde do `lead-meta.ts`. Sai só do
 * `concluir` que criou o cadastro, com o `event_id` da sessão como `transactionId` (o mesmo que a tag do
 * site manda, e é por ele que o Google deduplica). Só o gclid, o id da conversa e a hora saem.
 *
 * Conta e conversão são as do ajuste do PRÓPRIO chat da loja (`ajustes.googleAds`); a conta de serviço é
 * do Girumo, lida da variável de ambiente.
 */

export type ConversaoDoChat = {
  tenantId: string;
  sessaoId: string;
  eventId: string;
  quando: Date;
  conta: string | null;
  conversao: string | null;
  gclid: string | null;
};

export type ResultadoDaConversao = "enviado" | "sem_conta" | "sem_clique" | "sem_credencial" | "falhou";

const DEPS = {
  temCredencial: (): boolean => contaDeServico() !== null,
  enviar: (c: ConversaoDoGoogle, validateOnly: boolean): Promise<ResultadoDoEnvio> => enviarConversao(c, validateOnly),
  marcar: marcarEvento,
};
export type DepsDaConversao = typeof DEPS;

/**
 * Envia e NUNCA lança: roda no `after()` do `concluir`. O log leva a loja e o erro do Google, nunca
 * telefone, e-mail, nome, gclid ou conta. Só carimba `gads_sent_at` quando o Google aceitou.
 */
export async function enviarConversaoDoChat(l: ConversaoDoChat, deps: DepsDaConversao = DEPS): Promise<ResultadoDaConversao> {
  try {
    if (!l.conta || !l.conversao) return "sem_conta";
    const gclid = l.gclid?.trim();
    if (!gclid) return "sem_clique";
    if (!deps.temCredencial()) return "sem_credencial";
    const r = await deps.enviar(
      { conta: l.conta, conversao: l.conversao, transactionId: l.eventId, quando: l.quando, gclid },
      false,
    );
    if (!r.ok) {
      // O Google pode repetir o identificador na mensagem: ele não vai para o log.
      console.warn(`[chat/gads] ${l.tenantId}: conversão recusada (${r.status}): ${r.erro.split(gclid).join("[clique]")}`);
      return "falhou";
    }
    // "Aceita" = recebida para processar, não contada. O pedido não é dado pessoal e permite consultar o diagnóstico no Google.
    console.log(`[chat/gads] ${l.tenantId}: conversão aceita (pedido ${r.requestId ?? "sem id"})`);
  } catch (e) {
    console.warn(`[chat/gads] ${l.tenantId}: conversão não saiu: ${e instanceof Error ? e.message : String(e)}`);
    return "falhou";
  }
  try {
    await deps.marcar(l.tenantId, l.sessaoId, "gads");
  } catch (e) {
    // O Google já recebeu: a falha é só do carimbo.
    console.warn(`[chat/gads] ${l.tenantId}: conversão enviada, carimbo não gravado: ${e instanceof Error ? e.message : String(e)}`);
  }
  return "enviado";
}
