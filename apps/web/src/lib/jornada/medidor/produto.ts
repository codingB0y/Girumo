/** O produto da página: `data-girumo-produto`, depois `data-sku`, depois o `Product` do dado estruturado. */

import { tentar } from "./tentar";

/** Do mais certo para o menos. */
export const ATRIBUTOS_DO_PRODUTO = ["data-girumo-produto", "data-sku"];

/** Um só valor diferente na lista; mais de um é vitrine, e a página não é de produto nenhum. */
function unico(valores: (string | null)[]): string {
  const achados = valores.filter((v, i) => v && valores.indexOf(v) === i);
  return achados.length === 1 ? (achados[0] as string) : "";
}

export function produtoDaPagina(doc: Document): string {
  for (const nome of ATRIBUTOS_DO_PRODUTO) {
    const valores: (string | null)[] = [];
    doc.querySelectorAll(`[${nome}]`).forEach((el) => valores.push(el.getAttribute(nome)));
    const v = unico(valores);
    if (v) return v;
  }
  const produtos: string[] = [];
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    tentar(() =>
      // O `Product` pode estar solto, numa lista ou num `@graph`: a leitura passa por todos.
      JSON.parse(s.textContent || "", (_nome, v) => {
        if (v && ([] as unknown[]).concat(v["@type"]).indexOf("Product") >= 0) produtos.push(String(v.sku || v.name || ""));
        return v;
      }),
    );
  });
  return unico(produtos);
}
