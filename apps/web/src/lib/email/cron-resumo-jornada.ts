import "server-only";

import { resumoDaSemana, type ResumoDaSemana } from "@/lib/jornada/resumo-semanal";
import { relatorioSemGasto } from "@/lib/jornada/relatorio";
import type { Periodo } from "@/lib/resultados/periodo-anuncios";
import { cortesDaJornada, relatorioDaJornada } from "@/lib/stores/jornada-relatorio";

/** O banco já corta cada consulta em 8 s; isto cobre a rede em volta. */
const POR_LOJA_MS = 10_000;
/** Somando as lojas de uma rodada: os avisos que vêm depois no cron não podem esperar o relatório. */
const TOTAL_MS = 40_000;

/** `null` quando passa de `ms`. O pedido ao banco segue sozinho e o resultado é ignorado. */
async function comTeto<T>(trabalho: Promise<T>, ms: number): Promise<T | null> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const estouro = new Promise<null>((resolve) => {
    relogio = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([trabalho, estouro]);
  } finally {
    clearTimeout(relogio);
  }
}

/**
 * Um orçamento de tempo por rodada do cron. A função devolvida monta o resumo de uma loja; `null` (erro, demora ou
 * orçamento gasto) quer dizer "mande o e-mail de sempre".
 */
export function orcamentoDoResumo({ porLojaMs = POR_LOJA_MS, totalMs = TOTAL_MS } = {}) {
  let resta = totalMs;

  return async (tenantId: string, semana: Periodo, veGasto: boolean): Promise<ResumoDaSemana | null> => {
    if (resta <= 0) return null;
    const teto = Math.min(porLojaMs, resta);
    const inicio = performance.now();
    const pedido = { periodo: semana, funil: "todos", credito: "ultimo", compras: "todas" } as const;
    try {
      const lido = await comTeto(
        Promise.all([relatorioDaJornada(tenantId, pedido), cortesDaJornada(tenantId, "origem", pedido)]),
        teto,
      );
      if (!lido) {
        resta -= teto;
        console.error(`[cron] weekly_report: relatório da Jornada de ${tenantId} passou do tempo`);
        return null;
      }
      resta -= performance.now() - inicio;
      const [relatorio, cortes] = lido;
      return resumoDaSemana(veGasto ? relatorio : relatorioSemGasto(relatorio), cortes.linhas);
    } catch (e) {
      resta -= performance.now() - inicio;
      // A mensagem da store é só o nome da função e o código do banco.
      console.error(`[cron] weekly_report: relatório da Jornada de ${tenantId}:`, (e as Error).message);
      return null;
    }
  };
}
