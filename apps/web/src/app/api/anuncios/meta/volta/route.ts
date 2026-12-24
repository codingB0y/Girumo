import { volta } from "@/lib/jornada/gasto/meta-rotas";
import { contextoDoGasto } from "@/lib/resultados/contexto-do-gasto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/anuncios/meta/volta: a volta da conexão. O `state` prende à loja e à pessoa. */
export async function GET(req: Request): Promise<Response> {
  return volta(await contextoDoGasto(req, "api/anuncios/meta/volta"), req);
}
