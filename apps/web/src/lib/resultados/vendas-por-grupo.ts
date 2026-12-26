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
