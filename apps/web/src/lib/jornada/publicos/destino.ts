import type { Plataforma } from "@/lib/jornada/conversoes/decidir";

import type { Liberada } from "./regra";

/**
 * O que a rodada precisa de cada plataforma. Uma peça por plataforma (`google.ts`, `meta.ts`), e a rodada não sabe
 * mais nada dela: `incluir` recebe a pessoa, e não o hash, porque o caminho pode pedir outra forma do contato.
 */

/** `conexao`: a loja precisa conectar de novo. `espera`: fora do ar ou no limite, nada mais nesta rodada. `recusa`: a conta ou a lista. */
export type FalhaDoDestino = { ok: false; tipo: "conexao" | "espera" | "recusa"; /** Só código, sem dado. */ codigo: string };
export type Acesso = { conta: string };
export type ResultadoDoPedido =
  | { pronto: false }
  /** `recusados`: posições no pedido. `faixa`: o piso, em %, de quantos foram reconhecidos; `null` = não disse. */
  | { pronto: true; valeu: boolean; recusados: number[]; motivo: string | null; faixa: number | null; medida?: Medida };
/** A lista como a plataforma a vê. `reconhecidas`: o piso, ou `null` quando ela não diz ou arredonda demais. */
export type Medida = { enchendo: boolean; pequena: boolean; reconhecidas: number | null };

/** O que só a loja resolve, lá na plataforma: a lista espera, a instrução fica na tela, e não é um erro. */
export const FALTA_DA_LOJA: ReadonlySet<string> = new Set(["meta termos", "meta sem_gerenciador", "meta sem_permissao"]);

/** Métodos, e não campos: a rodada guarda destinos de acessos diferentes na mesma lista. */
export type Destino<A extends Acesso = Acesso> = {
  plataforma: Plataforma;
  /** Abaixo disto a plataforma não usa a lista, e nada é mandado. */
  minimo: number;
  /** Quem continua na lista é mandado de novo depois disto, antes de vencer lá. */
  renovarDepoisDeMs: number;
  /** Pessoas por pedido. */
  lote: number;
  abrir(tenantId: string): Promise<({ ok: true } & A) | FalhaDoDestino>;
  /** Os hashes (`ph:…`, `em:…`) que ficam guardados para poder tirar a pessoa depois. `vao` cabe num pedido; `dela` são todos. */
  hashes(p: Pick<Liberada, "telefones" | "emails">): { vao: string[]; dela: string[] };
  /** `chave` torna o nome único e deixa achar a lista que nasceu numa rodada que morreu antes de gravar. */
  criar(a: A, p: { nome: string; chave: string }): Promise<{ ok: true; lista: string } | FalhaDoDestino>;
  incluir(a: A, lista: string, pessoas: readonly Liberada[]): Promise<{ ok: true; pedido: string } | FalhaDoDestino>;
  /** Um item por saída, na ordem de `audience_removals`. `selados`: o contato cifrado de quem foi esquecida, na mesma ordem. */
  tirar(a: A, lista: string, hashes: readonly (readonly string[])[], selados?: readonly (string | null)[]): Promise<{ ok: true; pedido: string } | FalhaDoDestino>;
  conferir(a: A, pedido: string): Promise<({ ok: true } & ResultadoDoPedido) | FalhaDoDestino>;
  /** `false` só quando a plataforma disse que a lista não existe. */
  existe(a: A, lista: string): Promise<boolean>;
  /** Para a plataforma que não dá o resultado de cada pedido: lida uma vez por dia. `null` = não dá para dizer. */
  medir?(a: A, lista: string): Promise<Medida | "sumiu" | FalhaDoDestino | null>;
  /** Lista apagada lá nasce de novo uma vez, com aviso; na segunda, é desligada. */
  recriaUmaVez?: boolean;
  /** O que a conta pode fazer com a lista; `null` = não sabemos. */
  uso(a: A): Promise<"so_excluir" | "completo" | null>;
};
