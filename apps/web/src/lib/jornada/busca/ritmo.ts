import { dataValida, somarDias } from "@/lib/resultados/periodo-anuncios";

/**
 * Que dias ler da busca de graça. Na primeira vez, de ontem para trás; depois, os últimos 5 dias de novo (o Google fecha o
 * dia com atraso), o que faltou desde a parada e o resto do histórico. Puro: quem lê e grava é a tarefa.
 */

const RELEITURA = 5;
/** Dentro dos 16 meses que a faxina guarda. */
const HISTORICO = 480;

/** O `state` da fonte. `ultimo`: até onde os dias já foram lidos fechados. Vale para uma propriedade: trocou, começa do zero. */
export type EstadoDaBusca = { propriedade: string; ultimo: string; historico: string; alvo: string };
export type DiaDaBusca = { dia: string; /** O que guardar depois de gravar o dia. */ depois: EstadoDaBusca };

const dia = (v: unknown): string | null => (typeof v === "string" && dataValida(v) ? v : null);
const maior = (a: string, b: string) => (a > b ? a : b);
const menor = (a: string, b: string) => (a < b ? a : b);

function lerEstado(guardado: unknown, propriedade: string): EstadoDaBusca | null {
  const g = (typeof guardado === "object" && guardado !== null ? guardado : {}) as Record<string, unknown>;
  const ultimo = dia(g.ultimo);
  const historico = dia(g.historico);
  const alvo = dia(g.alvo);
  return g.propriedade === propriedade && ultimo && historico && alvo ? { propriedade, ultimo, historico, alvo } : null;
}

/** Na ordem de ler. Parar depois de qualquer dia e recomeçar do `depois` dele não pula dia. */
export function diasDaBusca(guardado: unknown, propriedade: string, hoje: string): DiaDaBusca[] {
  const ontem = somarDias(hoje, -1);
  // O Google fecha o dia com 2 a 3 de atraso: daqui para a frente ele ainda pode vir vazio, e não conta como lido.
  const fechado = somarDias(hoje, -RELEITURA);
  const dias: DiaDaBusca[] = [];
  let e = lerEstado(guardado, propriedade);
  let proximo: string;
  if (e) {
    for (let d = maior(e.alvo, menor(fechado, somarDias(e.ultimo, 1))); d <= ontem; d = somarDias(d, 1)) {
      e = { ...e, ultimo: maior(e.ultimo, menor(d, fechado)) };
      dias.push({ dia: d, depois: e });
    }
    proximo = somarDias(e.historico, -1);
  } else {
    e = { propriedade, ultimo: fechado, historico: hoje, alvo: somarDias(hoje, -HISTORICO) };
    proximo = ontem;
  }
  for (let d = proximo; d >= e.alvo; d = somarDias(d, -1)) {
    e = { ...e, historico: d };
    dias.push({ dia: d, depois: e });
  }
  return dias;
}
