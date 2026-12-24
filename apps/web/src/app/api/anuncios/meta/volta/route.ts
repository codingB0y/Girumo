import { volta } from "@/lib/jornada/gasto/meta-rotas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/anuncios/meta/volta: a volta da conexão. O `state` prende à loja e à pessoa, e a sessão é conferida nela. */
export async function GET(req: Request): Promise<Response> {
  return volta(req);
}
