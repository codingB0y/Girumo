import { situacaoDasFontes } from "@/lib/jornada/fontes";
import { erroDaJornada, lojaDaJornada, resposta } from "@/lib/jornada/painel-api";
import { fatosDasFontes } from "@/lib/stores/jornada-sinais";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/jornada/fontes — uma linha por fonte, com o último sinal em palavras. A loja sai da sessão. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  try {
    return resposta({ fontes: situacaoDasFontes(await fatosDasFontes(loja.tenantId, loja), new Date()) }, 200);
  } catch (e) {
    return erroDaJornada("fontes", loja.tenantId, e, "Não deu para ler as fontes.");
  }
}
