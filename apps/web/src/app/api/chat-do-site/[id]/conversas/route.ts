// apps/web/src/app/api/chat-do-site/[id]/conversas/route.ts
import {
  desdeDoPeriodo,
  lerCorpoDasConversas,
  linhaDaConversa,
  type RespostaDasConversas,
} from "@/lib/chat/conversas";
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { chatDaLoja } from "@/lib/stores/chat-flows";
import { contarConversas, listarConversas, opcoesDasConversas } from "@/lib/stores/chat-conversas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const POR_MINUTO = 60;

/**
 * POST /api/chat-do-site/[id]/conversas — a aba Conversas (PR 10). O filtro vai no corpo (nunca na URL nem no
 * log). Nome e número só de conversa qualificada, e mascarado (`linhaDaConversa`). Com `cursor` é "carregar
 * mais": só a lista.
 */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  const { id } = await params;
  if (!idDoChat(id)) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
  const limitado = await limiteDaLoja("chat-conversas", loja.tenantId, POR_MINUTO);
  if (limitado) return limitado;
  const filtro = await lerCorpoDasConversas(req);
  if (!filtro) return recusa("Filtro inválido.", 400);
  try {
    if (!(await chatDaLoja(loja.tenantId, id))) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
    const agora = new Date();
    const desde = desdeDoPeriodo(filtro.periodo, agora);
    const primeira = filtro.cursor === null;
    const consultas = [
      listarConversas(loja.tenantId, id, filtro, agora),
      primeira ? contarConversas(loja.tenantId, id, { desde, anuncio: filtro.anuncio }, agora) : Promise.resolve(null),
      primeira ? opcoesDasConversas(loja.tenantId, id, desde) : Promise.resolve(null),
    ] as const;
    // allSettled antes: a resposta só sai quando as três terminaram, nenhuma consulta fica correndo depois dela.
    await Promise.allSettled(consultas);
    const [lista, contadores, opcoes] = await Promise.all(consultas);
    const corpo: RespostaDasConversas = {
      contadores,
      opcoes,
      linhas: lista.conversas.map((c) => linhaDaConversa(c, agora)),
      cursor: lista.cursor,
      atualizadoEm: agora.toISOString(),
    };
    return resposta(corpo, 200);
  } catch (e) {
    return falhou("api/chat-do-site/conversas", loja.tenantId, e, "Não deu pra carregar as conversas.");
  }
}
