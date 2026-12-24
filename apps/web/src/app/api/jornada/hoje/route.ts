import { comJornada } from "@/lib/jornada/origem";
import { listasDemais, paraChamarHoje } from "@/lib/jornada/quem-servidor";
import { veContato } from "@/lib/jornada/quem-ve-contato";
import { MESSAGES, getSalesCaller, handleSalesErrors } from "@/lib/vendas/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MUITAS = "Muitas atualizações seguidas. Espere um minuto e tente de novo.";

const resposta = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

// GET /api/jornada/hoje — quem tocou no WhatsApp e ainda não comprou. Sem nome e sem telefone.
export async function GET(req: Request) {
  return handleSalesErrors(async () => {
    const caller = await getSalesCaller(req);
    if (!(await comJornada(caller.tenantId))) return resposta({ error: MESSAGES.journeyOff }, 404);
    if (await listasDemais(caller.tenantId)) return resposta({ error: MUITAS }, 429);
    return resposta({ linhas: await paraChamarHoje(caller.tenantId, veContato({ role: caller.role, modules: [] })) });
  });
}
