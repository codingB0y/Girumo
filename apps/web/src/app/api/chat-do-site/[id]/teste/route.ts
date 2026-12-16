// apps/web/src/app/api/chat-do-site/[id]/teste/route.ts
import { getPublicSiteUrl } from "@/lib/brand";
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import type { RespostaDoTeste } from "@/lib/chat/publicar";
import { assinarToken, VALIDADE_DO_TOKEN_DE_TESTE_MS } from "@/lib/chat/token";
import { chatDaLoja } from "@/lib/stores/chat-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

const TESTES_POR_MINUTO = 30;

/**
 * POST /api/chat-do-site/[id]/teste — o link da conversa de teste: o documento do chat no `www` com um token
 * `teste: true` de 30 min (PR 3). O documento desenha o rascunho salvo e as rotas públicas não gravam nada
 * com esse token. Esta rota só lê: nenhuma linha muda.
 */
export async function POST(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const { id } = await params;
  if (!idDoChat(id)) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
  const limitado = await limiteDaLoja("chat-teste", tenantId, TESTES_POR_MINUTO);
  if (limitado) return limitado;

  try {
    const chat = await chatDaLoja(tenantId, id);
    if (!chat) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
    const token = assinarToken({
      chat: chat.publicId,
      versao: 0,
      teste: true,
      validade: new Date(Date.now() + VALIDADE_DO_TOKEN_DE_TESTE_MS),
    });
    const url = `${getPublicSiteUrl()}/chat/${chat.publicId}?teste=${encodeURIComponent(token)}`;
    return resposta({ url } satisfies RespostaDoTeste, 200);
  } catch (e) {
    return falhou("api/chat-do-site/[id]/teste", tenantId, e, "Não deu pra abrir a conversa de teste.");
  }
}
