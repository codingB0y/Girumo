// apps/web/src/app/api/site/route.ts
import { resposta } from "@/lib/bio/painel-api";
import { lojaDoSite, recusa, type RespostaDoSite } from "@/lib/modelos/painel-api";
import { MODELOS_PRONTOS } from "@/lib/modelos/registro";
import { listarPaginas } from "@/lib/stores/site-paginas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/site — os modelos do registro e as páginas da loja. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDoSite(req);
  if (loja instanceof Response) return loja;
  try {
    const paginas = await listarPaginas(loja.tenantId);
    const corpo: RespostaDoSite = {
      modelos: Object.values(MODELOS_PRONTOS).map(({ modelo: { id, nome, descricao, funil } }) => ({ id, nome, descricao, funil })),
      paginas: paginas.map(({ id, caminho, nome, modelo, situacao, atualizadaEm }) => ({ id, caminho, nome, modelo, situacao, atualizadaEm })),
    };
    return resposta(corpo, 200);
  } catch (e) {
    console.error(`[api/site GET] ${loja.tenantId}: ${(e as Error).message}`);
    // `ligado` diz ao painel que a loja tem as páginas: ele avisa a falha em vez de esconder a galeria.
    return recusa("Não deu pra carregar as páginas.", 500, { ligado: true });
  }
}
