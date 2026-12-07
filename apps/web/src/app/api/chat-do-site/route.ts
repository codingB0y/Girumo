// apps/web/src/app/api/chat-do-site/route.ts
import { z } from "zod";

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
import { contarChats, criarChat, listarChats } from "@/lib/stores/chat-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/chat-do-site — "Seus chats" (PR 7). `numeros` vem `null` até o PR 10. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  try {
    return resposta({ chats: await listarChats(loja.tenantId) } satisfies RespostaDaListaDeChats, 200);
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
    const { id } = await criarChat(tenantId, { nome, roteiro, criadoPor: loja.userId });
    return resposta({ id } satisfies RespostaDoNovoChat, 201);
  } catch (e) {
    return falhou("api/chat-do-site POST", tenantId, e, "Não deu pra criar o chat.");
  }
}
