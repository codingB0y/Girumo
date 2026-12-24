/** A faxina das 07:00 UTC: evento 90 dias, visita 400 dias, venda sempre (spec, D20). */

const DIAS_DO_EVENTO = 90;
const DIAS_DA_VISITA = 400;
/** Por tabela e por chamada: cada uma é uma transação, e tem de caber no tempo que o banco dá. */
const LIMITE = 5000;

type Limpar = (diasDoEvento: number, diasDaVisita: number, limite: number) => Promise<Record<string, number>>;

export async function limparTudo(limpar: Limpar, acabou: () => boolean): Promise<Record<string, number>> {
  const total: Record<string, number> = {};
  do {
    const r = await limpar(DIAS_DO_EVENTO, DIAS_DA_VISITA, LIMITE);
    for (const [k, n] of Object.entries(r)) total[k] = (total[k] ?? 0) + n;
    // Nenhuma encheu o teto: acabou, ou outra faxina está no ar e esta não tem o que fazer.
    if (!Object.values(r).some((n) => n >= LIMITE)) break;
  } while (!acabou());
  return total;
}
