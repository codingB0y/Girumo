import { esquemaDaOrdem, salvarOrdemDosProdutos } from "@/lib/stores/store-products";
import { lojaDosProdutos } from "@/lib/yampi/produtos-rota";
import { respostaYampi } from "@/lib/yampi/rota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PATCH /api/site/produtos/ordem — grava só a ordem de vários SKUs; os textos da vitrine não são tocados. O endereço
 * fixo vem antes de `[sku]` no Next, e SKU é sempre número. Responde os SKUs gravados: os que faltam não são da loja.
 */
export async function PATCH(req: Request): Promise<Response> {
  const loja = await lojaDosProdutos(req, "campaign:edit");
  if (loja instanceof Response) return loja;
  const lida = esquemaDaOrdem.safeParse(await req.json().catch(() => null));
  if (!lida.success) return respostaYampi({ error: "Dados inválidos. Aqui só se muda a ordem." }, 400);
  try {
    return respostaYampi({ salvos: await salvarOrdemDosProdutos(loja.tenantId, lida.data.ordens) }, 200);
  } catch (e) {
    console.error(`[site/produtos] ordem, loja ${loja.tenantId}: ${e instanceof Error ? e.name : "erro"}`);
    return respostaYampi({ error: "Não foi possível salvar a ordem." }, 500);
  }
}
