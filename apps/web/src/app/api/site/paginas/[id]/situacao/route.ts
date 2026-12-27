// apps/web/src/app/api/site/paginas/[id]/situacao/route.ts
import { z } from "zod";

import { falhou, resposta } from "@/lib/bio/painel-api";
import { conflito, naoAchou, pedidoDeEscrita, recusa, REV_MAX, type RespostaDaSituacao } from "@/lib/modelos/painel-api";
import { avisarDaMudanca, invalidar, registrarNoFunil } from "@/lib/modelos/publicacao";
import { paginaDaLoja, salvarPagina } from "@/lib/stores/site-paginas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const corpoDoPost = z.strictObject({
  rev: z.number().int().positive().max(REV_MAX),
  situacao: z.enum(["pausada", "no_ar"]),
});

/** POST /api/site/paginas/[id]/situacao — pausa ou religa uma página já publicada. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const pedido = await pedidoDeEscrita(req, id, corpoDoPost, 1024);
  if (pedido instanceof Response) return pedido;
  const { tenantId, corpo: { rev, situacao } } = pedido;
  try {
    const pagina = await paginaDaLoja(tenantId, id);
    if (!pagina) return naoAchou();
    if (pagina.versao === null) return recusa("Publique a página antes.", 409);
    let salvo;
    try {
      salvo = await salvarPagina(tenantId, id, rev, { situacao });
    } finally {
      invalidar(tenantId, [pagina.caminho]);
    }
    if (!salvo.ok) return conflito();
    if (situacao === "no_ar") await registrarNoFunil(tenantId, pagina);
    if (situacao !== pagina.situacao) avisarDaMudanca(tenantId, pagina);
    return resposta({ rev: salvo.rev, situacao } satisfies RespostaDaSituacao, 200);
  } catch (e) {
    return falhou("api/site/paginas/[id]/situacao POST", tenantId, e, "Não deu pra mudar a situação da página.");
  }
}
