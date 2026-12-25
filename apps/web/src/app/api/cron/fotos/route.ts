import { isCronAuthorized } from "@/lib/cron-auth";
import { trazerFotos } from "@/lib/fotos-do-site/rodada";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/fotos — Vercel Cron a cada 5 min com `Authorization: Bearer <CRON_SECRET>`. Traz para a biblioteca as
 * fotos da fila `site_photo_imports`. A resposta só conta: nunca leva endereço nem id de loja.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const resumo = await trazerFotos();
    return Response.json(resumo, { status: resumo.erros === 0 ? 200 : 500 });
  } catch (e) {
    console.error(`[fotos/cron] ${e instanceof Error ? e.name : "erro"}`);
    return Response.json({ error: "falhou" }, { status: 500 });
  }
}
