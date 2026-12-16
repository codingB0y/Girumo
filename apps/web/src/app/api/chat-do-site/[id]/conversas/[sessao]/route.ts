// apps/web/src/app/api/chat-do-site/[id]/conversas/[sessao]/route.ts
import { detalheDaConversa, type RespostaDoDetalheDaConversa } from "@/lib/chat/conversas";
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { chatDaLoja, roteiroDaVersao } from "@/lib/stores/chat-flows";
import { conversaDaLoja } from "@/lib/stores/chat-conversas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; sessao: string }> };

const POR_MINUTO = 120;
const CONVERSA_NAO_ENCONTRADA = "Conversa não encontrada.";

/**
 * GET /api/chat-do-site/[id]/conversas/[sessao] — o painel de detalhe (PR 10). Respostas lidas no roteiro DA
 * VERSÃO da sessão. Número inteiro só na qualificada (`detalheDaConversa`).
 */
export async function GET(req: Request, { params }: Params): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  const { id, sessao } = await params;
  if (!idDoChat(id)) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
  if (!idDoChat(sessao)) return recusa(CONVERSA_NAO_ENCONTRADA, 404);
  const limitado = await limiteDaLoja("chat-conversa", loja.tenantId, POR_MINUTO);
  if (limitado) return limitado;
  try {
    if (!(await chatDaLoja(loja.tenantId, id))) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
    const conversa = await conversaDaLoja(loja.tenantId, id, sessao);
    if (!conversa) return recusa(CONVERSA_NAO_ENCONTRADA, 404);
    // Sem o roteiro da versão, as respostas saem pelos ids: o detalhe não cai por causa disso.
    const roteiro = await roteiroDaVersao(loja.tenantId, id, conversa.sessao.flow_version).catch((e: unknown) => {
      console.error(`[api/chat-do-site/conversas/sessao] ${loja.tenantId}: roteiro: ${(e as Error).message}`);
      return null;
    });
    return resposta({ conversa: detalheDaConversa(conversa, roteiro, new Date()) } satisfies RespostaDoDetalheDaConversa, 200);
  } catch (e) {
    return falhou("api/chat-do-site/conversas/sessao", loja.tenantId, e, "Não deu pra abrir a conversa.");
  }
}
