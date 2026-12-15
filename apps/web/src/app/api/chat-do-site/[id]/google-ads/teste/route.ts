// apps/web/src/app/api/chat-do-site/[id]/google-ads/teste/route.ts
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { testarGoogleAds, type RespostaDoTesteDoGoogle } from "@/lib/chat/google-ads-teste";
import { chatDaLoja } from "@/lib/stores/chat-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

const TESTES_POR_MINUTO = 6;

/**
 * POST /api/chat-do-site/[id]/google-ads/teste — "Testar conexão" do Google Ads. Lê a conta e a ação de
 * conversão do chat SALVO (o corpo do pedido é ignorado: a rota não aceita conta por parâmetro) e confere no
 * Google, com `validateOnly`, a conversa mais recente deste chat que veio de um anúncio. Nada é gravado, nem
 * `gads_sent_at`. O clique, a chave e o token nunca saem na resposta nem no log.
 */
export async function POST(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "editar");
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const { id } = await params;
  if (!idDoChat(id)) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
  const limitado = await limiteDaLoja("chat-gads-teste", tenantId, TESTES_POR_MINUTO);
  if (limitado) return limitado;

  try {
    const chat = await chatDaLoja(tenantId, id);
    if (!chat) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
    return resposta((await testarGoogleAds(tenantId, chat.id, chat.ajustes.googleAds)) satisfies RespostaDoTesteDoGoogle, 200);
  } catch (e) {
    return falhou("api/chat-do-site/[id]/google-ads/teste", tenantId, e, "Não deu pra testar a conexão com o Google Ads.");
  }
}
