import { opcoesDasConversoes } from "@/lib/jornada/conversoes/tela-servidor";
import { erroDaJornada, lojaDaJornada, resposta } from "@/lib/jornada/painel-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/jornada/conversoes/opcoes: os pixels e as ações de conversão que a loja pode escolher. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  try {
    return resposta(await opcoesDasConversoes(loja.tenantId), 200);
  } catch (e) {
    return erroDaJornada("conversoes/opcoes", loja.tenantId, e, "Não deu para ler as opções.");
  }
}
