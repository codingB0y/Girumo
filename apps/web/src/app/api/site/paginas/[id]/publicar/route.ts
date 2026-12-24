// apps/web/src/app/api/site/paginas/[id]/publicar/route.ts
import { z } from "zod";

import { falhou } from "@/lib/bio/painel-api";
import { pedidoDeEscrita, REV_MAX } from "@/lib/modelos/painel-api";
import { publicarAPagina } from "@/lib/modelos/publicacao";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORPO_MAX = 16 * 1024;
const corpoDoPost = z.strictObject({
  rev: z.number().int().positive().max(REV_MAX),
  /** Promessas que a loja acabou de dizer que são verdade. */
  confirmar: z.array(z.string()).max(100).optional(),
});

/** POST /api/site/paginas/[id]/publicar — o rascunho salvo vai para o ar, se não faltar nada. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const pedido = await pedidoDeEscrita(req, id, corpoDoPost, CORPO_MAX);
  if (pedido instanceof Response) return pedido;
  const { tenantId, userId, corpo } = pedido;
  try {
    return await publicarAPagina({ tenantId, userId, id, rev: corpo.rev, confirmar: corpo.confirmar ?? [] });
  } catch (e) {
    return falhou("api/site/paginas/[id]/publicar POST", tenantId, e, "Não deu pra publicar a página.");
  }
}
