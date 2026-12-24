import { lerCodigoDigitado } from "@/lib/jornada/codigo-digitado";
import { buscasDemais, comJornada, verCodigo } from "@/lib/jornada/origem";
import { MESSAGES, getSalesCaller, handleSalesErrors } from "@/lib/vendas/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const resposta = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

// GET /api/jornada/codigo/[codigo] — a prévia do código antes de ligar à venda. Código torto,
// desconhecido ou de outra loja respondem igual. O código nunca vai para o log.
export async function GET(req: Request, { params }: { params: Promise<{ codigo: string }> }) {
  return handleSalesErrors(async () => {
    const caller = await getSalesCaller(req);
    if (!(await comJornada(caller.tenantId))) return resposta({ error: MESSAGES.journeyOff }, 404);
    if (await buscasDemais(caller.tenantId, caller.authUserId)) return resposta({ error: MESSAGES.tooManyCodes }, 429);
    const codigo = lerCodigoDigitado((await params).codigo);
    const achado = codigo ? await verCodigo(caller.tenantId, codigo) : null;
    return achado ? resposta(achado) : resposta({ error: MESSAGES.codeNotFound }, 404);
  });
}
