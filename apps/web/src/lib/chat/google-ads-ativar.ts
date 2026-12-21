import "server-only";

import { TEXTO_DO_ERRO_DO_CHAT, type ChatDoPainel } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { acharOuCriarAcao } from "@/lib/google-ads/acao";
import { ErroGoogleAds } from "@/lib/google-ads/api";
import type { RespostaDeAtivar } from "@/lib/google-ads/contrato";
import { recusaDaApi, recusaDoGoogleAds, recusaDoToken, type RecusaDoGoogleAds } from "@/lib/google-ads/erros";
import { tokenDaLoja, type TokenDaLoja } from "@/lib/google-ads/token";
import { chatDaLoja, esquecerChat, salvarChat } from "@/lib/stores/chat-flows";
import { marcarReautorizar } from "@/lib/stores/googleads-conexoes";

/**
 * "Ativar" o Google Ads num chat: cria (ou reaproveita) a ação de conversão do Girumo na conta que a loja
 * escolheu e grava conta e ação nos ajustes do chat. Nada vem do corpo do pedido.
 */

const ATIVACOES_POR_MINUTO = 6;

export const DEPS_DE_ATIVAR = {
  lojaDoChat: (req: Request) => lojaDoChatNoPainel(req, "editar"),
  limite: (tenantId: string) => limiteDaLoja("chat-gads-ativar", tenantId, ATIVACOES_POR_MINUTO),
  chatDaLoja,
  token: (tenantId: string): Promise<TokenDaLoja> => tokenDaLoja(tenantId),
  acharOuCriar: (token: string, p: { conta: string; loginConta: string | null }) => acharOuCriarAcao(token, p),
  salvar: salvarChat,
  esquecer: esquecerChat,
  marcarReautorizar,
};
export type DepsDeAtivar = typeof DEPS_DE_ATIVAR;

const recusar = (r: RecusaDoGoogleAds): Response => resposta(r.corpo, r.status);
const naoAchou = () => recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);

/** Grava com a trava por `rev`; num conflito relê o chat e tenta uma vez. */
async function gravar(
  tenantId: string,
  chat: ChatDoPainel,
  googleAds: { conta: string; conversao: string },
  deps: DepsDeAtivar,
): Promise<{ rev: number; publicId: string } | Response> {
  let atual = chat;
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    if (tentativa > 0) {
      const relido = await deps.chatDaLoja(tenantId, chat.id);
      if (!relido) return naoAchou();
      atual = relido;
    }
    const salvo = await deps.salvar(tenantId, atual.id, atual.rev, { ajustes: { ...atual.ajustes, googleAds } });
    if (salvo.ok) return { rev: salvo.rev, publicId: atual.publicId };
  }
  return recusa(TEXTO_DO_ERRO_DO_CHAT.rev, 409, { code: "rev" });
}

export async function ativarGoogleAdsDaRota(req: Request, id: string, deps: DepsDeAtivar = DEPS_DE_ATIVAR): Promise<Response> {
  const loja = await deps.lojaDoChat(req);
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  if (!idDoChat(id)) return naoAchou();
  const limitado = await deps.limite(tenantId);
  if (limitado) return limitado;

  let selo: string | null = null;
  try {
    const chat = await deps.chatDaLoja(tenantId, id);
    if (!chat) return naoAchou();
    const token = await deps.token(tenantId);
    if (!token.ok) return recusar(recusaDoToken(token.motivo));
    selo = token.conexao.refreshTokenEnc;
    const { customerId: conta, loginCustomerId: loginConta } = token.conexao;
    if (!conta) return recusar(recusaDoGoogleAds("sem_conta"));

    const acao = await deps.acharOuCriar(token.token, { conta, loginConta });
    const googleAds = { conta, conversao: acao.id };
    const gravado = await gravar(tenantId, chat, googleAds, deps);
    if (gravado instanceof Response) return gravado;
    deps.esquecer(gravado.publicId);
    return resposta({ googleAds, rev: gravado.rev, acao } satisfies RespostaDeAtivar, 200);
  } catch (e) {
    if (e instanceof ErroGoogleAds) {
      const lido = selo;
      const marcar = lido === null ? null : () => deps.marcarReautorizar(tenantId, "api_401", lido);
      return recusar(await recusaDaApi(e, tenantId, "google-ads/ativar", marcar));
    }
    return falhou("api/chat-do-site/[id]/google-ads/ativar", tenantId, e, "Não deu pra ativar o Google Ads neste chat.");
  }
}
