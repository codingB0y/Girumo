/** Como preço e estoque aparecem em palavras. Sem import: o editor de páginas e os modelos podem usar. */

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export const reais = (v: number): string => BRL.format(v);

/** Preço zerado é produto sem preço na Yampi, e não de graça. */
export const faixaEmReais = (f: { de: number; ate: number }): string =>
  f.ate <= 0 ? "Sem preço" : f.de === f.ate ? reais(f.de) : `${reais(f.de)} a ${reais(f.ate)}`;

/** `null` = a venda não depende do estoque: a Yampi não controla, ou a loja deixa vender sem ele. */
export const estoqueEmPalavras = (estoque: number | null): string =>
  estoque === null ? "Vende mesmo sem estoque" : estoque <= 0 ? "Sem estoque" : `${estoque} em estoque`;
