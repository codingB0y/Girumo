/**
 * Há vencedor? A loja abre a tela todo dia, então a conta precisa valer em qualquer olhada: razão de verossimilhança
 * com mistura normal (mSPRT), em que a chance de um falso vencedor em ALGUMA olhada fica em até 5%, e não 5% a cada uma.
 * O corte é dividido pelo número de opções contra a publicada. Puro.
 */
export type LadoDoTeste = { pessoas: number; converteram: number };
export type Avaliacao =
  | { estado: "poucas"; faltam: number }
  | { estado: "sem_vencedor" }
  | { estado: "vencedor"; opcao: number };

export const MIN_PESSOAS = 100;
const MIN_CONVERSOES = 10;
const ALFA = 0.05;
/** A diferença que a mistura espera: 20% da taxa. */
const DIFERENCA_ESPERADA = 0.2;

/** ln da razão de verossimilhança entre "as duas taxas diferem" e "são iguais". */
function razao(a: LadoDoTeste, b: LadoDoTeste): number {
  const p = (a.converteram + b.converteram) / (a.pessoas + b.pessoas);
  const v = p * (1 - p) * (1 / a.pessoas + 1 / b.pessoas);
  if (!(v > 0)) return 0;
  const tau2 = (DIFERENCA_ESPERADA * p) ** 2;
  const d = a.converteram / a.pessoas - b.converteram / b.pessoas;
  return 0.5 * Math.log(v / (v + tau2)) + (d * d * tau2) / (2 * v * (v + tau2));
}

export function avaliar(lados: readonly LadoDoTeste[]): Avaliacao {
  const faltam = lados.reduce((soma, l) => soma + Math.max(0, MIN_PESSOAS - l.pessoas), 0);
  if (faltam) return { estado: "poucas", faltam };
  if (lados.reduce((soma, l) => soma + l.converteram, 0) < MIN_CONVERSOES) return { estado: "sem_vencedor" };
  const taxa = (l: LadoDoTeste): number => l.converteram / l.pessoas;
  const melhor = lados.reduce((m, l, i) => (taxa(l) > taxa(lados[m]) ? i : m), 0);
  const corte = Math.log((lados.length - 1) / ALFA);
  const passa = lados.every((l, i) => i === melhor || (taxa(lados[melhor]) > taxa(l) && razao(lados[melhor], l) >= corte));
  return passa ? { estado: "vencedor", opcao: melhor } : { estado: "sem_vencedor" };
}
