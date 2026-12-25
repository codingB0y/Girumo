/**
 * Regras da tela Produtos (M8), sem React nem banco. A Yampi e o banco guardam por SKU; a loja pensa em produto, então
 * a tela agrupa as variações numa linha. O editor de páginas usa a busca daqui.
 */

import { fotosDaPagina } from "@/lib/modelos/catalogo/produtos";
import { precoDeVenda } from "@/lib/modelos/sacola/conferir";
import type { Vitrine } from "@/lib/modelos/tipos";
import type { ProdutoDoPainel } from "@/lib/stores/store-products";

export type Variacao = ProdutoDoPainel;
export type Faixa = { de: number; ate: number };

export type Produto = {
  /** O id do produto na Yampi (`ProdutoNaPagina.produto`). */
  id: string;
  /** O nome próprio da loja ou, sem ele, o da Yampi. */
  nome: string;
  nomeDaYampi: string;
  slug: string;
  categoria: string | null;
  variacoes: (Variacao & { rotulo: string })[];
  foto: { url: string; alt: string } | null;
  /** O que a cliente paga (o promocional, quando há). */
  preco: Faixa;
  /** O preço cheio, só quando alguma variação está em promoção. */
  precoCheio: Faixa | null;
  /** `null` = alguma variação à venda não depende do estoque. */
  estoque: number | null;
  semEstoque: boolean;
  foraDoCatalogo: boolean;
  /** Todas as variações escondidas. */
  escondido: boolean;
  escondidas: number;
  ordem: number | null;
  atualizadoEm: string;
  /** Só quando a resposta traz custo (dono e administrador). */
  custo?: Faixa | null;
};

const faixa = (valores: number[]): Faixa | null => (valores.length ? { de: Math.min(...valores), ate: Math.max(...valores) } : null);

