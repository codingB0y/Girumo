// apps/web/src/app/api/site/paginas/[id]/teste/parar/route.ts
import { z } from "zod";

import { falhou } from "@/lib/bio/painel-api";
import { pedidoDeEscrita } from "@/lib/modelos/painel-api";
import { parar } from "@/lib/modelos/teste-ab/no-painel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORPO_MAX = 1024;
const corpoDoPost = z.strictObject({ teste: z.uuid(), opcao: z.number().int().min(0).max(2) });

/** POST /api/site/paginas/[id]/teste/parar — para o teste; a opção escolhida é a que fica publicada. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const pedido = await pedidoDeEscrita(req, id, corpoDoPost, CORPO_MAX);
  if (pedido instanceof Response) return pedido;
  const { tenantId, userId, corpo } = pedido;
  try {
    return await parar({ tenantId, userId, id, teste: corpo.teste, opcao: corpo.opcao });
  } catch (e) {
    return falhou("api/site/paginas/[id]/teste/parar POST", tenantId, e, "Não deu pra parar o teste.");
  }
}
