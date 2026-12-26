import { isCronAuthorized } from "@/lib/cron-auth";
import { avisarPendencias, avisarPrazos } from "@/lib/encerramento/avisar";
import { conferirExclusoes } from "@/lib/encerramento/conferir";
import { apagarSemToque } from "@/lib/encerramento/rotina";
import { passarPelasMontagens } from "@/lib/montagem/prazos";
import { apagarAcessosVencidos } from "@/lib/stores/encerramentos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Desfazer uma montagem espera a Zernio uns segundos por loja; apagar uma loja, com a chave ligada, leva mais. */
export const maxDuration = 300;

/** Se o aviso ou a conferência falhou, nenhuma loja sai. */
async function rodar() {
  const avisos = await avisarPrazos();
  await conferirExclusoes();
  return { ...avisos, semToque: await apagarSemToque() };
}

async function passarPelosEncerramentos() {
  // O registro de acesso sai aos 6 meses em todas as lojas: não espera a chave, nem o resto da rotina.
  const acessosApagados = await apagarAcessosVencidos().catch(anotar);
  const feito = await rodar().catch(anotar);
  // Depois da rotina, que pode ter terminado o que faltava, e mesmo se ela falhou: é quem conta o que ficou.
  const pendencias = await avisarPendencias().catch(anotar);
  return acessosApagados !== null && feito && pendencias && { ...feito, acessosApagados, ...pendencias };
}

function anotar(e: unknown): null {
  console.error(`[encerramentos] ${e instanceof Error ? e.message : String(e)}`);
  return null;
}

/**
 * GET /api/cron/encerramentos — uma vez por dia pelo Vercel Cron (vercel.json), com `Authorization: Bearer <CRON_SECRET>`.
 * Apaga os registros de acesso que passaram dos 6 meses, avisa o admin das lojas encerradas cujo prazo de 90 dias venceu ou
 * vence nos próximos 30, confere de novo as que já foram apagadas e, só com a chave ligada, apaga as vencidas. Ao lado, encerra
 * as montagens do G que passaram do prazo sem ok. Um não segura o outro.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const [lojas, montagens] = await Promise.all([passarPelosEncerramentos(), passarPelasMontagens().catch(anotar)]);
  if (!lojas || !montagens) return Response.json({ error: "falhou" }, { status: 500 });
  return Response.json({ ok: true, ...lojas, montagens }, { status: montagens.erros ? 500 : 200 });
}
