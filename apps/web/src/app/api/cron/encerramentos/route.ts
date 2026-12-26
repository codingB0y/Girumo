import { isCronAuthorized } from "@/lib/cron-auth";
import { avisarPrazos } from "@/lib/encerramento/avisar";
import { passarPelasMontagens } from "@/lib/montagem/prazos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Desfazer uma montagem espera a Zernio uns segundos por loja. */
export const maxDuration = 300;

/**
 * GET /api/cron/encerramentos — uma vez por dia pelo Vercel Cron (vercel.json), com `Authorization: Bearer <CRON_SECRET>`.
 * Avisa o admin das lojas encerradas cujo prazo de 90 dias venceu ou vence nos próximos 30 (não apaga nada) e encerra as
 * montagens do G que passaram do prazo sem ok. Um não segura o outro.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const [prazos, montagens] = await Promise.allSettled([avisarPrazos(), passarPelasMontagens()]);
  for (const r of [prazos, montagens]) {
    if (r.status === "rejected") console.error(`[encerramentos] ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
  }
  if (prazos.status === "rejected" || montagens.status === "rejected") return Response.json({ error: "falhou" }, { status: 500 });
  return Response.json({ ok: true, ...prazos.value, montagens: montagens.value }, { status: montagens.value.erros ? 500 : 200 });
}
