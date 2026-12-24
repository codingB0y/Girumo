import { resumoDasConversoes } from "@/lib/jornada/conversoes/tela-servidor";
import { erroDaJornada, lojaDaJornada, resposta } from "@/lib/jornada/painel-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/jornada/conversoes: os avisos de venda dos últimos 7 dias. Só números e frases. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  try {
    return resposta(await resumoDasConversoes(loja.tenantId), 200);
  } catch (e) {
    return erroDaJornada("conversoes", loja.tenantId, e, "Não deu para ler os avisos de venda.");
  }
}
