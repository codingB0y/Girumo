/** As marcas da página de produto (`{preco}`, `{produto}`…). Sem import: a tela Produtos confere o que foi digitado. */

const MARCAS_DO_PRODUTO = [
  "loja", "produto", "kit", "idades", "pecas", "unidade", "cada", "um", "varias", "ordinal", "o", "os", "no", "do", "os_outros", "preco_peca", "preco",
  "total", "revenda", "sobra", "paga_em", "sobram", "lucro", "cnpj",
] as const;
export type MarcaDoProduto = (typeof MARCAS_DO_PRODUTO)[number];

/** O que fecha entre chaves é marca, mesmo digitada errada (`{preço}`, `{Kit}`): essa não tem valor. */
export const MARCA_RE = /(\{[^{}]*\})/;

/** Na busca, o resumo do produto também é marca. */
const NA_BUSCA: ReadonlySet<string> = new Set([...MARCAS_DO_PRODUTO, "resumo"]);

/** A primeira marca que não existe ou, sem ela, a chave que sobrou; null = nada errado. */
export function marcaErrada(texto: string): string | null {
  // Nas posições ímpares ficam as marcas.
  const pedacos = texto.split(MARCA_RE);
  const inexistente = pedacos.find((t, i) => i % 2 === 1 && !NA_BUSCA.has(t.slice(1, -1)));
  return inexistente ?? pedacos.filter((_t, i) => i % 2 === 0).join("").match(/[{}]/)?.[0] ?? null;
}
