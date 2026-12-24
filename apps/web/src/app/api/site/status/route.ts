import { resposta } from "@/lib/bio/painel-api";
import { recusa } from "@/lib/modelos/painel-api";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/site/status — se a loja tem as páginas prontas, para a casca do painel montar o menu. */
export async function GET(req: Request): Promise<Response> {
  try {
    const { tenantId } = await getRouteTenantContext(req, { allowEngine: false });
    return resposta({ enabled: await getSiteEnabled(tenantId) }, 200);
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(`[api/site/status] ${e instanceof Error ? e.name : "erro"}`);
    return recusa("Não deu para ler o estado das páginas.", 500);
  }
}
