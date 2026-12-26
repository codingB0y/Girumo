/**
 * A contagem da contracapa: onde começa, até onde vai e a mensagem que sai com o número. Fica longe de `textos.ts` porque roda
 * no navegador, que não precisa receber o catálogo de planos junto.
 */
export const CONTAGEM = { inicio: 20, menos: 3, mais: 60 } as const;

export const recadoDaContagem = (grupos: number) =>
  `Oi! Tenho ${grupos} grupos no WhatsApp. Quero ver a Girumo funcionando neles.`;
