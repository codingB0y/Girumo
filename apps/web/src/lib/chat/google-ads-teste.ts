import "server-only";

import { credencialDoGoogle, type CredencialDoGoogle } from "@/lib/chat/google-credencial";
import { contaDeServico } from "@/lib/google/conta-de-servico";
import { depsComToken, enviarConversao, type ConversaoDoGoogle, type ResultadoDoEnvio } from "@/lib/google/data-manager";
import { conversaDoChatComClique } from "@/lib/stores/chat-sessions";
import { marcarReautorizar } from "@/lib/stores/googleads-conexoes";

/**
 * "Testar conexão" da aba Instalar: manda ao Google, com `validateOnly`, o clique da conversa mais recente
 * deste chat. O Google só confere (acesso, conta, ação de conversão); nada é gravado lá nem aqui. A conta e a
 * conversão são sempre as do chat SALVO, nunca as de um pedido. O clique não aparece no texto devolvido.
 */

export type ResultadoDoTeste =
  | "ok"
  | "sem_conta"
  | "sem_credencial"
  | "sem_conversa"
  | "sem_acesso"
  | "sem_entrada"
  | "reautorizar"
  | "recusou";
export type RespostaDoTesteDoGoogle = { resultado: ResultadoDoTeste; texto: string };

export const TEXTO_DO_TESTE_DO_GOOGLE = {
  ok: "Tudo certo. O Google aceitou o teste. Nada foi gravado.",
  sem_conta: "Preencha e salve a conta e a ação de conversão antes de testar.",
  sem_credencial: "O envio ao Google Ads ainda não está disponível.",
  sem_conversa:
    "Para testar, o Girumo precisa de uma conversa que veio de um anúncio do Google. Assim que a primeira chegar, o teste fica disponível.",
  sem_acesso: "O Google recusou o acesso. Confira se o e-mail acima foi adicionado como usuário na conta e se o ID da conta está certo.",
  sem_entrada: "O Girumo não conseguiu entrar no Google agora. Tente de novo em alguns minutos.",
  reautorizar: "O Google pediu para conectar de novo.",
} as const;

/** `sem_acesso` com a autorização da loja: não há e-mail de conta de serviço para conferir. */
export const TEXTO_SEM_ACESSO_DA_LOJA =
  "O Google recusou o acesso. Confira se a conta escolhida é a certa ou conecte de novo.";

const MAX_ERRO = 300;

export type DepsDoTeste = {
  temCredencial: () => boolean;
  conversaComClique: (tenantId: string, chatId: string) => Promise<{ eventId: string; gclid: string } | null>;
  credencial: (tenantId: string, conta: string) => Promise<CredencialDoGoogle>;
  marcarReautorizar: (tenantId: string, codigo: string, seloLido: string) => Promise<void>;
  enviar: (c: ConversaoDoGoogle, validateOnly: boolean, token?: string) => Promise<ResultadoDoEnvio>;
  agora: () => Date;
};

const DEPS: DepsDoTeste = {
  temCredencial: () => contaDeServico() !== null,
  conversaComClique: conversaDoChatComClique,
  credencial: (tenantId, conta) => credencialDoGoogle(tenantId, conta),
  marcarReautorizar,
  enviar: (c, validateOnly, token) => enviarConversao(c, validateOnly, token ? depsComToken(token) : undefined),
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
  const credencial = await deps.credencial(tenantId, conta);
  if (credencial.tipo === "reautorizar" || credencial.tipo === "sem_entrada") return pronto(credencial.tipo);
  const loja = credencial.tipo === "loja" ? credencial : null;
  if (!loja && !deps.temCredencial()) return pronto("sem_credencial");
  const conversa = await deps.conversaComClique(tenantId, chatId);
  if (!conversa) return pronto("sem_conversa");
  const r = await deps.enviar(
    {
      conta,
      conversao,
      transactionId: conversa.eventId,
      quando: deps.agora(),
      gclid: conversa.gclid,
      ...(loja ? { loginConta: loja.loginConta } : {}),
    },
    true,
    loja?.token,
  );
  if (r.ok) return pronto("ok");
  // Sem token ou rede caída: o Google não respondeu nada.
  if (r.semToken || r.status === 0) return pronto("sem_entrada");
  if (loja && r.status === 401) {
    try {
      await deps.marcarReautorizar(tenantId, "api_401", loja.selo);
    } catch {
      console.warn(`[chat/gads] ${tenantId}: não marcou reautorizar`);
    }
    return pronto("reautorizar");
  }
  if (loja && r.status === 403) return { resultado: "sem_acesso", texto: TEXTO_SEM_ACESSO_DA_LOJA };
  if (r.status === 401 || r.status === 403) return pronto("sem_acesso");
  const msg = r.erro.split(conversa.gclid).join("[id]").slice(0, MAX_ERRO);
  return { resultado: "recusou", texto: `O Google respondeu: ${msg}` };
}
