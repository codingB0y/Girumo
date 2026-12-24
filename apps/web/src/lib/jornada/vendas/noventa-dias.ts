import "server-only";

import * as antigos from "@/lib/stores/jornada-reprocessar";

import { DEPS_DO_REPROCESSO, DIAS_AUTOMATICOS, percorrer, type DepsDoReprocesso } from "./reprocessar";
import { AvisoDaTarefa, type Tarefa } from "./rodada";

/**
 * Os 90 dias de antes, sozinhos, uma vez por loja: a tarefa do cron que faz o mesmo que o botão do admin, pela fonte
 * `reprocessar` de `journey_sources`. Terminada a volta (`etapa: "fim"`), a loja sai da fila. Doze rodadas seguidas
 * sem sair do lugar (uma hora) param a volta (`parou`); só o botão a retoma.
 *
 * `rodada.ts` importa este arquivo e `reprocessar.ts` importa `rodada.ts`: nada daqui nem de lá é lido na criação da
 * tarefa, só quando ela roda.
 */

const FALHAS_PARA_PARAR = 12;
const PAROU = "Os 90 dias de antes não entraram: uma hora sem sair do lugar. Use o botão para tentar de novo.";

export type DepsDosNoventaDias = {
  pendentes: (lojas: string[]) => Promise<string[]>;
  reprocesso: DepsDoReprocesso;
  agora: () => number;
};

const padrao = (): DepsDosNoventaDias => ({
  pendentes: antigos.lojasComReprocessoPendente,
  reprocesso: DEPS_DO_REPROCESSO,
  agora: () => Date.now(),
});

export function criarTarefaReprocesso(deps?: DepsDosNoventaDias): Tarefa {
  return {
    fonte: "reprocessar",
    // Os prazos das outras já somam os 240 s da rodada: esta é a última e só leva o que sobrar.
    prazoMs: 120_000,
    pendentes: (lojas) => (deps ?? padrao()).pendentes(lojas),
    rodar: async (c) => {
      // Parou entre a leitura das pendentes e a trava: devolver o aviso, senão o fechamento o apagaria.
      if (c.estado.parou === true) return { feitas: 0, aviso: PAROU };
      const d = deps ?? padrao();
      let ultimo = c.estado;
      let andou = false;
      try {
        const r = await percorrer(c.tenantId, {
          estado: c.estado,
          dias: DIAS_AUTOMATICOS,
          automatico: true,
          agora: d.agora,
          acabou: c.acabou,
          avancar: async (novo) => {
            await c.avancar(null, novo);
            ultimo = novo;
            andou = true;
          },
        }, d.reprocesso);
        return { feitas: r.visitas, aviso: null };
      } catch (e) {
        const falhas = andou ? 0 : (typeof c.estado.falhas === "number" ? c.estado.falhas : 0) + 1;
        const parou = falhas >= FALHAS_PARA_PARAR;
        // O erro que importa é o de cima: se a conta não gravar, a próxima rodada conta de novo.
        await c.avancar(null, { ...ultimo, falhas, ...(parou ? { parou: true } : {}) }).catch(() => {});
        if (parou) throw new AvisoDaTarefa(PAROU);
        throw e;
      }
    },
  };
}
