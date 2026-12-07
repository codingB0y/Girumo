// apps/web/src/app/api/chat-do-site/status/route.ts
import { falhou, lojaDoChatNoPainel, resposta } from "@/lib/chat/painel-api";
import { getChatEnabled } from "@/lib/stores/tenant-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Se o módulo está liberado, para a casca do painel montar o menu. Responde também com ele desligado. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler", { exigirLigado: false });
  if (loja instanceof Response) return loja;
  try {
    return resposta({ enabled: await getChatEnabled(loja.tenantId) }, 200);
  } catch (e) {
    return falhou("api/chat-do-site/status", loja.tenantId, e, "Não deu para ler o estado do Chat do site.");
  }
}
