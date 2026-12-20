import { linhasDeSaida } from "./flow/labels";
import type { FlowNode } from "./flow/types";

export const PERIODOS = [7, 30, 90] as const;
export type Dias = (typeof PERIODOS)[number];

/** `clicaram`: passou pelo bloco e abriu o link do grupo. Ausente enquanto o banco ainda não conta (deploy no meio). */
type NoBloco = { chegaram: number; pararam: number; andando: number; clicaram?: number };

/** Corpo de GET /api/ig/flows/[id]/numeros (a soma sai pronta de `ig_flow_numbers`). */
export type Numeros = {
  dias: Dias;
  chamaram: number;
  terminaram: number;
  /** Não respondeu no prazo. */
  pararam: number;
  andando: number;
  /** Falhou, ou a loja parou (fluxo pausado, conta desligada). */
  interrompidos: number;
  /** Abriu o link do grupo que recebeu no direct. */
  clicaram?: number;
  blocos: Record<string, NoBloco>;
  /** `"<bloco>:<saída>"` → pessoas. */
  saidas: Record<string, number>;
};

export type SaidaContada = { chave: string; rotulo: string; pessoas: number; porcento: number };
export type NumerosDoBloco = NoBloco & { saidas: SaidaContada[] };

/** O dia em que o clique passou a ser gravado: atendimento de antes aparece sem clique mesmo que ela tenha clicado. */
const CLIQUES_DESDE = Date.parse("2026-12-20T00:00:00-03:00");
const DIA_MS = 24 * 60 * 60_000;

/** O período escolhido alcança atendimentos de antes da contagem? (ponytail: some sozinho em 90 dias, aí dá pra apagar) */
export const cliquesIncompletos = (dias: Dias, agoraMs: number) => agoraMs - dias * DIA_MS < CLIQUES_DESDE;

/** Este bloco manda o link do grupo? Só nele faz sentido contar clique. */
export function levaLinkDoGrupo(node: FlowNode): boolean {
  return node.type === "invite" || (node.type === "message" && !!node.buttons?.some((b) => b.action.kind === "group"));
}

/**
 * Saídas que não viram linha: `next` repete o "chegaram", `timeout` é o "não responderam",
 * e o clique vem de `clicaram`, não de uma saída.
 */
const SEM_LINHA = new Set(["next", "timeout", "clicked", "not_clicked"]);

export function numerosDoBloco(node: FlowNode, numeros: Numeros): NumerosDoBloco {
  const b = numeros.blocos[node.id] ?? { chegaram: 0, pararam: 0, andando: 0 };
  const saidas = linhasDeSaida(node)
    .filter((l) => !l.link && !SEM_LINHA.has(l.chave))
    .map(({ chave, rotulo }) => {
      const pessoas = numeros.saidas[`${node.id}:${chave}`] ?? 0;
      return { chave, rotulo, pessoas, porcento: b.chegaram ? Math.round((pessoas / b.chegaram) * 100) : 0 };
    });
  return { ...b, saidas };
}

export function diasValidos(v: string | null): Dias {
  return PERIODOS.find((d) => String(d) === v) ?? 30;
}

const CONTAGENS = ["chamaram", "terminaram", "pararam", "andando", "interrompidos"] as const;
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function numerosValidos(corpo: unknown): corpo is Numeros {
  return objeto(corpo) && CONTAGENS.every((c) => typeof corpo[c] === "number") && objeto(corpo.blocos) && objeto(corpo.saidas);
}
