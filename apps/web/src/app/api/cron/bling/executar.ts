import { DETALHES_MS, type Parada, type Resultado } from "@/lib/bling/sincronizar";

/**
 * As lojas de uma execução do cron do Bling (spec §3 "Varredura, histórico e drenagem"): em
 * sequência (a da vez, quem ficou para trás, o resto em rodízio), cada uma com uma fatia do
 * orçamento e uma parte igual do tempo que sobra para o detalhe da Jornada; depois, se sobrar tempo, o e-mail de reconectar que não saiu. Fora do `route.ts`
 * porque rota do Next só exporta handler e config: aqui o teste troca o motor e o relógio.
 */

/** O `maxDuration` da rota: cada loja recebe a vida que resta à função (o motor não começa chamada com efeito que não cabe nela). */
const VIDA_DA_FUNCAO_MS = 300_000;
/** 30 s abaixo da vida da função: a última loja termina e a rota ainda responde. */
const ORCAMENTO_DA_EXECUCAO_MS = VIDA_DA_FUNCAO_MS - 30_000;
const FATIA_DA_LOJA_MS = 60_000;
/** O histórico de 90 dias anda 3 páginas por execução: pede mais tempo que a varredura. */
const FATIA_COM_HISTORICO_MS = 150_000;
/** A loja para 5 s antes do fim do orçamento: dá para soltar a trava e a rota responder. */
const FOLGA_DA_LOJA_MS = 5_000;
/** Menos que isso não vale abrir outra loja (trava, token, situações), nem reenviar e-mail: fica para daqui a 5 min. */
const MINIMO_PARA_COMECAR_MS = 10_000;
const CADENCIA_MS = 5 * 60_000;
/** Varrida da execução passada para cá (com folga para o cron que atrasa). Quem ficou de fora dela tem mais que 330 s. */
const EM_DIA_MS = CADENCIA_MS + 15_000;
/**
 * O detalhe da Jornada é o último passo de cada loja, e com a fila cheia usa todo o tempo que lhe derem: sem conta, 14
 * lojas gastavam a execução e as últimas ficavam sempre sem. O fim da execução fica fora da divisão (o motor não começa o
 * detalhe com menos de 30 s de orçamento, e a loja para 5 s antes), e cada loja que falta guarda o do trabalho normal.
 */
const FORA_DO_DETALHE_MS = 35_000;
const TRABALHO_DA_LOJA_MS = 3_000;
/** Com menos que isto a leitura mal começa: melhor dar a menos lojas, e o rodízio troca quais. */
const DETALHE_MINIMO_MS = 8_000;

/** `varridaEm`: ausente ou nula = nunca. */
export type LojaParaSincronizar = { tenantId: string; historicoPendente: boolean; varridaEm?: string | null };

export type MotorDoCron = {
  agora: () => number;
  listar: (agora: Date) => Promise<LojaParaSincronizar[]>;
  /** Nunca lança (contrato de `sincronizarLoja`): a falha de uma loja não para as outras. */
  sincronizar: (tenantId: string, gatilho: "cron", orcamentoMs: number, vidaMs: number, detalhesMs: number) => Promise<Resultado>;
  /** Lojas em "reconectar" cujo e-mail não saiu (o alerta voltou para nulo). */
  listarSemAlerta: () => Promise<string[]>;
  /** Nunca lança (contrato de `avisarReconectar`). */
  avisarReconectar: (tenantId: string) => Promise<void>;
};

/** Só contagens: a resposta do cron não leva id de loja (o id vai para o log). */
export type ResumoDoCron = {
  lojas: number;
  adiadas: number;
  processados: number;
  falhas: number;
  paradas: Partial<Record<Parada, number>>;
};

type Fila = { ordem: LojaParaSincronizar[]; comDetalhe: Set<string>; daVez: string | null };

/**
 * A ordem das lojas e quais leem detalhe nesta execução. Tudo sai do relógio e do id da loja, e não da ordem do banco: nela
 * a última seria quase sempre a mesma, e é a que fica sem tempo.
 * - quando o tempo não dá para todas, um bloco lê por vez, e o bloco seguinte lê na próxima;
 * - uma loja, a da vez, abre a execução: por mais cheias que estejam as outras, em N execuções cada uma foi a primeira;
 * - depois dela, quem ficou para trás, na ordem da lista (há mais tempo sem varrer primeiro).
 */
