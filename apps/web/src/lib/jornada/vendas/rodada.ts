import { criarTarefaBling } from "./bling";
import { criarTarefaConversoes } from "./conversoes";
import { criarTarefaCredito } from "./credito";
import { criarTarefaReprocesso } from "./noventa-dias";
import { criarTarefaVendas } from "./manuais";
import { criarTarefaYampi } from "./yampi";

/**
 * Uma rodada do cron da Jornada: cada tarefa em cada loja ligada, com trava, cursor e prazo próprios. Uma que falha não
 * segura as outras. Banco e relógio vêm de `deps`.
 */

/** A agenda diária da mesma rota (`vercel.json`): nela, só a faxina roda. */
export const AGENDA_DA_FAXINA = "0 7 * * *";
/** Nenhuma tarefa começa depois disto: sobra 1 min dos 300 s da rota para a que está no meio terminar. */
const PRAZO_DA_RODADA_MS = 240_000;
const CADENCIA_MS = 5 * 60_000;
/** Menos que isto não dá para ler o banco e fazer uma chamada. */
const PARTE_MINIMA_MS = 3_000;

/** A linha de `journey_sources` na mão desta rodada. `trava` é o que prova que ainda é ela. */
export type FonteAberta = {
  tenantId: string;
  fonte: string;
  trava: string;
  cursor: string | null;
  estado: Record<string, unknown>;
};
export type FimDaTarefa = { ok: boolean; aviso: string | null; feitas: number };

export type ContextoDaTarefa = {
  tenantId: string;
  /** O começo da rodada. */
  agora: Date;
  cursor: string | null;
  estado: Record<string, unknown>;
  /** O prazo passou: a tarefa grava o que tem e devolve. */
  acabou: () => boolean;
  /** Só depois de gravar o que o cursor cobre. `estado` troca o objeto inteiro. Lança se outra rodada tomou a trava. */
  avancar: (cursor: string | null, estado?: Record<string, unknown>) => Promise<void>;
};
/** `aviso` vai para `journey_sources.last_error`, que a loja lê: texto fixo, nunca dado de pessoa. */
export type ResultadoDaTarefa = { feitas: number; aviso: string | null };
export type Tarefa = {
  /** O `source` em `journey_sources`. */
  fonte: string;
  /** Somando todas as lojas da rodada. */
  prazoMs: number;
  /** Fala com serviço de fora: cada loja leva uma parte igual do que sobra, e a de fila cheia não gasta a vez das outras. */
  repartir?: boolean;
  /** Uma pergunta por rodada: das lojas, as que têm o que fazer. Só elas são abertas. */
  pendentes?: (lojas: string[]) => Promise<string[]>;
  rodar: (c: ContextoDaTarefa) => Promise<ResultadoDaTarefa>;
};

export type DepsDaRodada = {
  agora: () => number;
  /** Só as lojas com a Jornada ligada. */
  lojas: () => Promise<string[]>;
  /** `null` = outra rodada está com ela. */
  abrir: (tenantId: string, fonte: string) => Promise<FonteAberta | null>;
  avancar: (f: FonteAberta, cursor: string | null, estado: Record<string, unknown>) => Promise<void>;
  fechar: (f: FonteAberta, fim: FimDaTarefa) => Promise<void>;
  limpar: (acabou: () => boolean) => Promise<Record<string, number>>;
};
export type ResumoDaRodada = {
  lojas: number;
  feitas: Record<string, number>;
  limpos: Record<string, number> | null;
  erros: number;
};

/** Um erro cujo texto pode ir para `journey_sources.last_error`. Só texto fixo, nunca dado de pessoa. */
export class AvisoDaTarefa extends Error {}

/** As stores da Jornada só lançam `lugar: código`. Qualquer outra mensagem pode trazer dado de pessoa, e não passa. */
export function motivoSemDado(e: unknown): string {
  if (e instanceof AvisoDaTarefa) return e.message;
  const mensagem = e instanceof Error ? e.message : "";
  return /^[a-z_]{1,60}: (?:[A-Z0-9]{5}|PGRST\d{3}|sem código|trava perdida)$/.test(mensagem) ? mensagem : "erro inesperado";
}

