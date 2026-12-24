/**
 * Regras puras do bloco "Em que pergunta as pessoas pararam" (funil Quiz). A página do quiz manda, uma vez por
 * pergunta em cada visita, um `clique` com o rótulo `pergunta:<n>`.
 */

export const MAXIMO_DE_PERGUNTAS = 12;

export type PerguntaDoQuiz = { n: number; pessoas: number };
/** Corpo de `GET /api/jornada/quiz`. `desde` = começo da janela contada. */
export type RespostaDoQuiz = { desde: string; perguntas: PerguntaDoQuiz[] };

export type LinhaDoQuiz = PerguntaDoQuiz & {
  /** A anterior menos esta, nunca negativo. A primeira não tem anterior: `null`. */
  pararam: number | null;
  /** Largura da barra em %, pela pergunta mais vista. */
  largura: number;
};

export function ehRespostaDoQuiz(v: unknown): v is RespostaDoQuiz {
  const r = v as { desde?: unknown; perguntas?: unknown } | null;
  return (
    typeof r?.desde === "string" && Array.isArray(r.perguntas) &&
    r.perguntas.every((p: Partial<PerguntaDoQuiz> | null) => typeof p?.n === "number" && typeof p.pessoas === "number")
  );
}

export function linhasDoQuiz(perguntas: readonly PerguntaDoQuiz[]): LinhaDoQuiz[] {
  const maior = Math.max(0, ...perguntas.map((p) => p.pessoas));
  return perguntas.map((p, i) => ({
    ...p,
    pararam: i === 0 ? null : Math.max(0, perguntas[i - 1].pessoas - p.pessoas),
    largura: maior > 0 ? (p.pessoas / maior) * 100 : 0,
  }));
}
