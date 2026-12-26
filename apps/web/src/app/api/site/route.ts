// apps/web/src/app/api/site/route.ts
import { tamanhoQueFalta } from "@/lib/billing/fora-do-plano";
import { resposta } from "@/lib/bio/painel-api";
import { lerMarca } from "@/lib/modelos/marca";
import { modeloLivre } from "@/lib/modelos/modelo-livre";
import { lojaDoSite, recusa, type ModeloDaGaleria, type RespostaDoSite } from "@/lib/modelos/painel-api";
import { MODELOS_PRONTOS } from "@/lib/modelos/registro";
import { ajustesDoSite } from "@/lib/stores/site-ajustes";
import { listarPaginas } from "@/lib/stores/site-paginas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/site — os modelos do registro, as páginas e a marca da loja. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDoSite(req);
  if (loja instanceof Response) return loja;
  try {
    const [paginas, ajustes, falta] = await Promise.all([
      listarPaginas(loja.tenantId), ajustesDoSite(loja.tenantId), tamanhoQueFalta(loja.tenantId, "full_site"),
    ]);
    let modelos: ModeloDaGaleria[] = Object.values(MODELOS_PRONTOS)
      .map(({ modelo: { id, nome, descricao, funil } }) => ({ id, nome, descricao, funil }));
    // Travada: o que ela pode usar vem na frente, e o resto diz em que tamanho vem.
    if (falta) {
      modelos = modelos
        .map((m) => (modeloLivre(m.id) ? m : { ...m, foraDoPlano: falta }))
        .sort((a, b) => Number(modeloLivre(b.id)) - Number(modeloLivre(a.id)));
    }
    const corpo: RespostaDoSite = {
      marca: lerMarca(ajustes?.marca),
      modelos,
      paginas: paginas.map(({ id, caminho, nome, modelo, situacao, atualizadaEm, foraDoGoogle }) => ({
        id, caminho, nome, modelo, situacao, atualizadaEm, ...(foraDoGoogle ? { foraDoGoogle } : {}),
      })),
    };
    return resposta(corpo, 200);
  } catch (e) {
    console.error(`[api/site GET] ${loja.tenantId}: ${(e as Error).message}`);
    // `ligado` diz ao painel que a loja tem as páginas: ele avisa a falha em vez de esconder a galeria.
    return recusa("Não deu pra carregar as páginas.", 500, { ligado: true });
  }
}
