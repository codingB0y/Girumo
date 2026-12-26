/** Corpo de `GET /api/resultados/por-grupo?mes=AAAA-MM`. A soma dos grupos com `fora` é sempre o `total`. */
export type VendasPorGrupo = {
  /** `AAAA-MM`, em Brasília. */
  mes: string;
  total: number;
  vendas: number;
  /** Do que vendeu mais para o que vendeu menos. `nome` nulo = a Girumo não sabe o nome. */
  grupos: { id: string; nome: string | null; total: number; vendas: number; compradoras: number }[];
  /** Quem comprou e não estava em grupo da loja. */
  fora: { total: number; vendas: number };
  /** Os meses que têm venda, do mais novo para o mais antigo. */
  meses: string[];
};

export function ehVendasPorGrupo(corpo: unknown): corpo is VendasPorGrupo {
  const c = corpo as Partial<VendasPorGrupo> | null;
  return typeof c?.mes === "string" && typeof c.vendas === "number" && Array.isArray(c.grupos) && Array.isArray(c.meses)
    && typeof c.fora?.total === "number";
}

/** O mês de agora e os anteriores que têm venda, do mais novo para o mais antigo. O escolhido nunca some da lista. */
export function mesesDaEscolha(agora: string, escolhido: string, comVenda: readonly string[]): string[] {
  return [...new Set([agora, escolhido, ...comVenda.filter((m) => m < agora)])].sort().reverse();
}

/** 0..1, contra o primeiro lugar. Piso de 2%: o grupo que vendeu pouco não some do desenho. */
export function larguraDaBarra(total: number, maior: number): number {
  return maior > 0 ? Math.min(1, Math.max(total / maior, 0.02)) : 0.02;
}
