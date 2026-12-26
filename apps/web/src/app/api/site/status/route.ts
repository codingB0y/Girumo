import { tamanhoQueFalta } from "@/lib/billing/fora-do-plano";
import { resposta } from "@/lib/bio/painel-api";
import { modeloLivre } from "@/lib/modelos/modelo-livre";
import { recusa } from "@/lib/modelos/painel-api";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { listarPaginas } from "@/lib/stores/site-paginas";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/site/status — se a loja tem as páginas prontas, para a casca do painel montar o menu. */
export async function GET(req: Request): Promise<Response> {
  try {
    const { tenantId } = await getRouteTenantContext(req, { allowEngine: false });
    let enabled = await getSiteEnabled(tenantId);
    // Sem o site no plano, o menu só mostra Produtos para quem já pôs no ar uma página que usa a lista.
    if (enabled && (await tamanhoQueFalta(tenantId, "full_site"))) {
      enabled = (await listarPaginas(tenantId)).some((p) => !modeloLivre(p.modelo) && p.situacao !== "rascunho");
    }
    return resposta({ enabled }, 200);
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(`[api/site/status] ${e instanceof Error ? e.name : "erro"}`);
    return recusa("Não deu para ler o estado das páginas.", 500);
  }
}
