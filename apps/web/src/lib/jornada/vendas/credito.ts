import "server-only";

import { vendasDesde, type PontoDaVenda } from "@/lib/stores/jornada-pedidos";
import { creditarVendas, vendasParaCreditar } from "@/lib/stores/jornada-vendas";

import type { Tarefa } from "./rodada";

/**
 * Tarefa `credito`: as vendas novas ou mudadas e, uma vez por dia, as da última semana, para o contato que chegou
 * depois do pedido. Quando a regra muda, todas, uma vez só. A regra do crédito é só `creditos()`
 * (`lib/jornada/credito.ts`); aqui se escolhe o que calcular.
 */

/** Sobe junto com a regra do crédito, ou com o que ela lê. 2 = conta quem já estava no grupo (V5). 3 = "estava" pela leitura da lista, sem folga de dias. 4 = a visita conta até a hora do pedido, não até o fim do dia (V8). */
export const REGRA = 4;
const LOTE = 100;
const DIA_MS = 24 * 3_600_000;
const SEMANA_MS = 7 * DIA_MS;
/** São Paulo, sem horário de verão desde 2019. */
const FUSO_MS = 3 * 3_600_000;

export type DepsDoCredito = {
  paraCreditar: typeof vendasParaCreditar;
  creditar: typeof creditarVendas;
  vendasDesde: typeof vendasDesde;
};
/**
 * `dia` = o último dia refeito inteiro. `depois` = onde a volta parou, por falta de prazo: a do dia `hoje` ou, com
 * `refazendo`, a de todas as vendas pela regra desse número, que atravessa os dias. `regra` = com qual todas já foram feitas.
 */
type Estado = { dia?: string; hoje?: string; depois?: PontoDaVenda; regra?: number; refazendo?: number };

export function criarTarefaCredito(
  deps: DepsDoCredito = { paraCreditar: vendasParaCreditar, creditar: creditarVendas, vendasDesde },
): Tarefa {
  return {
    fonte: "credito",
    prazoMs: 50_000,
    async rodar(c) {
      let feitas = 0;
      while (!c.acabou()) {
        const ids = await deps.paraCreditar(c.tenantId, LOTE);
        if (ids.length === 0) break;
        const gravadas = await deps.creditar(c.tenantId, ids);
        feitas += gravadas;
        // Mudaram durante a conta: continuam na fila, e a próxima rodada tenta.
        if (gravadas === 0) break;
      }

      const estado = c.estado as Estado;
      const hoje = new Date(c.agora.getTime() - FUSO_MS).toISOString().slice(0, 10);
      const todas = estado.regra !== REGRA;
      if (estado.dia === hoje && !todas) return { feitas, aviso: null };
      const desde = todas ? new Date(0) : new Date(c.agora.getTime() - SEMANA_MS);
      const continua = todas ? estado.refazendo === REGRA : estado.hoje === hoje;
      let depois = continua ? (estado.depois ?? null) : null;
      while (!c.acabou()) {
        const vendas = await deps.vendasDesde(c.tenantId, desde, depois, LOTE);
        if (vendas.length > 0) feitas += await deps.creditar(c.tenantId, vendas.map((v) => v.id));
        if (vendas.length < LOTE) {
          await c.avancar(c.cursor, { dia: hoje, regra: REGRA });
          break;
        }
        depois = vendas[vendas.length - 1];
        await c.avancar(c.cursor, { dia: estado.dia, regra: estado.regra, ...(todas ? { refazendo: REGRA } : { hoje }), depois });
      }
      return { feitas, aviso: null };
    },
  };
}
