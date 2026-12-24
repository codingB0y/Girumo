// apps/web/src/app/api/jornada/pessoas/[id]/unir/route.ts
import { ehId, erroDaJornada, lojaDaJornada, pessoaNaoEncontrada, recusa, resposta } from "@/lib/jornada/painel-api";
import { unirPessoas } from "@/lib/stores/jornada-relatorio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** POST /api/jornada/pessoas/[id]/unir { com } — a pessoa `com` passa a ser a `id`. Não se desfaz. */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const { id } = await params;
  if (!ehId(id)) return pessoaNaoEncontrada();
  const corpo = (await req.json().catch(() => null)) as { com?: unknown } | null;
  const com = corpo?.com;
  if (!ehId(com)) return recusa("Escolha a pessoa que vai ser unida.");
  if (com.toLowerCase() === id.toLowerCase()) return recusa("Escolha outra pessoa: esta é a mesma.");
  try {
    const ficou = await unirPessoas(loja.tenantId, id, com);
    return ficou ? resposta({ id: ficou }, 200) : pessoaNaoEncontrada();
  } catch (e) {
    return erroDaJornada("pessoas/[id]/unir", loja.tenantId, e, "Não deu para unir as duas.");
  }
}
