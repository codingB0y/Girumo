import { isCronAuthorized } from "@/lib/cron-auth";
import { avisarPrazos } from "@/lib/encerramento/avisar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/cron/encerramentos — uma vez por dia pelo Vercel Cron (vercel.json), com `Authorization: Bearer <CRON_SECRET>`.
 * Avisa o admin das lojas encerradas cujo prazo de 90 dias venceu ou vence nos próximos 30. Não apaga nada.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return Response.json({ ok: true, ...(await avisarPrazos()) });
  } catch (e) {
    console.error(`[encerramentos] ${e instanceof Error ? e.message : String(e)}`);
    return Response.json({ error: "falhou" }, { status: 500 });
  }
}