function montarFila(lojas: LojaParaSincronizar[], agora: number): Fila {
  const execucao = Math.floor(agora / CADENCIA_MS);
  const n = lojas.length;
  const porId = [...lojas].sort((a, b) => (a.tenantId < b.tenantId ? -1 : 1));
  const livre = ORCAMENTO_DA_EXECUCAO_MS - FORA_DO_DETALHE_MS - n * TRABALHO_DA_LOJA_MS;
  // Menos uma: a da vez pode não ser do bloco, e a última dele ficaria sempre sem.
  const bloco = Math.min(n, Math.max(0, Math.floor(livre / DETALHE_MINIMO_MS) - 1));
  const inicio = n === 0 ? 0 : (execucao * (bloco < n ? bloco : 1)) % n;
  const giradas = [...porId.slice(inicio), ...porId.slice(0, inicio)];
  const comDetalhe = new Set(giradas.slice(0, bloco).map((l) => l.tenantId));
  // A que nunca foi varrida já vem na frente pela lista.
  const daVez = porId.find((l, i) => i === execucao % n && l.varridaEm != null) ?? null;
  if (daVez) comDetalhe.add(daVez.tenantId);
  const emDia = (l: LojaParaSincronizar) => l.varridaEm != null && agora - Date.parse(l.varridaEm) < EM_DIA_MS;
  const resto = [...lojas.filter((l) => !emDia(l)), ...giradas.filter(emDia)].filter((l) => l !== daVez);
  return { ordem: daVez ? [daVez, ...resto] : resto, comDetalhe, daVez: daVez?.tenantId ?? null };
}

/** A parte desta loja no tempo do detalhe. O que uma não usa passa às seguintes. */
function tempoDoDetalhe({ ordem, comDetalhe, daVez }: Fila, posicao: number, restante: number): number {
  const { tenantId } = ordem[posicao];
  if (!comDetalhe.has(tenantId)) return 0;
  const faltam = ordem.slice(posicao);
  const livre = restante - FORA_DO_DETALHE_MS - faltam.length * TRABALHO_DA_LOJA_MS;
  if (livre < DETALHE_MINIMO_MS) return tenantId === daVez ? DETALHE_MINIMO_MS : 0;
  const parte = livre / faltam.filter((l) => comDetalhe.has(l.tenantId)).length;
  return Math.floor(Math.min(Math.max(parte, DETALHE_MINIMO_MS), DETALHES_MS));
}

export async function executarCron(motor: MotorDoCron): Promise<ResumoDoCron> {
  const inicio = motor.agora();
  const fim = inicio + ORCAMENTO_DA_EXECUCAO_MS;
  const fila = montarFila(await motor.listar(new Date(inicio)), inicio);
  const lojas = fila.ordem;
  let resumo: ResumoDoCron = { lojas: 0, adiadas: 0, processados: 0, falhas: 0, paradas: {} };
  for (const loja of lojas) {
    const agora = motor.agora();
    const restante = fim - agora;
    if (restante < MINIMO_PARA_COMECAR_MS) break;
    const fatia = loja.historicoPendente ? FATIA_COM_HISTORICO_MS : FATIA_DA_LOJA_MS;
    const vida = inicio + VIDA_DA_FUNCAO_MS - agora;
    // A loja que falhou já escreveu a linha dela (`sincronizarLoja`), com o id: aqui só soma.
    const resultado = await motor.sincronizar(loja.tenantId, "cron", Math.min(restante - FOLGA_DA_LOJA_MS, fatia), vida, tempoDoDetalhe(fila, resumo.lojas, restante));
    resumo = somar(resumo, resultado);
  }
  const adiadas = lojas.length - resumo.lojas;
  // Toda execução adiando loja = o cron não dá mais conta das lojas conectadas.
  if (adiadas > 0) console.warn(`[bling/cron] ${adiadas} loja(s) ficaram para a próxima execução`);
  await reenviarAlertas(motor, fim);
  return { ...resumo, adiadas };
}

/** O e-mail de reconectar que não saiu volta aqui, se sobrar tempo: a dona precisa saber que as vendas pararam. */
async function reenviarAlertas(motor: MotorDoCron, fim: number): Promise<void> {
  if (fim - motor.agora() < MINIMO_PARA_COMECAR_MS) return;
  try {
    for (const tenantId of await motor.listarSemAlerta()) {
      if (fim - motor.agora() < MINIMO_PARA_COMECAR_MS) return;
      await motor.avisarReconectar(tenantId);
    }
  } catch (e) {
    // Só a lista lança: as lojas já rodaram, e o resumo delas ainda sai.
    console.error(`[bling/cron] e-mails de reconectar: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function somar(resumo: ResumoDoCron, r: Resultado): ResumoDoCron {
  return {
    ...resumo,
    lojas: resumo.lojas + 1,
    processados: resumo.processados + r.processados,
    falhas: resumo.falhas + r.falhas,
    paradas: r.parou ? { ...resumo.paradas, [r.parou]: (resumo.paradas[r.parou] ?? 0) + 1 } : resumo.paradas,
  };
}
