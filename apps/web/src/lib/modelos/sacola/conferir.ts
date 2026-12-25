/** O que a sacola do navegador vale na tabela da loja: preço, estoque e link de pagamento. Puro. */
import { z } from "zod";

import { urlDaImagem } from "@/lib/bio/render/partes";

import type { ItemDoCarrinho } from "@/lib/stores/store-products";

import { urlHttps } from "../campos";
import { ITENS_MAX, QUANTIDADE_MAX, SKU_RE, type ItemGuardado } from "./guardada";
import { linkDoPagamento, type ItemDoLink } from "./link";

/** Estrito: preço, loja ou qualquer chave de fora é recusada, não ignorada. */
export const esquemaDoPedido = z.strictObject({
  /** O endereço da página, sem a busca. Diz a loja; o corpo nunca diz. */
  pagina: z.string().max(400),
  itens: z
    .array(z.strictObject({ sku: z.string().regex(SKU_RE), quantidade: z.number().int().min(1).max(QUANTIDADE_MAX) }))
    .min(1)
    .max(ITENS_MAX)
    .refine((itens) => new Set(itens.map((i) => i.sku)).size === itens.length),
});

export type ItemConferido =
  /** `menos`: a loja tem menos que o pedido, e `quantidade` já é a que existe. */
  | { sku: string; situacao: "ok" | "menos"; quantidade: number; nome: string; foto: string | null; preco: number; precoCheio: number | null }
  | { sku: string; situacao: "acabou"; nome: string }
  /** Escondido, apagado, de outra loja, inventado ou sem link de pagamento: tudo igual, para não dizer qual. */
  | { sku: string; situacao: "saiu" };
export type SacolaConferida = {
  itens: ItemConferido[];
  /** Um por host de pagamento: a Yampi só junta itens do mesmo. */
  pagamentos: { url: string; skus: string[]; total: number }[];
  total: number;
  /** Só no navegador: a quantidade mudou na tela e o servidor ainda não respondeu. */
  provisoria?: true;
};

const centavos = (v: number): number => Math.round(v * 100);

/** A da loja sai pequena pelo otimizador; a de fora, só `https:`. */
const fotoDaSacola = (url: string): string | null =>
  url.startsWith("/api/p/media/") ? urlDaImagem(url.slice("/api/p/media/".length), 256) : urlHttps(url);

/** O preço que a pessoa paga por um: o promocional, se for menor. */
export function precoDeVenda(p: { preco: number; precoPromocional: number | null }): number {
  return p.precoPromocional !== null && p.precoPromocional > 0 && p.precoPromocional < p.preco ? p.precoPromocional : p.preco;
}

export function conferirSacola(pedido: readonly ItemGuardado[], lidos: readonly ItemDoCarrinho[], pagina: string): SacolaConferida {
  const porHost = new Map<string, { itens: ItemDoLink[]; skus: string[]; total: number }>();
  const itens = pedido.map(({ sku, quantidade: pedida }): ItemConferido => {
    const p = lidos.find((l) => l.sku === sku);
    const { checkoutHost: host, checkoutToken: token } = p ?? {};
    if (!p || !host || !token || !linkDoPagamento(host, [{ token, quantidade: 1 }], pagina)) return { sku, situacao: "saiu" };
    const quantidade = p.estoque === null ? pedida : Math.min(pedida, p.estoque);
    if (quantidade < 1) return { sku, situacao: "acabou", nome: p.nome };
    const preco = precoDeVenda(p);
    const grupo = porHost.get(host) ?? { itens: [], skus: [], total: 0 };
    grupo.itens.push({ token, quantidade });
    grupo.skus.push(sku);
    grupo.total += centavos(preco) * quantidade;
    porHost.set(host, grupo);
    return {
      sku, situacao: quantidade < pedida ? "menos" : "ok", quantidade, nome: p.nome, foto: p.foto && fotoDaSacola(p.foto),
      preco, precoCheio: preco < p.preco ? p.preco : null,
    };
  });
  const grupos = [...porHost];
  return {
    itens,
    pagamentos: grupos.flatMap(([host, g]) => {
      const url = linkDoPagamento(host, g.itens, pagina);
      return url ? [{ url, skus: g.skus, total: g.total / 100 }] : [];
    }),
    total: grupos.reduce((n, [, g]) => n + g.total, 0) / 100,
  };
}
