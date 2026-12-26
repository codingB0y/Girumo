/**
 * A conta dos 90 dias da política de privacidade (seção 9): "depois do encerramento, apagamos ou anonimizamos em até 90
 * dias". Puro: quem lê o banco é lib/stores/encerramentos.ts.
 */
const DIA_MS = 86_400_000;

export const DIAS_PARA_APAGAR = 90;
/** Quanto antes do prazo a loja entra na lista e o admin é avisado. */
export const DIAS_DE_AVISO = 30;

/** Com a chave ligada, a rotina apaga antes do prazo: sobra tempo para um parceiro que esteja fora do ar. */
export const DIAS_DE_FOLGA = 3;

export type Fase = "no_prazo" | "a_vencer" | "vencida";

export function somarDias(data: Date, dias: number): Date {
  return new Date(data.getTime() + dias * DIA_MS);
}

/** O último instante em que a política ainda está cumprida. */
export function apagarAte(encerradaEm: Date): Date {
  return somarDias(encerradaEm, DIAS_PARA_APAGAR);
}

export function faseDaLoja(encerradaEm: Date, agora: Date): Fase {
  const prazo = apagarAte(encerradaEm);
  if (agora >= prazo) return "vencida";
  return agora >= somarDias(prazo, -DIAS_DE_AVISO) ? "a_vencer" : "no_prazo";
}

/** Quantas semanas cheias a loja está nesta fase: o aviso se repete uma vez por semana. */
export function semanaDaFase(encerradaEm: Date, agora: Date): number {
  const prazo = apagarAte(encerradaEm);
  const inicio = faseDaLoja(encerradaEm, agora) === "vencida" ? prazo : somarDias(prazo, -DIAS_DE_AVISO);
  return Math.floor((agora.getTime() - inicio.getTime()) / (7 * DIA_MS));
}

/** Muda uma vez por semana: é o que faz tocar de novo o aviso que não é do prazo de uma loja. */
export const numeroDaSemana = (agora: Date): number => Math.floor(agora.getTime() / (7 * DIA_MS));

/** Só a loja que o dono encerrou. A suspensa nunca: quem a tirou do ar fomos nós, e ela pode voltar. */
export function podeApagarSemToque(loja: { suspensa: boolean; encerradaEm: Date }, agora: Date): boolean {
  return !loja.suspensa && agora >= somarDias(apagarAte(loja.encerradaEm), -DIAS_DE_FOLGA);
}
