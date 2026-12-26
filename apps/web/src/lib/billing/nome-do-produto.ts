import type Stripe from "stripe";

import { planLabel, type CatalogPlan } from "./plan-catalog";

/** O preço antigo do G: o produto dele fica como está, porque é o que quem ainda paga por ele vê na fatura. */
const PRECO_ANTIGO_DO_G = 49_700;

type PortaDeNomes = {
  prices: Pick<Stripe["prices"], "retrieve" | "list">;
  products: Pick<Stripe["products"], "update">;
};

/**
 * A tela de pagamento do Stripe mostra o nome do produto: antes de abrir uma, ele passa a ser o do catálogo. Nunca segura a
 * venda: falhou, o checkout abre com o nome de antes.
 */
export async function acertarNomeDoProduto(stripe: PortaDeNomes, priceId: string, plano: CatalogPlan | null): Promise<void> {
  if (!plano) return;
  const nome = `Girumo ${planLabel(plano)}`;
  try {
    const preco = await stripe.prices.retrieve(priceId, { expand: ["product"] });
    const produto = preco.product;
    if (typeof produto === "string" || produto.deleted || produto.name === nome || preco.unit_amount !== plano.priceCents) return;
    const { data, has_more } = await stripe.prices.list({ product: produto.id, limit: 100 });
    if (has_more || data.some((p) => p.unit_amount === PRECO_ANTIGO_DO_G)) return;
    await stripe.products.update(produto.id, { name: nome });
  } catch (e) {
    console.error(`[billing/nome-do-produto] ${plano.code}: ficou o nome de antes: ${e instanceof Error ? e.message : String(e)}`);
  }
}
