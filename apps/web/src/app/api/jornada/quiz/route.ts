import { erroDaJornada, lojaDaJornada, resposta } from "@/lib/jornada/painel-api";
import { perguntasDoQuiz } from "@/lib/stores/jornada-quiz";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/jornada/quiz — quantas vezes cada pergunta do quiz apareceu nos últimos 90 dias. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  try {
    return resposta(await perguntasDoQuiz(loja.tenantId), 200);
  } catch (e) {
    return erroDaJornada("quiz", loja.tenantId, e, "Não deu para contar as perguntas do quiz.");
  }
}
