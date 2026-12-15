import "server-only";

import { contaDeServico } from "@/lib/google/conta-de-servico";
import { enviarConversao, type ConversaoDoGoogle, type ResultadoDoEnvio } from "@/lib/google/data-manager";
import { conversaDoChatComClique } from "@/lib/stores/chat-sessions";

/**
 * "Testar conexão" da aba Instalar: manda ao Google, com `validateOnly`, o clique da conversa mais recente
 * deste chat. O Google só confere (acesso, conta, ação de conversão); nada é gravado lá nem aqui. A conta e a
 * conversão são sempre as do chat SALVO, nunca as de um pedido. O clique não aparece no texto devolvido.
 */

export type ResultadoDoTeste = "ok" | "sem_conta" | "sem_credencial" | "sem_conversa" | "sem_acesso" | "sem_entrada" | "recusou";
export type RespostaDoTesteDoGoogle = { resultado: ResultadoDoTeste; texto: string };

export const TEXTO_DO_TESTE_DO_GOOGLE = {
  ok: "Tudo certo. O Google aceitou o teste. Nada foi gravado.",
  sem_conta: "Preencha e salve a conta e a ação de conversão antes de testar.",
  sem_credencial: "O envio ao Google Ads ainda não está disponível.",
  sem_conversa:
    "Para testar, o Girumo precisa de uma conversa que veio de um anúncio do Google. Assim que a primeira chegar, o teste fica disponível.",
  sem_acesso: "O Google recusou o acesso. Confira se o e-mail acima foi adicionado como usuário na conta e se o ID da conta está certo.",
  sem_entrada: "O Girumo não conseguiu entrar no Google agora. Tente de novo em alguns minutos.",
} as const;

const MAX_ERRO = 300;

export type DepsDoTeste = {
  temCredencial: () => boolean;
  conversaComClique: (tenantId: string, chatId: string) => Promise<{ eventId: string; gclid: string } | null>;
  enviar: (c: ConversaoDoGoogle, validateOnly: boolean) => Promise<ResultadoDoEnvio>;
  agora: () => Date;
};

const DEPS: DepsDoTeste = {
  temCredencial: () => contaDeServico() !== null,
  conversaComClique: conversaDoChatComClique,
  enviar: (c, validateOnly) => enviarConversao(c, validateOnly),
  agora: () => new Date(),
};

const pronto = (resultado: Exclude<ResultadoDoTeste, "recusou">): RespostaDoTesteDoGoogle => ({
  resultado,
  texto: TEXTO_DO_TESTE_DO_GOOGLE[resultado],
});

export async function testarGoogleAds(
  tenantId: string,
  chatId: string,
  googleAds: { conta: string | null; conversao: string | null },
  deps: DepsDoTeste = DEPS,
): Promise<RespostaDoTesteDoGoogle> {
  const { conta, conversao } = googleAds;
  if (!conta || !conversao) return pronto("sem_conta");
  if (!deps.temCredencial()) return pronto("sem_credencial");
  const conversa = await deps.conversaComClique(tenantId, chatId);
  if (!conversa) return pronto("sem_conversa");
  const r = await deps.enviar({ conta, conversao, transactionId: conversa.eventId, quando: deps.agora(), gclid: conversa.gclid }, true);
  if (r.ok) return pronto("ok");
  // Sem token ou rede caída: o Google não respondeu nada.
  if (r.semToken || r.status === 0) return pronto("sem_entrada");
  if (r.status === 401 || r.status === 403) return pronto("sem_acesso");
  const msg = r.erro.split(conversa.gclid).join("[id]").slice(0, MAX_ERRO);
  return { resultado: "recusou", texto: `O Google respondeu: ${msg}` };
}
