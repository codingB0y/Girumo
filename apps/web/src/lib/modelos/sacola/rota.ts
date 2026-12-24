import "server-only";

import { checkRateLimit } from "@/lib/security/rate-limit";
import { getActiveDomainTenant } from "@/lib/stores/custom-domains";
import { listarItensDoCarrinho } from "@/lib/stores/store-products";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";

import { ajustesDaLoja, lojaDoEndereco, mapaDaLoja, paginaPublicada } from "../cache";
import { erro, json, lerPedidoDaPorta, lojaQueVende, MINUTO } from "../porta-da-venda";
import { modeloPronto } from "../registro";
import { conferirSacola, esquemaDoPedido } from "./conferir";

/**
 * `POST /api/p/site/sacola`: o que os SKUs da sacola valem agora. A loja sai do endereço da página publicada, nunca do
 * corpo; preço, estoque e link, da tabela. Não grava nada.
 */
const DEPS = {
  comBanco: () => USE_SUPABASE,
  lojaDoEndereco,
  donoDoHost: getActiveDomainTenant,
  ajustes: ajustesDaLoja,
  pagina: paginaPublicada,
  mapa: mapaDaLoja,
  modelo: modeloPronto,
  limitar: checkRateLimit,
  itens: listarItensDoCarrinho,
};
export type DepsDaSacola = typeof DEPS;

export async function receberSacola(req: Request, deps: DepsDaSacola = DEPS): Promise<Response> {
  const pedido = await lerPedidoDaPorta(req, deps.comBanco, esquemaDoPedido);
  if (pedido instanceof Response) return pedido;

  const quem = { tenantId: "" };
  try {
    const loja = await lojaQueVende(req, pedido, "sacola", deps, quem);
    if (loja instanceof Response) return loja;
    // O último: endereço inventado não gasta o teto da loja. Bem acima do que um dia de pico pede.
    if (await deps.limitar(`sacola:${loja.tenantId}`, 6000, MINUTO)) return erro("limite", 429);
    const { itens } = pedido.dados;
    const lidos = await deps.itens(loja.tenantId, itens.map((i) => i.sku));
    return json(conferirSacola(itens, lidos, loja.url));
  } catch {
    // Só a loja: o erro do banco pode trazer a linha inteira.
    console.error(`[sacola] ${quem.tenantId}: não conferiu`);
    return erro("indisponivel", 503);
  }
}
