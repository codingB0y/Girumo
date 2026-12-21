import "server-only";

import { credencialDoGoogle, type CredencialDoGoogle } from "@/lib/chat/google-credencial";
import { contaDeServico } from "@/lib/google/conta-de-servico";
import { depsComToken, enviarConversao, type ConversaoDoGoogle, type ResultadoDoEnvio } from "@/lib/google/data-manager";
import { marcarEvento } from "@/lib/stores/chat-sessions";
import { marcarReautorizar } from "@/lib/stores/googleads-conexoes";

/**
 * Conversão do chat do site no Google Ads pela Data Manager API, no molde do `lead-meta.ts`. Sai só do
 * `concluir` que criou o cadastro, com o `event_id` da sessão como `transactionId` (o mesmo que a tag do
 * site manda, e é por ele que o Google deduplica). Só o gclid, o id da conversa e a hora saem.
 *
 * Conta e conversão são as do ajuste do PRÓPRIO chat da loja (`ajustes.googleAds`). A credencial é a da loja
 * quando a conta é a que ela conectou; senão, a conta de serviço do Girumo (`google-credencial.ts`).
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

export type ResultadoDaConversao = "enviado" | "sem_conta" | "sem_clique" | "sem_credencial" | "reautorizar" | "falhou";

const DEPS = {
  temCredencial: (): boolean => contaDeServico() !== null,
  credencial: (tenantId: string, conta: string): Promise<CredencialDoGoogle> => credencialDoGoogle(tenantId, conta),
  /** `token`: o da loja; sem ele, a conta de serviço. */
  enviar: (c: ConversaoDoGoogle, validateOnly: boolean, token?: string): Promise<ResultadoDoEnvio> =>
    enviarConversao(c, validateOnly, token ? depsComToken(token) : undefined),
  marcarReautorizar,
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
    const credencial = await deps.credencial(l.tenantId, l.conta);
    if (credencial.tipo === "reautorizar") {
      console.warn(`[chat/gads] ${l.tenantId}: conversão não saiu: a loja precisa conectar o Google de novo`);
      return "reautorizar";
    }
    if (credencial.tipo === "sem_entrada") {
      console.warn(`[chat/gads] ${l.tenantId}: conversão não saiu: sem token da loja`);
      return "falhou";
    }
    const loja = credencial.tipo === "loja" ? credencial : null;
    if (!loja && !deps.temCredencial()) return "sem_credencial";
    const r = await deps.enviar(
      {
        conta: l.conta,
        conversao: l.conversao,
        transactionId: l.eventId,
        quando: l.quando,
        gclid,
        ...(loja ? { loginConta: loja.loginConta } : {}),
      },
      false,
      loja?.token,
    );
    if (!r.ok) {
      // O Google pode repetir o identificador na mensagem: ele não vai para o log.
      console.warn(`[chat/gads] ${l.tenantId}: conversão recusada (${r.status}): ${r.erro.split(gclid).join("[clique]")}`);
      if (loja && r.status === 401) {
        try {
          await deps.marcarReautorizar(l.tenantId, "api_401", loja.selo);
        } catch {
          console.warn(`[chat/gads] ${l.tenantId}: não marcou reautorizar`);
        }
        return "reautorizar";
      }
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
