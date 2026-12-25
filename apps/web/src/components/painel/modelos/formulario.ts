import type { CampanhaDoPainel } from "@/lib/bio/painel-api";
import { agruparPorProduto, fotosDaPagina } from "@/lib/modelos/catalogo/produtos";
import { produtosPorSlug, type DadosDosAvisos } from "@/lib/modelos/avisos";
import type { RespostaDoEditor } from "@/lib/modelos/painel-api";
import type { Conteudo, ProdutoNaPagina } from "@/lib/modelos/tipos";
import { rotulosDasVariacoes } from "@/lib/produtos/tela";

/** Como o produto vem de `GET /api/site/produtos` (M7). */
export type ProdutoDoEditor = ProdutoNaPagina & { ativo?: boolean; temLink?: boolean };

/** O que os campos leem e fazem, além do próprio valor. */
export type Formulario = {
  modeloId: string;
  /** O rascunho inteiro, para o campo que aponta para outro (`resposta`). */
  conteudo: Conteudo;
  campanhas: readonly CampanhaDoPainel[];
  chats: RespostaDoEditor["chats"];
  paginas: RespostaDoEditor["paginas"];
  /** Os artigos no ar, para o `link` que só aponta para artigo. */
  artigos?: readonly { caminho: string; titulo: string }[];
  /** `null` enquanto carrega. */
  produtos: readonly ProdutoDoEditor[] | null;
  /** O pedido dos produtos falhou: a lista vazia não quer dizer catálogo vazio. */
  produtosFalharam: boolean;
  recarregarProdutos: () => void;
  /** Caminho do campo → mensagem. */
  erros: ReadonlyMap<string, string>;
  /** De `dadosDosAvisos`. */
  avisos: DadosDosAvisos;
  /** `chave` = caminho do campo digitado; `null` = mudança de estrutura (ver `registrar`). */
  aplicar: (muda: (c: Conteudo) => Conteudo, chave: string | null) => void;
};

/**
 * A resposta de `GET /api/site/produtos`, só com o que a página usa (custo não fica no navegador).
 * 404 = rota desligada, lista vazia. `null` = o pedido falhou.
 */
export function lerRespostaDosProdutos(status: number, corpo: unknown): ProdutoDoEditor[] | null {
  if (status === 404) return [];
  const lista = (corpo as { produtos?: unknown } | null)?.produtos;
  if (status !== 200 || !Array.isArray(lista)) return null;
  const lidos = (lista as (ProdutoDoEditor | null)[]).flatMap((p) => (p?.sku && p.vitrine && Array.isArray(p.fotos) ? [p] : []));
  const rotulos = rotulosDasVariacoes(lidos.filter((p) => p.ativo !== false));
  // Como o visitante vê: as fotos da loja no lugar, e a variação ao lado do nome próprio.
  return lidos.map((p) => {
    const variacao = p.vitrine.nome ? rotulos.get(p.sku) : undefined;
    return {
      sku: p.sku, produto: p.produto, nome: p.nome, slug: p.slug, preco: p.preco,
      precoPromocional: p.precoPromocional, temEstoque: p.temEstoque, estoque: p.estoque ?? null,
          fotos: fotosDaPagina(p.vitrine, p.fotos.map((f) => ({ url: f.url, alt: f.alt }))), categoria: p.categoria, vitrine: p.vitrine,
      ativo: p.ativo, temLink: p.temLink, ...(variacao ? { variacao } : {}),
    };
  });
}

const aparece = (p: ProdutoDoEditor): boolean => p.ativo !== false && p.vitrine.visivel;

/** Os que dá para escolher: ativos e visíveis na vitrine. */
export const produtosVisiveis = (produtos: readonly ProdutoDoEditor[] | null): ProdutoDoEditor[] => (produtos ?? []).filter(aparece);

/** Os produtos que a prévia da página de produto deixa escolher: um por produto visível, na ordem da vitrine. */
export const produtosDaPrevia = (produtos: readonly ProdutoDoEditor[] | null): { slug: string; nome: string }[] =>
  agruparPorProduto(produtosVisiveis(produtos)).map((p) => ({ slug: p.slug, nome: p.nome }));

/** O que os avisos dos campos leem, igual ao que a publicação confere no servidor. */
export function dadosDosAvisos(
  resposta: Pick<RespostaDoEditor, "pagina" | "paginas" | "redirecionamentos" | "marca">,
  produtos: readonly ProdutoDoEditor[] | null,
  falharam: boolean,
): DadosDosAvisos {
  const { caminho } = resposta.pagina;
  return {
    paginas: resposta.paginas.map((p) => (p.caminho === caminho ? { ...p, situacao: "no_ar" as const } : p)),
    redirecionamentos: resposta.redirecionamentos ?? {},
    produtos: produtos && !falharam
      ? new Map(produtos.map((p) => [p.sku, { nome: p.vitrine.nome ?? p.nome, aparece: aparece(p), temEstoque: p.temEstoque, temLink: p.temLink !== false, grupo: p.produto }]))
      : null,
    produtosDoLink: produtos && !falharam
      ? produtosPorSlug(produtos.map((p) => ({ slug: p.slug, nome: p.vitrine.nome ?? p.nome, ativo: p.ativo !== false, visivel: p.vitrine.visivel })))
      : null,
    whatsapp: Boolean(resposta.marca.whatsapp),
  };
}

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
export const ENTRADA = `min-h-11 w-full rounded-lg border border-line-200 bg-paper-0 px-3 py-2 text-15 text-volt-950 aria-[invalid=true]:bg-danger-700/5 ${FOCO}`;
export const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-3 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;

export const PRIMARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-cobalt-500 px-4 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;

/**
 * Leva o foco a `id` depois que o React redesenhar (o botão focado pode ter saído ou mudado de lugar). Se o campo está
 * dentro de um item recolhido de lista, abre antes, de fora para dentro.
 */
export function focarDepois(id: string): void {
  requestAnimationFrame(() => {
    const alvo = document.getElementById(id);
    if (!alvo) return;
    const fechados: Element[] = [];
    for (let e = alvo.closest("[data-recolhido].hidden"); e; e = e.parentElement?.closest("[data-recolhido].hidden") ?? null) fechados.unshift(e);
    if (!fechados.length) return alvo.focus();
    fechados.forEach((corpo) => document.querySelector<HTMLElement>(`[aria-controls="${corpo.id}"]`)?.click());
    requestAnimationFrame(() => alvo.focus());
  });
}
