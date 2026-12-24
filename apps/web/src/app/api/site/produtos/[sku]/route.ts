import { esquemaDaVitrine, salvarVitrine } from "@/lib/stores/store-products";
import { lojaDosProdutos } from "@/lib/yampi/produtos-rota";
import { respostaYampi } from "@/lib/yampi/rota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PATCH /api/site/produtos/<sku> — grava a vitrine inteira do SKU. O corpo é estrito: preço, estoque ou qualquer
 * campo que não é da vitrine recusa o pedido todo.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ sku: string }> }): Promise<Response> {
  const loja = await lojaDosProdutos(req, "campaign:edit");
  if (loja instanceof Response) return loja;
  const lida = esquemaDaVitrine.safeParse(await req.json().catch(() => null));
  if (!lida.success) return respostaYampi({ error: "Dados inválidos. Aqui só se edita o que é da vitrine." }, 400);
  try {
    const achou = await salvarVitrine(loja.tenantId, (await params).sku, lida.data);
    return achou ? respostaYampi({ vitrine: lida.data }, 200) : respostaYampi({ error: "Produto não encontrado." }, 404);
  } catch (e) {
    console.error(`[site/produtos] vitrine, loja ${loja.tenantId}: ${e instanceof Error ? e.name : "erro"}`);
    return respostaYampi({ error: "Não foi possível salvar." }, 500);
  }
}
