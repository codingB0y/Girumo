// apps/web/src/app/api/chat-do-site/[id]/conversas/planilha/route.ts
import { lerCorpoDasConversas } from "@/lib/chat/conversas";
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa } from "@/lib/chat/painel-api";
import { csvDasConversas, nomeDaPlanilha } from "@/lib/chat/planilha";
import type { ChatFlow } from "@/lib/chat/tipos";
import { chatDaLoja, roteiroDaVersao } from "@/lib/stores/chat-flows";
import { conversasDaPlanilha } from "@/lib/stores/chat-conversas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const POR_MINUTO = 6;

/**
 * POST /api/chat-do-site/[id]/conversas/planilha — CSV dos qualificados do filtro (PR 10). Desqualificados e
 * largados não entram: não têm contato. Passou de `PLANILHA_MAX`: os mais novos e `x-planilha-cortada: sim`.
 */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  const { id } = await params;
  if (!idDoChat(id)) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
  const limitado = await limiteDaLoja("chat-planilha", loja.tenantId, POR_MINUTO);
  if (limitado) return limitado;
  const filtro = await lerCorpoDasConversas(req);
  if (!filtro) return recusa("Filtro inválido.", 400);
  try {
    if (!(await chatDaLoja(loja.tenantId, id))) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
    const agora = new Date();
    const { conversas, cortada } = await conversasDaPlanilha(loja.tenantId, id, filtro, agora);
    const versoes = [...new Set(conversas.map((c) => c.sessao.flow_version))];
    const roteiros = new Map<number, ChatFlow | null>(
      await Promise.all(
        versoes.map(async (v) => [v, await roteiroDaVersao(loja.tenantId, id, v).catch(() => null)] as const),
      ),
    );
    const headers: Record<string, string> = {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${nomeDaPlanilha(agora)}"`,
      "cache-control": "no-store",
    };
    if (cortada) headers["x-planilha-cortada"] = "sim";
    return new Response(csvDasConversas(conversas, roteiros), { status: 200, headers });
  } catch (e) {
    return falhou("api/chat-do-site/conversas/planilha", loja.tenantId, e, "Não deu pra gerar a planilha.");
  }
}
