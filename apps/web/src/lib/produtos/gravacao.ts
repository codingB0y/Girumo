/**
 * O que o servidor tem de vitrine, por SKU, e a ordem pedida na tela que ainda não chegou lá. Textos e ordem são
 * gravados separados: um nunca leva o valor antigo do outro por cima do que outra aba salvou. Sem React.
 */

import type { Vitrine } from "@/lib/modelos/tipos";

/** O que o formulário grava. `visivel: null` = não se mexeu: cada SKU guarda o seu. */
export type Textos = Required<
  Pick<Vitrine, "resumo" | "selo" | "noKit" | "idades" | "video" | "nome" | "fotos" | "descricaoDasFotos" | "tituloNaBusca">
> & { visivel: boolean | null };

/** Teto de SKUs num pedido de ordem; a tela manda em partes e a rota recusa mais que isso. */
export const ORDENS_POR_PEDIDO = 500;

export function criarGravacao() {
  let gravadas = new Map<string, Vitrine>();
  const ordens = new Map<string, number>();
  /** A vitrine gravada, com a ordem pedida por cima. */
  const vista = (sku: string, padrao: Vitrine): Vitrine => {
    const vitrine = gravadas.get(sku) ?? padrao;
    const pedida = ordens.get(sku);
    return pedida === undefined ? vitrine : { ...vitrine, ordem: pedida };
  };
  return {
    vista,
    carregar(produtos: readonly { sku: string; vitrine: Vitrine }[]): void {
      gravadas = new Map(produtos.map((p) => [p.sku, p.vitrine]));
    },
    pedirOrdem(sku: string, ordem: number): void {
      ordens.set(sku, ordem);
    },
    ordensPendentes(): [string, number][] {
      return [...ordens];
    },
    /** O pedido de texto, sem a chave `ordem`: o servidor guarda a dele. */
    comTextos(sku: string, textos: Textos): Omit<Vitrine, "ordem"> {
      return { ...textos, visivel: textos.visivel ?? gravadas.get(sku)!.visivel };
    },
    /** A vitrine que o servidor devolveu depois de gravar os textos. */
    confirmar(sku: string, vitrine: Vitrine): void {
      gravadas.set(sku, vitrine);
      if (ordens.get(sku) === vitrine.ordem) ordens.delete(sku);
    },
    /** O servidor gravou a ordem: o pedido sai da frente, a não ser que já haja um mais novo. */
    confirmarOrdem(sku: string, ordem: number): void {
      const atual = gravadas.get(sku);
      if (atual) gravadas.set(sku, { ...atual, ordem });
      if (ordens.get(sku) === ordem) ordens.delete(sku);
    },
  };
}
