/**
 * O que a sacola guarda no navegador: `1|<sku>:<quantidade>,…`. Neste formato não cabe preço, nome nem link: tudo isso
 * vem da tabela a cada conferência. Puro, e vai no script da página.
 */
export const ITENS_MAX = 30;
export const QUANTIDADE_MAX = 99;
export const SKU_RE = /^[1-9]\d{0,15}$/;

export type ItemGuardado = { sku: string; quantidade: number };

/** Adulterado, repetido, acima do teto ou de outra versão: sacola vazia. */
export function lerSacola(texto: string | null): ItemGuardado[] {
  const m = /^1\|(.+)$/.exec(texto || "");
  if (!m) return [];
  const itens = m[1].split(",").map((p) => {
    const [sku, quantidade, sobra] = p.split(":");
    return { sku, quantidade: sobra === undefined && /^[1-9]\d?$/.test(quantidade) ? Number(quantidade) : 0 };
  });
  const certos = itens.every((i, n) => i.quantidade && SKU_RE.test(i.sku) && itens.findIndex((o) => o.sku === i.sku) === n);
  return certos && itens.length <= ITENS_MAX ? itens : [];
}

export const escreverSacola = (itens: readonly ItemGuardado[]): string => `1|${itens.map((i) => `${i.sku}:${i.quantidade}`).join()}`;

export const quantos = (itens: readonly ItemGuardado[]): number => itens.reduce((n, i) => n + i.quantidade, 0);

/** Entre 1 e o teto. */
export const noTeto = (n: number): number => Math.min(QUANTIDADE_MAX, Math.max(1, Math.floor(n) || 1));

/** A sacola com `quantidade` deste SKU; zero tira. null = não cabe mais um item diferente. */
export function mudar(itens: readonly ItemGuardado[], sku: string, quantidade: number): ItemGuardado[] | null {
  if (quantidade < 1) return itens.filter((i) => i.sku !== sku);
  const novo = { sku, quantidade: noTeto(quantidade) };
  if (itens.some((i) => i.sku === sku)) return itens.map((i) => (i.sku === sku ? novo : i));
  return itens.length < ITENS_MAX ? [...itens, novo] : null;
}
