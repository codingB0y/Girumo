import { TEXTO_DO_ERRO_DO_CHAT, type RespostaDoChat, type RespostaDoPatchDoChat } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { textoAte } from "@/lib/chat/api-publica";
import { CORPO_MAX, lerPatchDoChat, linkDoDestino, TEXTO_DO_PATCH } from "@/lib/chat/painel-patch";
import { pendenciasDoRoteiro } from "@/lib/chat/validar";
import { getCampaignGroupById } from "@/lib/stores/campaign-groups";
import { chatDaLoja, esquecerChat, excluirChat, salvarChat, type MudancaDoChat } from "@/lib/stores/chat-flows";
import { getTrackedLinkById } from "@/lib/stores/tracked-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

/** Salvamentos por minuto por loja: o editor salva por clique, não por tecla. */
const SALVAR_POR_MINUTO = 60;
const EXCLUIR_POR_MINUTO = 10;

const naoAchou = () => recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);

/** JSON inválido vira `undefined`: `lerPatchDoChat` recusa com 400, como corpo fora do formato. */
function lerJson(bruto: string): unknown {
  try {
    return JSON.parse(bruto);
  } catch {
    return undefined;
  }
}

/** GET /api/chat-do-site/[id] — o chat inteiro para o editor, com `rev` e as pendências do rascunho. */
export async function GET(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  const { id } = await params;
  if (!idDoChat(id)) return naoAchou();
  try {
    const chat = await chatDaLoja(loja.tenantId, id);
    if (!chat) return naoAchou();
    return resposta({ chat, pendencias: pendenciasDoRoteiro(chat.rascunho) } satisfies RespostaDoChat, 200);
  } catch (e) {
    return falhou("api/chat-do-site/[id] GET", loja.tenantId, e, "Não deu pra abrir o chat.");
  }
}

/**
 * PATCH /api/chat-do-site/[id] — salvar. Cada pedaço validado com os schemas do PR 2 (`lerPatchDoChat`);
 * campanha e link do destino conferidos na loja; trava por `rev`; `pausado` só alterna `published` ↔
 * `paused` em chat que já foi publicado. Depois de gravar, `esquecerChat`: a visita vê o novo em até
 * 60 s nas outras instâncias (PR 3).
 */
export async function PATCH(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "editar");
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const { id } = await params;
  if (!idDoChat(id)) return naoAchou();
  const limitado = await limiteDaLoja("chat-salvar", tenantId, SALVAR_POR_MINUTO);
  if (limitado) return limitado;

  const declarado = Number(req.headers.get("content-length"));
  if (Number.isFinite(declarado) && declarado > CORPO_MAX) return recusa("Pedido grande demais.", 413);
  // Sem `content-length` (corpo em partes) a leitura para ao passar de `CORPO_MAX`.
  const bruto = await textoAte(req, CORPO_MAX);
  if (bruto === null) return recusa("Pedido grande demais.", 413);
  const lido = lerPatchDoChat(lerJson(bruto));
  if (!lido.ok) return recusa(lido.error, 400, { campo: lido.campo });
  const { rev, pausado, ...pedacos } = lido.patch;

  try {
    const atual = await chatDaLoja(tenantId, id);
    if (!atual) return naoAchou();
    if (atual.rev !== rev) return recusa(TEXTO_DO_ERRO_DO_CHAT.rev, 409, { code: "rev" });
    if (pausado !== undefined && atual.versaoPublicada === null) {
      return recusa(TEXTO_DO_ERRO_DO_CHAT.nuncaPublicado, 409, { code: "nunca_publicado" });
    }
    // A FK de `campaign_id` não confere a loja (PR 1): quem confere é aqui.
    if (pedacos.campaignId && !(await getCampaignGroupById(tenantId, pedacos.campaignId))) {
      return recusa(TEXTO_DO_PATCH.campanha, 400, { campo: "campaignId" });
    }
    const link = linkDoDestino(lido.patch);
    if (link && !(await getTrackedLinkById(tenantId, link))) {
      return recusa(TEXTO_DO_PATCH.link, 400, { campo: "ajustes.destino.trackedLinkId" });
    }

    const mudanca: MudancaDoChat = { ...pedacos };
    if (pausado !== undefined) mudanca.situacao = pausado ? "paused" : "published";
    const salvo = await salvarChat(tenantId, id, rev, mudanca);
    if (!salvo.ok) return recusa(TEXTO_DO_ERRO_DO_CHAT.rev, 409, { code: "rev" });
    esquecerChat(atual.publicId);
    return resposta({ rev: salvo.rev } satisfies RespostaDoPatchDoChat, 200);
  } catch (e) {
    return falhou("api/chat-do-site/[id] PATCH", tenantId, e, "Não deu pra salvar o chat.");
  }
}

/**
 * DELETE /api/chat-do-site/[id] — só rascunho nunca publicado. Chat publicado tem conversas e cadastros
 * apontando para ele: a saída é pausar.
 */
export async function DELETE(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "editar");
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const { id } = await params;
  if (!idDoChat(id)) return naoAchou();
  const limitado = await limiteDaLoja("chat-excluir", tenantId, EXCLUIR_POR_MINUTO);
  if (limitado) return limitado;

  try {
    const atual = await chatDaLoja(tenantId, id);
    if (!atual) return naoAchou();
    const publicado = () => recusa(TEXTO_DO_ERRO_DO_CHAT.publicado, 409, { code: "publicado" });
    if (atual.versaoPublicada !== null) return publicado();
    // Publicado entre a leitura e o DELETE: o comando condicional não apaga.
    if (!(await excluirChat(tenantId, id))) return publicado();
    esquecerChat(atual.publicId);
    return resposta({ ok: true }, 200);
  } catch (e) {
    return falhou("api/chat-do-site/[id] DELETE", tenantId, e, "Não deu pra apagar o chat.");
  }
}
