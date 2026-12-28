// apps/web/src/app/api/chat-do-site/[id]/publicar/route.ts
import { textoAte } from "@/lib/chat/api-publica";
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { TEXTO_DO_PUBLICAR, type ErroDoPublicar, type RespostaDoPublicar } from "@/lib/chat/publicar";
import { esquecerChat, publicarChat } from "@/lib/stores/chat-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

/** Publicações por minuto por loja: é um clique de propósito, não um salvar. */
const PUBLICAR_POR_MINUTO = 10;
/** O corpo é só `{ rev }`. */
const CORPO_MAX = 1024;

const naoAchou = () => recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);

/** `{ rev }` e nada mais, `rev` inteiro ≥ 1. Qualquer outra coisa → `null` (400). */
function lerRev(bruto: string): number | null {
  if (Buffer.byteLength(bruto, "utf8") > CORPO_MAX) return null;
  let corpo: unknown;
  try {
    corpo = JSON.parse(bruto);
  } catch {
    return null;
  }
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return null;
  const chaves = Object.keys(corpo);
  const rev = (corpo as { rev?: unknown }).rev;
  if (chaves.length !== 1 || chaves[0] !== "rev" || !Number.isInteger(rev) || (rev as number) < 1) return null;
  return rev as number;
}

/**
 * POST /api/chat-do-site/[id]/publicar — grava o rascunho salvo como versão nova (`chat_publicar`, PR 1).
 * O rascunho é o que está no banco: a tela salva antes de publicar. `rev` velho → 409; pendência de erro do
 * roteiro ou dos ajustes → 422 com a lista; rascunho igual à versão no ar → 200 com `nova: false`, sem
 * gravar. Versão nova → `esquecerChat`: a visita vê a versão nova em até 60 s nas outras instâncias (PR 3).
 */
export async function POST(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "editar");
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const { id } = await params;
  if (!idDoChat(id)) return naoAchou();
  const limitado = await limiteDaLoja("chat-publicar", tenantId, PUBLICAR_POR_MINUTO);
  if (limitado) return limitado;

  // Leitura limitada (molde do `PATCH` do PR 7): passou de `CORPO_MAX`, para de ler e vira 400.
  const bruto = await textoAte(req, CORPO_MAX);
  const rev = bruto === null ? null : lerRev(bruto);
  if (rev === null) return recusa("Pedido inválido.", 400, { campo: "rev" });

  try {
    const r = await publicarChat(tenantId, id, rev, loja.actorUserId);
    if (r.tipo === "nao_encontrado") return naoAchou();
    if (r.tipo === "rev") return recusa(TEXTO_DO_ERRO_DO_CHAT.rev, 409, { code: "rev" });
    if (r.tipo === "pendencias") {
      return resposta({ error: TEXTO_DO_PUBLICAR.pendencias, code: "pendencias", pendencias: r.pendencias } satisfies ErroDoPublicar, 422);
    }
    if (r.nova) esquecerChat(r.publicId);
    return resposta({ versao: r.versao, rev: r.rev, nova: r.nova } satisfies RespostaDoPublicar, 200);
  } catch (e) {
    return falhou("api/chat-do-site/[id]/publicar", tenantId, e, "Não deu pra publicar o chat.");
  }
}
