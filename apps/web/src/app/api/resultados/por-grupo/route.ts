import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { vendasPorGrupoDoMes } from "@/lib/stores/vendas-por-grupo";
import { MONTH_FORMAT, brasiliaMonth } from "@/lib/vendas/month";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SEM_CACHE = { "cache-control": "no-store" };

/**
 * GET /api/resultados/por-grupo?mes=AAAA-MM — quanto cada grupo vendeu no mês de Brasília (sem `mes`, o de agora). A loja
 * é sempre a da sessão. A vendedora recebe 403 do guard: a rota não está em `lib/auth/modulos.ts`.
 */
export async function GET(req: Request): Promise<Response> {
  try {
    const { tenantId } = await getRouteTenantContext(req, { allowEngine: false });
    const mes = new URL(req.url).searchParams.get("mes") || brasiliaMonth(new Date());
    if (!MONTH_FORMAT.test(mes)) return Response.json({ error: "Mês inválido." }, { status: 400, headers: SEM_CACHE });
    return Response.json(await vendasPorGrupoDoMes(tenantId, mes), { headers: SEM_CACHE });
  } catch (e) {
    if (e instanceof Response) return e;
    console.error("[api/resultados/por-grupo]", e instanceof Error ? e.message : "falha");
    return Response.json({ error: "Não deu para somar as vendas por grupo." }, { status: 500, headers: SEM_CACHE });
  }
}
