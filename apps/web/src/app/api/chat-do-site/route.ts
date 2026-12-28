// apps/web/src/app/api/chat-do-site/route.ts
import { z } from "zod";

import { desdeDoPeriodo } from "@/lib/chat/conversas";
import { MODELOS } from "@/lib/chat/modelos";
import {
  MAX_CHATS_POR_LOJA,
  NOME_MAX,
  NOME_PADRAO,
  TEXTO_DO_ERRO_DO_CHAT,
  type RespostaDaListaDeChats,
  type RespostaDoNovoChat,
} from "@/lib/chat/painel";
import { falhou, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { TEXTO_DO_PATCH } from "@/lib/chat/painel-patch";
import type { ChatFlow } from "@/lib/chat/tipos";
import { numerosDosChats } from "@/lib/stores/chat-conversas";
import { contarChats, criarChat, listarChats } from "@/lib/stores/chat-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/chat-do-site — "Seus chats" (PR 7), com os números dos últimos 7 dias dos chats já publicados (PR 10). */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  try {
    const chats = await listarChats(loja.tenantId);
    const publicados = chats.filter((c) => c.versaoPublicada !== null).map((c) => c.id);
    // Os números nunca derrubam a lista: sem eles a tela mostra "—", como antes do PR 10.
    const numeros =
      publicados.length === 0
        ? null
        : await numerosDosChats(loja.tenantId, publicados, desdeDoPeriodo("7d", new Date())).catch((e: unknown) => {
            console.error(`[api/chat-do-site GET] ${loja.tenantId}: números: ${(e as Error).message}`);
            return null;
          });
    const corpo: RespostaDaListaDeChats = { chats: chats.map((c) => ({ ...c, numeros: numeros?.get(c.id) ?? null })) };
    return resposta(corpo, 200);
  } catch (e) {
    return falhou("api/chat-do-site GET", loja.tenantId, e, "Não deu pra carregar os chats.");
  }
}

const corpoDoNovo = z.strictObject({ modelo: z.string(), nome: z.string().optional() });
/** Criações por minuto por loja: o painel cria por clique. */
const CRIAR_POR_MINUTO = 10;

/** POST /api/chat-do-site — "Usar este modelo": rascunho novo com uma cópia do roteiro do modelo. */
export async function POST(req: Request): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "editar");
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const limitado = await limiteDaLoja("chat-criar", tenantId, CRIAR_POR_MINUTO);
  if (limitado) return limitado;

  const lido = corpoDoNovo.safeParse(await req.json().catch(() => undefined));
  if (!lido.success) return recusa("Pedido inválido.", 400, { campo: lido.error.issues[0]?.path.map(String).join(".") || "corpo" });
  const modelo = MODELOS.find((m) => m.chave === lido.data.modelo);
  if (!modelo) return recusa("Modelo não encontrado.", 400, { campo: "modelo" });
  const nome = (lido.data.nome ?? NOME_PADRAO[modelo.chave]).trim();
  if (nome.length < 1 || nome.length > NOME_MAX) return recusa(TEXTO_DO_PATCH.nome, 400, { campo: "nome" });

  try {
    if ((await contarChats(tenantId)) >= MAX_CHATS_POR_LOJA) {
      return recusa(TEXTO_DO_ERRO_DO_CHAT.limite, 409, { code: "limite" });
    }
    // `MODELOS[i].roteiro` é compartilhado entre pedidos (PR 2): o rascunho é uma cópia.
    const roteiro = JSON.parse(JSON.stringify(modelo.roteiro)) as ChatFlow;
    const { id } = await criarChat(tenantId, { nome, roteiro, criadoPor: loja.actorUserId });
    return resposta({ id } satisfies RespostaDoNovoChat, 201);
  } catch (e) {
    return falhou("api/chat-do-site POST", tenantId, e, "Não deu pra criar o chat.");
  }
}
