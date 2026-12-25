import type { Vitrine } from "@/lib/modelos/tipos";
import { esquemaDaVitrine, salvarVitrine, salvarVitrineSemOrdem } from "@/lib/stores/store-products";
import { lojaDosProdutos } from "@/lib/yampi/produtos-rota";
import { respostaYampi } from "@/lib/yampi/rota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PATCH /api/site/produtos/<sku> — grava a vitrine do SKU. O corpo é estrito: preço, estoque ou qualquer campo que não
 * é da vitrine recusa o pedido todo. Sem a chave `ordem`, a do banco fica (a tela grava a ordem em `../ordem`); com
 * ela (aba aberta antes da troca de versão), grava a vitrine inteira.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ sku: string }> }): Promise<Response> {
  const loja = await lojaDosProdutos(req, "campaign:edit");
  if (loja instanceof Response) return loja;
  const corpo: unknown = await req.json().catch(() => null);
  const lida = esquemaDaVitrine.safeParse(corpo);
  if (!lida.success) return respostaYampi({ error: "Dados inválidos. Aqui só se edita o que é da vitrine." }, 400);
  try {
    const { sku } = await params;
    let gravada: Vitrine | null;
    if (Object.hasOwn(corpo as object, "ordem")) {
      gravada = (await salvarVitrine(loja.tenantId, sku, lida.data)) ? lida.data : null;
    } else {
      // A `ordem: null` que o esquema preencheu não vale: a função do banco põe a dele por cima.
      gravada = await salvarVitrineSemOrdem(loja.tenantId, sku, lida.data);
    }
    return gravada ? respostaYampi({ vitrine: gravada }, 200) : respostaYampi({ error: "Produto não encontrado." }, 404);
  } catch (e) {
    console.error(`[site/produtos] vitrine, loja ${loja.tenantId}: ${e instanceof Error ? e.name : "erro"}`);
    return respostaYampi({ error: "Não foi possível salvar." }, 500);
  }
}
