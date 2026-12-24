import { dataValida, somarDias } from "@/lib/resultados/periodo-anuncios";

/**
 * Que dias ler em cada rodada. O Google corrige o gasto para trás: a última semana em toda rodada, os últimos 30 dias uma
 * vez por dia e, na primeira vez, 90 dias. Dias `YYYY-MM-DD` de São Paulo. Puro: quem lê e grava é a tarefa.
 */

const FATIA = 7;
const RELEITURA = 30;
const HISTORICO = 90;
/** Quanto recuperar depois de uma parada: dia pulado contaria como lido sem gasto. O relatório alcança 400 dias. */
const PARADA = 400;

/** O `state` da fonte. Vale para uma conta: trocou, começa do zero. */
export type EstadoDoGasto = {
  conta: string | null;
  /** O dia mais novo já lido. */
  ultimo: string | null;
  /** O dia mais velho já lido. */
  historico: string | null;
  /** Até onde o histórico vai. Fixado na primeira leitura: contado de hoje, fugiria um dia por dia. */
  alvo: string | null;
  /** O dia em que os 30 dias foram relidos pela última vez. */
  trinta: string | null;
};
export type Fatia = { de: string; ate: string; /** O que guardar depois de gravar a fatia. */ depois: EstadoDoGasto };

const dia = (v: unknown): string | null => (typeof v === "string" && dataValida(v) ? v : null);

export function lerEstado(guardado: Record<string, unknown>, conta: string): EstadoDoGasto {
  const ultimo = dia(guardado.ultimo);
  const historico = dia(guardado.historico);
  const alvo = dia(guardado.alvo);
  if (guardado.conta !== conta || !ultimo || !historico || !alvo) {
    return { conta, ultimo: null, historico: null, alvo: null, trinta: null };
  }
  return { conta, ultimo, historico, alvo, trinta: dia(guardado.trinta) };
}

const maior = (a: string, b: string) => (a > b ? a : b);
const menor = (a: string, b: string) => (a < b ? a : b);

/** Na ordem de rodar. Parar depois de qualquer uma e recomeçar do `depois` dela não pula dia. */
export function fatias(estado: EstadoDoGasto, hoje: string): Fatia[] {
  const feitas: Fatia[] = [];
  let e = estado;
  const ler = (de: string, ate: string, muda: Partial<EstadoDoGasto>) => {
    e = { ...e, ...muda };
    feitas.push({ de, ate, depois: e });
  };

  const semana = somarDias(hoje, 1 - FATIA);
  if (!e.ultimo) {
    // `trinta` já é hoje: o que falta dos 30 dias o histórico lê em seguida.
    ler(semana, hoje, { ultimo: hoje, historico: semana, alvo: somarDias(hoje, 1 - HISTORICO), trinta: hoje });
  } else {
    const parado = e.ultimo < somarDias(hoje, -FATIA);
    let de = parado ? maior(e.ultimo, somarDias(hoje, 1 - PARADA)) : semana;
    for (; de <= hoje; de = somarDias(de, FATIA)) {
      const ate = menor(somarDias(de, FATIA - 1), hoje);
      ler(de, ate, { ultimo: ate });
    }
  }

  while (e.historico && e.alvo && e.historico > e.alvo) {
    const de = maior(somarDias(e.historico, -FATIA), e.alvo);
    ler(de, somarDias(e.historico, -1), { historico: de });
  }

  if (e.trinta !== hoje) {
    const fim = somarDias(hoje, -FATIA);
    for (let de = somarDias(hoje, 1 - RELEITURA); de <= fim; de = somarDias(de, FATIA)) {
      const ate = menor(somarDias(de, FATIA - 1), fim);
      ler(de, ate, ate === fim ? { trinta: hoje } : {});
    }
  }
  return feitas;
}

/** O Google só mostra cliques de até 90 dias, contando hoje. */
const JANELA_DE_CLIQUES = 90;

/** Todo dia de `de` a `ate` já foi lido por inteiro. Hoje nunca entra: ainda está acontecendo. */
export type CliquesLidos = { de: string; ate: string };
export type DiaDeCliques = {
  dia: string;
  /** Para trás do que já foi lido: pode ficar para depois do resto. */
  historico: boolean;
  /** O que guardar depois de gravar o dia. */
  depois: CliquesLidos;
};

/**
 * Um dia por consulta. Primeiro para a frente, do que falta até hoje (ontem e hoje voltam sempre); depois o histórico,
 * para trás. Parar depois de qualquer dia e recomeçar do `depois` dele não pula dia.
 */
export function diasDeCliques(guardado: unknown, hoje: string): DiaDeCliques[] {
  const maisVelho = somarDias(hoje, 1 - JANELA_DE_CLIQUES);
  const ontem = somarDias(hoje, -1);
  const g = (typeof guardado === "object" && guardado !== null ? guardado : {}) as Record<string, unknown>;
  const de = dia(g.de);
  const ate = dia(g.ate);
  let lidos: CliquesLidos | null = de && ate ? { de, ate } : null;
  const proximo = lidos ? menor(somarDias(lidos.ate, 1), ontem) : ontem;
  // O que venceu entre o lido e a janela não volta: a faixa recomeça no dia mais velho que ainda existe.
  if (lidos && proximo < maisVelho) lidos = null;

  const feitos: DiaDeCliques[] = [];
  for (let d = maior(proximo, maisVelho); d <= hoje; d = somarDias(d, 1)) {
    if (d < hoje) lidos = lidos ? { de: lidos.de, ate: maior(lidos.ate, d) } : { de: d, ate: d };
    feitos.push({ dia: d, historico: false, depois: lidos! });
  }
  while (lidos && lidos.de > maisVelho) {
    lidos = { de: somarDias(lidos.de, -1), ate: lidos.ate };
    feitos.push({ dia: lidos.de, historico: true, depois: lidos });
  }
  return feitos;
}

const ENTRE_RODADAS_MS = 6 * 60 * 60_000;

/**
 * `executarRodada` gira a lista de 5 em 5 min, o que de 6 em 6 h dá 72 casas: com 2, 3, 4, 6… lojas a primeira seria
 * sempre a mesma. Mais uma casa por rodada (73, primo) faz todas passarem pela frente.
 */
export function girar(lojas: string[], agora: number): string[] {
  const i = lojas.length > 0 ? Math.floor(agora / ENTRE_RODADAS_MS) % lojas.length : 0;
  return [...lojas.slice(i), ...lojas.slice(0, i)];
}
