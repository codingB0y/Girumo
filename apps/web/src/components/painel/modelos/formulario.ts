import type { CampanhaDoPainel } from "@/lib/bio/painel-api";
import type { RespostaDoEditor } from "@/lib/modelos/painel-api";
import type { Conteudo, ProdutoNaPagina } from "@/lib/modelos/tipos";

/** Como o produto vem de `GET /api/site/produtos` (M7). */
export type ProdutoDoEditor = ProdutoNaPagina & { ativo?: boolean };

/** O que os campos leem e fazem, além do próprio valor. */
export type Formulario = {
  modeloId: string;
  campanhas: readonly CampanhaDoPainel[];
  chats: RespostaDoEditor["chats"];
  paginas: RespostaDoEditor["paginas"];
  /** `null` enquanto carrega. */
  produtos: readonly ProdutoDoEditor[] | null;
  /** Caminho do campo → mensagem. */
  erros: ReadonlyMap<string, string>;
  /** `chave` = caminho do campo digitado; `null` = mudança de estrutura (ver `registrar`). */
  aplicar: (muda: (c: Conteudo) => Conteudo, chave: string | null) => void;
};

/** Os que dá para escolher: ativos e visíveis na vitrine. */
export const produtosVisiveis = (produtos: readonly ProdutoDoEditor[] | null): ProdutoDoEditor[] =>
  (produtos ?? []).filter((p) => p.ativo !== false && p.vitrine.visivel);

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
export const ENTRADA = `min-h-11 w-full rounded-lg border border-line-200 bg-paper-0 px-3 py-2 text-15 text-volt-950 aria-[invalid=true]:bg-danger-700/5 ${FOCO}`;
export const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-3 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;

/** Leva o foco a `id` depois que o React redesenhar (o botão focado pode ter saído ou mudado de lugar). */
export function focarDepois(id: string): void {
  requestAnimationFrame(() => document.getElementById(id)?.focus());
}
