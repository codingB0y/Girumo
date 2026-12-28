import { z } from "zod";

import { lerCodigoDigitado } from "@/lib/jornada/codigo-digitado";
import { buscasDemais, comJornada, declararOrigem, ligarCodigo, rastrosDasVendas } from "@/lib/jornada/origem";
import { lerPedidoDaVenda } from "@/lib/stores/jornada-origem";
import { hasSellerLimits, isSaleEditable } from "@/lib/stores/vendas";
import { MESSAGES, getSalesCaller, handleSalesErrors, originBody } from "@/lib/vendas/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const saleId = z.uuid();
const erro = (error: string, status: number) => Response.json({ error }, { status });

// POST /api/vendas/[id]/origem — liga o código da conversa ou marca o que a cliente contou.
// Vendedora: só a própria venda, até 24h; dono, admin e operador: qualquer uma, também a do Bling.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleSalesErrors(async () => {
    const caller = await getSalesCaller(req);
    if (!(await comJornada(caller.tenantId))) return erro(MESSAGES.journeyOff, 404);
    const { id } = await params;
    if (!saleId.safeParse(id).success) return erro(MESSAGES.notFound, 404);
    const body = originBody.safeParse(await req.json().catch(() => null));
    if (!body.success) return erro(MESSAGES.body, 400);

    const pedido = await lerPedidoDaVenda(caller.tenantId, id);
    const restrita = hasSellerLimits(caller.role);
    // A venda alheia e a do Bling não existem para a vendedora: a resposta não as entrega.
    if (!pedido || (restrita && (pedido.source === "bling" || pedido.created_by !== caller.authUserId))) {
      return erro(MESSAGES.notFound, 404);
    }
    if (!isSaleEditable(caller, pedido, new Date())) return erro(MESSAGES.window, 403);

    if ("codigo" in body.data) {
      if (await buscasDemais(caller.tenantId, caller.authUserId)) return erro(MESSAGES.tooManyCodes, 429);
      const codigo = lerCodigoDigitado(body.data.codigo);
      const feito = codigo ? await ligarCodigo(caller.tenantId, caller.actorUserId, pedido, codigo) : "nao_achei";
      if (feito === "nao_achei") return erro(MESSAGES.codeNotFound, 404);
      if (feito === "depois_da_venda") return erro(MESSAGES.laterVisit, 409);
      if (feito === "outra_pessoa") return erro(MESSAGES.otherPerson, 409);
      if (feito === "esquecida") return erro(MESSAGES.forgotten, 409);
    } else if ((await declararOrigem(caller.tenantId, caller.actorUserId, pedido, body.data.declarada)) === "esquecida") {
      return erro(MESSAGES.forgotten, 409);
    }
    const rastros = await rastrosDasVendas(caller.tenantId, [{ id, podeMarcar: true }]);
    return Response.json({ ok: true, rastro: rastros.get(id) });
  });
}
