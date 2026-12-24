import { conectar } from "@/lib/jornada/gasto/meta-rotas";
import { contextoDoGasto } from "@/lib/resultados/contexto-do-gasto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/anuncios/meta/conectar { publicos?: true }: a URL da Zernio para onde o navegador vai. Só loja liberada e `ads:manage`. Sem `publicos`, só leitura. */
export async function POST(req: Request): Promise<Response> {
  const ctx = await contextoDoGasto(req, "api/anuncios/meta/conectar");
  if (ctx instanceof Response) return ctx;
  const corpo = (await req.json().catch(() => null)) as { publicos?: unknown } | null;
  return conectar(ctx, undefined, corpo?.publicos === true);
}
