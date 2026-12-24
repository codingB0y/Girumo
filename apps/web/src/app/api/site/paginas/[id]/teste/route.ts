// apps/web/src/app/api/site/paginas/[id]/teste/route.ts
import { z } from "zod";

import { falhou, limiteDaLoja } from "@/lib/bio/painel-api";
import { UUID_RE } from "@/lib/modelos/campos";
import { lojaDoSite, naoAchou, pedidoDeEscrita } from "@/lib/modelos/painel-api";
import { comecar, verTeste } from "@/lib/modelos/teste-ab/no-painel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

/** O resultado lê as visitas do período inteiro. */
const LEITURAS_POR_MINUTO = 60;
const CORPO_MAX = 8 * 1024;
const corpoDoPost = z.strictObject({ campo: z.string().max(60), variacoes: z.array(z.string().max(300)).max(10) });

/** GET /api/site/paginas/[id]/teste — o que dá para testar e o teste que roda (ou o último), com o resultado. */
export async function GET(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoSite(req);
  if (loja instanceof Response) return loja;
  const { id } = await params;
  if (!UUID_RE.test(id)) return naoAchou();
  const limitado = await limiteDaLoja("site-teste", loja.tenantId, LEITURAS_POR_MINUTO);
  if (limitado) return limitado;
  try {
    return await verTeste(loja.tenantId, id);
  } catch (e) {
    return falhou("api/site/paginas/[id]/teste GET", loja.tenantId, e, "Não deu pra abrir o teste.");
  }
}

/** POST /api/site/paginas/[id]/teste — começa um teste na página publicada. */
export async function POST(req: Request, { params }: Contexto): Promise<Response> {
  const { id } = await params;
  const pedido = await pedidoDeEscrita(req, id, corpoDoPost, CORPO_MAX);
  if (pedido instanceof Response) return pedido;
  const { tenantId, userId, corpo } = pedido;
  try {
    return await comecar({ tenantId, userId, id, campo: corpo.campo, variacoes: corpo.variacoes });
  } catch (e) {
    return falhou("api/site/paginas/[id]/teste POST", tenantId, e, "Não deu pra começar o teste.");
  }
}
