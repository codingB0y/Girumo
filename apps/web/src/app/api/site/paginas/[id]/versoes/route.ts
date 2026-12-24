// apps/web/src/app/api/site/paginas/[id]/versoes/route.ts
import { falhou, resposta } from "@/lib/bio/painel-api";
import { UUID_RE } from "@/lib/modelos/campos";
import { lojaDoSite, naoAchou, type RespostaDasVersoes } from "@/lib/modelos/painel-api";
import { listarVersoes, paginaDaLoja } from "@/lib/stores/site-paginas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/site/paginas/[id]/versoes — o que já foi publicado, da mais nova para a mais velha. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const loja = await lojaDoSite(req);
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const { id } = await params;
  if (!UUID_RE.test(id)) return naoAchou();
  try {
    const pagina = await paginaDaLoja(tenantId, id);
    if (!pagina) return naoAchou();
    const versoes = await listarVersoes(tenantId, id);
    return resposta({ versoes, atual: pagina.versao } satisfies RespostaDasVersoes, 200);
  } catch (e) {
    return falhou("api/site/paginas/[id]/versoes GET", tenantId, e, "Não deu pra abrir as versões.");
  }
}
