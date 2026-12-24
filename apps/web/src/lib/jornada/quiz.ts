/**
 * Regras puras do bloco "Em que pergunta as pessoas pararam" (funil Quiz). A página do quiz manda, uma vez por
 * pergunta em cada visita, um `clique` com o rótulo `pergunta:<n>`; quem passa por uma pergunta que a regra dela
 * esconde manda `pulou:<n>`.
 */

export const MAXIMO_DE_PERGUNTAS = 12;

/** `puladas`: visitas em que a regra da pergunta a escondeu; só vem quando há alguma. */
export type PerguntaDoQuiz = { n: number; pessoas: number; puladas?: number };
/** Corpo de `GET /api/jornada/quiz`. `desde` = começo da janela contada. */
export type RespostaDoQuiz = { desde: string; perguntas: PerguntaDoQuiz[] };

export type LinhaDoQuiz = PerguntaDoQuiz & {
  /** Quem chegou na anterior menos quem chegou nesta (respondendo ou pulando), nunca negativo. A primeira: `null`. */
  pararam: number | null;
  /** Largura da barra em %, pela pergunta mais vista. */
  largura: number;
};

export function ehRespostaDoQuiz(v: unknown): v is RespostaDoQuiz {
  const r = v as { desde?: unknown; perguntas?: unknown } | null;
  return (
    typeof r?.desde === "string" && Array.isArray(r.perguntas) &&
    r.perguntas.every((p: Partial<PerguntaDoQuiz> | null) =>
      typeof p?.n === "number" && typeof p.pessoas === "number" && (p.puladas === undefined || typeof p.puladas === "number"))
  );
}

export function linhasDoQuiz(perguntas: readonly PerguntaDoQuiz[]): LinhaDoQuiz[] {
  const maior = Math.max(0, ...perguntas.map((p) => p.pessoas));
  const chegaram = (p: PerguntaDoQuiz) => p.pessoas + (p.puladas ?? 0);
  return perguntas.map((p, i) => ({
    ...p,
    pararam: i === 0 ? null : Math.max(0, chegaram(perguntas[i - 1]) - chegaram(p)),
    largura: maior > 0 ? (p.pessoas / maior) * 100 : 0,
  }));
}
