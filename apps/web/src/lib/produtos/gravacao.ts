/**
 * O que o servidor tem de vitrine, por SKU, e a ordem pedida na tela que ainda não chegou lá. O `PATCH` troca a vitrine
 * inteira, então tudo o que é gravado sai daqui. Sem React.
 */

import type { Vitrine } from "@/lib/modelos/tipos";

/** O que o formulário grava. `visivel: null` = não se mexeu: cada SKU guarda o seu. */
export type Textos = Pick<Vitrine, "resumo" | "selo" | "noKit" | "idades" | "video"> & { visivel: boolean | null };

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
    comTextos(sku: string, textos: Textos): Vitrine {
      const atual = gravadas.get(sku)!;
      return { ...textos, visivel: textos.visivel ?? atual.visivel, ordem: ordens.get(sku) ?? atual.ordem };
    },
    comOrdem(sku: string, ordem: number): Vitrine {
      return { ...gravadas.get(sku)!, ordem };
    },
    /** O servidor gravou: o pedido de ordem sai da frente, a não ser que já haja um mais novo. */
    confirmar(sku: string, vitrine: Vitrine): void {
      gravadas.set(sku, vitrine);
      if (ordens.get(sku) === vitrine.ordem) ordens.delete(sku);
    },
  };
}
