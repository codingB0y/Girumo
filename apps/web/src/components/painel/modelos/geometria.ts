/** A conta entre a camada de clique e o iframe, que é desenhado escalado. Puro. */

/** Quanto a largura base precisa encolher para caber na coluna; nunca aumenta. */
export const escalaDaPrevia = (coluna: number, base: number): number => Math.max(0, Math.min(1, coluna / base));

export function pontoNoIframe(
  cliente: { x: number; y: number },
  caixa: { left: number; top: number },
  escala: number,
): { x: number; y: number } | null {
  if (!(escala > 0)) return null;
  return { x: (cliente.x - caixa.left) / escala, y: (cliente.y - caixa.top) / escala };
}

export type Retangulo = { left: number; top: number; width: number; height: number };

export function retanguloNaCaixa(r: Retangulo, escala: number): Retangulo {
  return { left: r.left * escala, top: r.top * escala, width: r.width * escala, height: r.height * escala };
}

/** Enquanto o `srcDoc` carrega, o documento do iframe pode não ter elemento raiz: `null` = medir depois, no `load`. */
export const alturaDoDocumento = (d: { documentElement: { scrollHeight: number } | null }): number | null =>
  d.documentElement?.scrollHeight ?? null;
