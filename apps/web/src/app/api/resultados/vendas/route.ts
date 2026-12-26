import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { vendasDaLoja } from "@/lib/stores/vendas-por-grupo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/resultados/vendas — "Vendas desde o início" e "R$ por campanha", somados no banco. A tela somava a lista de
 * /api/orders, que o PostgREST corta em 1.000 linhas sem avisar. A loja é a da sessão; a vendedora recebe 403 do guard.
 */
export async function GET(req: Request): Promise<Response> {
  try {
    const { tenantId } = await getRouteTenantContext(req, { allowEngine: false });
    return Response.json(await vendasDaLoja(tenantId), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof Response) return e;
    console.error("[api/resultados/vendas]", e instanceof Error ? e.message : "falha");
    return Response.json({ error: "Não deu para somar as vendas." }, { status: 500 });
  }
}
