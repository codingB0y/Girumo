import { falhou, resposta } from "@/lib/bio/painel-api";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { estadoDaJornada } from "@/lib/stores/jornada-tela";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Responde também com a Jornada desligada: é por aqui que Resultados decide se muda. A loja sai da sessão; a
 * vendedora para antes, no mapa de `lib/auth/modulos.ts` (fechado para `/api/jornada/status`).
 */
export async function GET(req: Request): Promise<Response> {
  let tenantId: string;
  try {
    tenantId = (await getRouteTenantContext(req, { allowEngine: false })).tenantId;
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(`[api/jornada/status] sessão: ${(e as Error).message}`);
    return resposta({ error: "Não deu para abrir os Resultados." }, 500);
  }
  try {
    return resposta(await estadoDaJornada(tenantId), 200);
  } catch (e) {
    return falhou("api/jornada/status", tenantId, e, "Não deu para ler o estado da Jornada.");
  }
}
