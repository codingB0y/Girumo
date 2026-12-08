import type { RespostaDaInstalacao } from "@/lib/chat/instalar";
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import { falhou, idDoChat, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { dadosDaInstalacao } from "@/lib/stores/chat-instalacao";
import { chatDaLoja } from "@/lib/stores/chat-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

const naoAchou = () => recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);

/**
 * GET /api/chat-do-site/[id]/instalacao — o que a aba Instalar lê além do chat: por site autorizado, a
 * última conversa que veio dali; as campanhas com pixel e token; os links mestres das campanhas. Só
 * leitura; o chat é conferido na loja antes de qualquer outra consulta. Mesma permissão do `GET` do chat.
 */
export async function GET(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  const { id } = await params;
  if (!idDoChat(id)) return naoAchou();
  try {
    const chat = await chatDaLoja(loja.tenantId, id);
    if (!chat) return naoAchou();
    return resposta((await dadosDaInstalacao(loja.tenantId, chat)) satisfies RespostaDaInstalacao, 200);
  } catch (e) {
    return falhou("api/chat-do-site/[id]/instalacao", loja.tenantId, e, "Não deu pra ler a instalação do chat.");
  }
}
