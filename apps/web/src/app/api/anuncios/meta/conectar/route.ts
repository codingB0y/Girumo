import { conectar } from "@/lib/jornada/gasto/meta-rotas";
import { contextoDoGasto } from "@/lib/resultados/contexto-do-gasto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/anuncios/meta/conectar: a URL da Zernio para onde o navegador vai. Só loja liberada e `ads:manage`. */
export async function POST(req: Request): Promise<Response> {
  const ctx = await contextoDoGasto(req, "api/anuncios/meta/conectar");
  return ctx instanceof Response ? ctx : conectar(ctx);
}
