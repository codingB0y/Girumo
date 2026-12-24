// apps/web/src/app/api/jornada/pessoas/[id]/route.ts
import { ehId, erroDaJornada, lojaDaJornada, pessoaNaoEncontrada, resposta } from "@/lib/jornada/painel-api";
import type { RespostaDaFicha } from "@/lib/jornada/pessoas";
import { fichaDaPessoa } from "@/lib/stores/jornada-relatorio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** GET /api/jornada/pessoas/[id] — a linha do tempo de uma pessoa, ou de um visitante que ainda não disse quem é. */
export async function GET(req: Request, { params }: Params): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  const { id } = await params;
  if (!ehId(id)) return pessoaNaoEncontrada();
  try {
    const pessoa = await fichaDaPessoa(loja.tenantId, id);
    return pessoa ? resposta({ pessoa } satisfies RespostaDaFicha, 200) : pessoaNaoEncontrada();
  } catch (e) {
    return erroDaJornada("pessoas/[id]", loja.tenantId, e, "Não deu para abrir esta pessoa.");
  }
}
