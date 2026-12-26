/** "R$ 1.284", com o espaço que não deixa o R$ sozinho no fim da linha. Fica sozinho aqui para rodar no navegador sem o catálogo de planos. */
export function reais(valor: number): string {
  return `R$\u00a0${valor.toLocaleString("pt-BR")}`;
}
