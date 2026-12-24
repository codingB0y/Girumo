import type { Plataforma } from "@/lib/jornada/conversoes/decidir";

import type { Liberada } from "./regra";

/**
 * O que a rodada precisa de cada plataforma. Uma peça por plataforma (`google.ts`; a da Meta é do C4), e a rodada não sabe
 * mais nada dela: `incluir` recebe a pessoa, e não o hash, porque o caminho pode pedir outra forma do contato.
 */

/** `conexao`: a loja precisa conectar de novo. `espera`: fora do ar ou no limite, nada mais nesta rodada. `recusa`: a conta ou a lista. */
export type FalhaDoDestino = { ok: false; tipo: "conexao" | "espera" | "recusa"; /** Só código, sem dado. */ codigo: string };
export type Acesso = { conta: string };
export type ResultadoDoPedido =
  | { pronto: false }
  /** `recusados`: posições no pedido. `faixa`: o piso, em %, de quantos foram reconhecidos; `null` = não disse. */
  | { pronto: true; valeu: boolean; recusados: number[]; motivo: string | null; faixa: number | null };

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
  incluir(a: A, lista: string, pessoas: readonly Liberada[]): Promise<{ ok: true; pedido: string | null } | FalhaDoDestino>;
  /** Um item por saída, na ordem de `audience_removals`. */
  tirar(a: A, lista: string, hashes: readonly (readonly string[])[]): Promise<{ ok: true; pedido: string | null } | FalhaDoDestino>;
  conferir(a: A, pedido: string): Promise<({ ok: true } & ResultadoDoPedido) | FalhaDoDestino>;
  /** `false` só quando a plataforma disse que a lista não existe. */
  existe(a: A, lista: string): Promise<boolean>;
  /** O que a conta pode fazer com a lista; `null` = não sabemos. */
  uso(a: A): Promise<"so_excluir" | "completo" | null>;
};