const SOBRA_NO_FIM = /[\s\-–—/|,;:([·+]+$/;

const SEPARADOR = /^[-–—/|]$/;

/**
 * A parte comum dos títulos, palavra a palavra. Título com separador ("Calça - Tam 1") corta no último separador comum,
 * para não sobrar o começo da variação. A Yampi não manda o nome do produto: sem parte comum, o primeiro título.
 */
export function nomeComum(nomes: readonly string[]): string {
  if (nomes.length < 2) return nomes[0] ?? "";
  const partes = nomes.map((n) => n.trim().split(/\s+/));
  const [primeiro, ...outros] = partes;
  let n = 0;
  while (n < primeiro.length && outros.every((o) => o[n] === primeiro[n])) n++;
  /** A parte comum já termina num limite: em todos, o título acaba aqui ou vem um separador. */
  const inteira = partes.every((p) => p.length === n || SEPARADOR.test(p[n]));
  let fim = n;
  if (!inteira) {
    for (let i = n - 1; i > 0; i--) {
      if (SEPARADOR.test(primeiro[i])) {
        fim = i;
        break;
      }
    }
  }
  return primeiro.slice(0, fim).join(" ").replace(SOBRA_NO_FIM, "") || nomes[0];
}

/** O que sobra do título depois do nome do produto ("Conjunto - P" → "P"). */
function rotuloDaVariacao(nome: string, comum: string): string {
  if (!nome.startsWith(comum)) return nome;
  const resto = nome.slice(comum.length).replace(/^[\s\-–—/|,;:·+]+/, "");
  // Só tira os parênteses que abraçam o rótulo inteiro.
  return resto.replace(/^\(([^()]*)\)$/, "$1") || nome;
}

/**
 * SKU → o que o distingue dos irmãos, para ir ao lado do nome próprio. Produto de um SKU só não tem. Título repetido ou
 * sem sobra depois do começo comum vira "Opção N": o título comprido da Yampi nunca volta.
 */
export function rotulosDasVariacoes(linhas: readonly { sku: string; produto: string; nome: string }[]): Map<string, string> {
  const grupos = new Map<string, { sku: string; nome: string }[]>();
  for (const l of linhas) grupos.set(l.produto, [...(grupos.get(l.produto) ?? []), l]);
  return new Map(
    [...grupos.values()].filter((g) => g.length > 1).flatMap((g) => {
      const comum = nomeComum(g.map((l) => l.nome));
      return [...g].sort((a, b) => Number(a.sku) - Number(b.sku)).map((l, i): [string, string] => {
        const repetido = g.some((o) => o.sku !== l.sku && o.nome === l.nome);
        const rotulo = rotuloDaVariacao(l.nome, comum);
        return [l.sku, repetido || rotulo === l.nome ? `Opção ${i + 1}` : rotulo];
      });
    }),
  );
}

const menorOrdem = (vs: readonly Variacao[]): number | null => {
  const ordens = vs.flatMap((v) => (v.vitrine.ordem === null ? [] : [v.vitrine.ordem]));
  return ordens.length ? Math.min(...ordens) : null;
};

/** A ordem da vitrine; sem ela, o nome. A mesma regra para agrupar e para depois de mover. */
export function ordenarProdutos<T extends { id: string; nome: string; nomeDaYampi?: string; ordem: number | null }>(lista: readonly T[]): T[] {
  // Pelo nome da Yampi, como as páginas ordenam: o nome próprio não muda o lugar de nada.
  const chave = (p: T) => p.nomeDaYampi ?? p.nome;
  return [...lista].sort(
    (a, b) => (a.ordem ?? Infinity) - (b.ordem ?? Infinity) || chave(a).localeCompare(chave(b), "pt-BR") || Number(a.id) - Number(b.id),
  );
}

export function agruparProdutos(skus: readonly Variacao[]): Produto[] {
  const grupos = new Map<string, Variacao[]>();
  for (const s of skus) {
    const grupo = grupos.get(s.produto);
    if (grupo) grupo.push(s);
    else grupos.set(s.produto, [s]);
  }
  const produtos = [...grupos].map(([id, todas]): Produto => {
    const variacoes = [...todas].sort((a, b) => Number(a.sku) - Number(b.sku));
    const ativas = variacoes.filter((v) => v.ativo);
    /** Preço, estoque e custo são do que está à venda; produto todo fora do catálogo mostra o que tinha. */
    const vale = ativas.length ? ativas : variacoes;
    const nomeDaYampi = nomeComum(vale.map((v) => v.nome));
    const proprio = variacoes.find((v) => v.vitrine.nome)?.vitrine.nome ?? null;
    const temCusto = variacoes.some((v) => v.custo !== undefined);
    return {
      id,
      nome: proprio ?? nomeDaYampi,
      nomeDaYampi,
      slug: variacoes[0].slug,
      categoria: variacoes.find((v) => v.categoria)?.categoria ?? null,
      variacoes: variacoes.map((v) => ({ ...v, rotulo: rotuloDaVariacao(v.nome, nomeDaYampi) })),
      foto: variacoes.flatMap((v) => (v.vitrine.fotos.length ? fotosDaPagina(v.vitrine, []) : []))[0]
        ?? [...vale, ...variacoes].find((v) => v.fotos.length)?.fotos[0] ?? null,
      preco: faixa(vale.map(precoDeVenda))!,
      precoCheio: vale.some((v) => precoDeVenda(v) < v.preco) ? faixa(vale.map((v) => v.preco)) : null,
      estoque: vale.some((v) => v.estoque === null) ? null : vale.reduce((total, v) => total + Math.max(0, v.estoque ?? 0), 0),
      semEstoque: ativas.length > 0 && !ativas.some((v) => v.temEstoque),
      foraDoCatalogo: ativas.length === 0,
      escondido: variacoes.every((v) => !v.vitrine.visivel),
      escondidas: variacoes.filter((v) => !v.vitrine.visivel).length,
      ordem: menorOrdem(variacoes),
      atualizadoEm: variacoes.reduce((ultima, v) => (v.atualizadoEm > ultima ? v.atualizadoEm : ultima), ""),
      ...(temCusto ? { custo: faixa(vale.flatMap((v) => (typeof v.custo === "number" ? [v.custo] : []))) } : {}),
    };
  });
  return ordenarProdutos(produtos);
}

/* ---------- Busca e filtros ---------- */

const semAcento = (t: string): string => t.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");

/** Todas as palavras digitadas aparecem em algum dos textos, sem ligar para acento nem maiúscula. */
export function casaBusca(termo: string, ...textos: (string | null | undefined)[]): boolean {
  const onde = semAcento(textos.filter(Boolean).join(" "));
  return semAcento(termo).split(/\s+/).every((palavra) => onde.includes(palavra));
}

export const FILTROS = ["todos", "sem_estoque", "escondido", "fora"] as const;
export type Filtro = (typeof FILTROS)[number];

export const passaNoFiltro = (p: Produto, filtro: Filtro): boolean =>
  filtro === "todos" || (filtro === "sem_estoque" ? p.semEstoque : filtro === "escondido" ? p.escondidas > 0 : p.foraDoCatalogo);

export function filtrarProdutos(produtos: readonly Produto[], termo: string, filtro: Filtro): Produto[] {
  return produtos.filter(
    (p) => passaNoFiltro(p, filtro) && casaBusca(termo, p.nome, p.categoria, ...p.variacoes.flatMap((v) => [v.nome, v.sku])),
  );
}

/* ---------- Ordem ---------- */

const PASSO = 10;
const TETO = 9999;

/**
 * As ordens a gravar para o produto sair da posição `de` para `para`. Havendo vaga entre os vizinhos, só ele muda;
 * senão renumera de 10 em 10 até o último que precisa de número (quem está depois continua sem).
 */
export function moverProduto<T extends { id: string; ordem: number | null }>(lista: readonly T[], de: number, para: number): Map<string, number> {
  const mudancas = new Map<string, number>();
  if (de === para || !lista[de] || !lista[para]) return mudancas;
  const nova = [...lista];
  const [movido] = nova.splice(de, 1);
  nova.splice(para, 0, movido);

  const resto = nova.filter((p) => p !== movido);
  const antes = resto.slice(0, para);
  const crescente = antes.every((p, i) => p.ordem !== null && (i === 0 || p.ordem > antes[i - 1].ordem!));
  const seguinte = resto[para];
  if (crescente && seguinte && seguinte.ordem !== null) {
    const anterior = para === 0 ? -1 : antes[para - 1].ordem!;
    if (seguinte.ordem - anterior >= 2) {
      mudancas.set(movido.id, Math.floor((anterior + seguinte.ordem + (para === 0 ? 1 : 0)) / 2));
      return mudancas;
    }
  }

  let ultimo = para;
  for (let i = nova.length - 1; i > ultimo; i--) {
    if (nova[i].ordem !== null) ultimo = i;
  }
  const passo = Math.max(1, Math.min(PASSO, Math.floor(TETO / (ultimo + 1))));
  for (let i = 0; i <= ultimo; i++) {
    const ordem = Math.min(TETO, (i + 1) * passo);
    if (nova[i].ordem !== ordem) mudancas.set(nova[i].id, ordem);
  }
  return mudancas;
}

/* ---------- Textos de vitrine ---------- */

// `visivel` e `ordem` ficam de fora: a variação escondida não pode ser a base que esconde as outras.
const textos = ({ resumo, selo, noKit, idades, video, nome, fotos, descricaoDasFotos = {}, tituloNaBusca = null }: Vitrine) =>
  JSON.stringify([resumo, selo, noKit, idades, video, nome, fotos.map((id) => [id, descricaoDasFotos[id] ?? ""]), tituloNaBusca]);
const VAZIA = textos({ resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] });

/** O que o formulário do produto mostra: os textos da primeira variação preenchida, o visível de todas e se diferem. */
export function vitrineDoProduto(p: Produto): { vitrine: Vitrine; visibilidade: boolean | "mista"; diferentes: boolean } {
  const ativas = p.variacoes.filter((v) => v.ativo);
  const vale = ativas.length ? ativas : p.variacoes;
  const base = vale.find((v) => textos(v.vitrine) !== VAZIA) ?? vale[0];
  const visiveis = new Set(p.variacoes.map((v) => v.vitrine.visivel));
  const visibilidade = visiveis.size > 1 ? ("mista" as const) : base.vitrine.visivel;
  return {
    vitrine: base.vitrine,
    visibilidade,
    diferentes: visibilidade === "mista" || new Set(p.variacoes.map((v) => textos(v.vitrine))).size > 1,
  };
}

/* ---------- Números da Jornada ---------- */

export type LinhaDoProduto = {
  chave: string; detalhe: string | null; viram: number | null; naSacola: number | null; pedidos: number; vendido: number;
};
export type NumerosDoProduto = { viram: number; naSacola: number; pedidos: number; vendido: number };

const chaveDeTexto = (t: string): string => t.trim().toLocaleLowerCase("pt-BR");

/**
 * O corte por produto traz o que a etiqueta ou a venda chamou de produto (código ou nome). Casa com título da variação,
 * nome do produto, ids e slug; chave que serve a dois produtos não vale para nenhum. Sem casar não há número.
 */
export function numerosPorProduto(produtos: readonly Produto[], linhas: readonly LinhaDoProduto[]): Map<string, NumerosDoProduto> {
  const dono = new Map<string, string | null>();
  for (const p of produtos) {
    // O da Yampi é o que a etiqueta e a venda mandam.
    for (const texto of [p.nomeDaYampi, p.id, p.slug, ...p.variacoes.flatMap((v) => [v.nome, v.sku])]) {
      const chave = chaveDeTexto(texto);
      dono.set(chave, dono.has(chave) && dono.get(chave) !== p.id ? null : p.id);
    }
  }
  const numeros = new Map<string, NumerosDoProduto>();
  for (const l of linhas) {
    const id = dono.get(chaveDeTexto(l.chave)) ?? (l.detalhe ? dono.get(chaveDeTexto(l.detalhe)) : null);
    if (!id) continue;
    const n = numeros.get(id) ?? { viram: 0, naSacola: 0, pedidos: 0, vendido: 0 };
    n.viram += l.viram ?? 0;
    n.naSacola += l.naSacola ?? 0;
    n.pedidos += l.pedidos;
    n.vendido += l.vendido;
    numeros.set(id, n);
  }
  return numeros;
}

/* ---------- "Buscar na Yampi agora" ---------- */

export type FraseDaAtualizacao = { tom: "ok" | "aviso" | "erro"; texto: string; conectar?: boolean };

/**
 * `status` `null` = o pedido não teve resposta (`demorou`: por prazo, e não por falta de rede). `recarregou` = a lista
 * foi lida de novo depois da busca.
 */
export function fraseDaAtualizacao(status: number | null, corpo: unknown, demorou = false, recarregou = true): FraseDaAtualizacao {
  const c = (corpo ?? {}) as { parcial?: boolean; lidos?: number; pulados?: number; error?: unknown };
  if (status === 200 && !recarregou) {
    return { tom: "erro", texto: "A busca foi feita, mas não deu para recarregar a lista: o que está na tela é o de antes. Recarregue a página." };
  }
  if (status === 200) {
    const lidos = c.lidos === 1 ? "1 item lido" : `${c.lidos ?? 0} itens lidos`;
    const pulados = c.pulados ? ` ${c.pulados} não puderam ser lidos.` : "";
    return c.parcial
      ? { tom: "aviso", texto: `Atualizamos uma parte (${lidos}). O resto continua sozinho nos próximos minutos.${pulados}` }
      : { tom: c.pulados ? "aviso" : "ok", texto: `Produtos atualizados: ${lidos}.${pulados}` };
  }
  if (status === 409) return { tom: "erro", texto: "A loja não está conectada à Yampi.", conectar: true };
  if (status === 429) {
    return { tom: "aviso", texto: typeof c.error === "string" ? c.error : "Os produtos acabaram de ser atualizados. Tente em 2 minutos." };
  }
  if (status === 502) return { tom: "erro", texto: "A Yampi não respondeu. Seus produtos continuam como estavam. Tente de novo mais tarde." };
  if (status === 503) return { tom: "erro", texto: "A ligação com a Yampi está indisponível agora. Tente mais tarde." };
  if (status === null && demorou) {
    return { tom: "aviso", texto: "A Yampi está demorando. A busca pode continuar sozinha; volte em alguns minutos." };
  }
  if (status === null) return { tom: "erro", texto: "Sem conexão. Confira a internet e tente de novo." };
  return { tom: "erro", texto: "Não deu para atualizar os produtos." };
}
