// apps/web/src/app/api/jornada/pessoas/[id]/esquecer/route.ts
import { ehId, erroDaJornada, lojaDaJornada, pessoaNaoEncontrada, resposta } from "@/lib/jornada/painel-api";
import { esquecerPessoa } from "@/lib/stores/jornada-relatorio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** POST /api/jornada/pessoas/[id]/esquecer — apaga a ligação com a pessoa. Não se desfaz; a confirmação é da tela. */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const { id } = await params;
  if (!ehId(id)) return pessoaNaoEncontrada();
  try {
    return (await esquecerPessoa(loja.tenantId, id)) ? resposta({ ok: true }, 200) : pessoaNaoEncontrada();
  } catch (e) {
    return erroDaJornada("pessoas/[id]/esquecer", loja.tenantId, e, "Não deu para esquecer esta pessoa.");
  }
}