/** A loja que vem primeiro muda a cada rodada: a grande não deixa as outras sempre sem prazo. */
function emRodizio(lojas: string[], agora: number): string[] {
  const i = lojas.length > 0 ? Math.floor(agora / CADENCIA_MS) % lojas.length : 0;
  return [...lojas.slice(i), ...lojas.slice(0, i)];
}

async function rodarNaLoja(deps: DepsDaRodada, t: Tarefa, tenantId: string, agora: Date, acabou: () => boolean): Promise<number> {
  const aberta = await deps.abrir(tenantId, t.fonte);
  if (!aberta) return 0;
  let estado = aberta.estado;
  try {
    const r = await t.rodar({
      tenantId,
      agora,
      cursor: aberta.cursor,
      estado,
      acabou,
      avancar: async (cursor, novo = estado) => {
        await deps.avancar(aberta, cursor, novo);
        estado = novo;
      },
    });
    await deps.fechar({ ...aberta, estado }, { ok: true, ...r });
    return r.feitas;
  } catch (e) {
    // Sem fechar, a trava vence sozinha; o erro que importa é o da tarefa.
    await deps.fechar({ ...aberta, estado }, { ok: false, aviso: motivoSemDado(e), feitas: 0 }).catch(() => {});
    throw e;
  }
}

export async function executarRodada(deps: DepsDaRodada, tarefas: readonly Tarefa[], agenda: string | null): Promise<ResumoDaRodada> {
  const resumo: ResumoDaRodada = { lojas: 0, feitas: {}, limpos: null, erros: 0 };
  const inicio = deps.agora();
  const fim = inicio + PRAZO_DA_RODADA_MS;
  if (agenda === AGENDA_DA_FAXINA) {
    try {
      resumo.limpos = await deps.limpar(() => deps.agora() >= fim);
    } catch (e) {
      resumo.erros += 1;
      console.error(`[jornada/cron] faxina: ${motivoSemDado(e)}`);
    }
    return resumo;
  }

  const lojas = emRodizio(await deps.lojas(), inicio);
  resumo.lojas = lojas.length;
  for (const t of tarefas) {
    const ate = Math.min(deps.agora() + t.prazoMs, fim);
    let daTarefa = lojas;
    if (t.pendentes) {
      if (lojas.length === 0 || deps.agora() >= ate) continue;
      try {
        const pendentes = new Set(await t.pendentes(lojas));
        daTarefa = lojas.filter((l) => pendentes.has(l));
      } catch (e) {
        resumo.erros += 1;
        console.error(`[jornada/cron] ${t.fonte}: ${motivoSemDado(e)}`);
        continue;
      }
    }
    for (const [i, tenantId] of daTarefa.entries()) {
      const agora = deps.agora();
      if (agora >= ate) break;
      const ateLoja = t.repartir ? agora + Math.max((ate - agora) / (daTarefa.length - i), PARTE_MINIMA_MS) : ate;
      const acabou = () => deps.agora() >= Math.min(ateLoja, ate);
      try {
        const feitas = await rodarNaLoja(deps, t, tenantId, new Date(inicio), acabou);
        resumo.feitas[t.fonte] = (resumo.feitas[t.fonte] ?? 0) + feitas;
      } catch (e) {
        resumo.erros += 1;
        console.error(`[jornada/cron] ${t.fonte} loja ${tenantId}: ${motivoSemDado(e)}`);
      }
    }
  }
  return resumo;
}

/**
 * Na ordem em que rodam; `credito` depois das vendas, para pegar o que elas acabaram de gravar, e `conversoes` depois
 * dele, com a origem pronta. Tarefa nova: um arquivo que devolve uma `Tarefa` e uma linha aqui. A soma dos prazos cabe
 * em `PRAZO_DA_RODADA_MS`: quem chega diminui os outros. A exceção é `reprocessar`, a última: as outras já somam os
 * 240 s, e ela só leva o que sobrar da rodada (o prazo da rodada a segura).
 */
export const TAREFAS: readonly Tarefa[] = [
  criarTarefaBling(), criarTarefaYampi(), criarTarefaVendas(), criarTarefaCredito(), criarTarefaConversoes(), criarTarefaReprocesso(),
];
