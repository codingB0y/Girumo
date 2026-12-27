/**
 * Do catálogo (uma linha por SKU) ao que a página mostra (um cartão por produto). Puro: serve também a outros modelos
 * que listam produto (M10 a M12).
 */
import { urlDaImagem } from "@/lib/bio/render/partes";
import { getPublicSiteUrl } from "@/lib/brand";

import { SEM_CATEGORIA, slugDaCategoria } from "../caminho";
import { urlHttps } from "../campos";
import type { ProdutoNaPagina, Vitrine } from "../tipos";

export type Cartao = {
  /** Vai na etiqueta e na mensagem: a variação do preço mostrado (a mais barata com estoque). */
  sku: string;
  skus: string[];
  /** O que a página escreve: o nome próprio da loja ou, sem ele, o da Yampi. */
  nome: string;
  /** O começo comum dos títulos: é dele que sai o tamanho de cada variação. */
  nomeDaYampi: string;
  slug: string;
  categoria: string;
  preco: number;
  /** As variações têm preços diferentes. */
  aPartirDe: boolean;
  /** O preço cheio, quando o de cima é promoção. */
  precoCheio: number | null;
  temEstoque: boolean;
  fotos: ProdutoNaPagina["fotos"];
  vitrine: Vitrine;
};

/**
 * Um pedaço por vez: repetição dentro de repetição numa regex só travava o servidor com um nome cheio de traços.
 */
const SEPARADOR_NO_FIM = /[\s\-–—/|,:(…]$/;
const PALAVRA_NO_FIM = /\s(?:tamanho|tam\.?|cor)$/i;

function semSobra(nome: string): string {
  let fica = nome;
  for (;;) {
    const menor = fica.replace(SEPARADOR_NO_FIM, "").replace(PALAVRA_NO_FIM, "");
    if (menor === fica) return fica;
    fica = menor;
  }
}

/** O nome do produto não é guardado, só o título de cada SKU: fica o começo comum, sem o tamanho ou a cor. */
export function nomeDoProduto(nomes: readonly string[]): string {
  const [primeiro, ...resto] = nomes.map((n) => n.trim().split(/\s+/));
  let n = primeiro.length;
  for (const outro of resto) {
    let i = 0;
    while (i < n && outro[i]?.toLowerCase() === primeiro[i].toLowerCase()) i++;
    n = i;
  }
  const comum = semSobra(primeiro.slice(0, n).join(" "));
  return resto.length && comum.length >= 3 ? comum : primeiro.join(" ");
}

export const MIDIA_DA_LOJA = "/api/p/media/";

/** O nome de um SKU onde a página o escreve: o próprio leva a variação, o da Yampi já a tem no título. */
export function nomeDoSku(p: { nome: string; vitrine: { nome: string | null }; variacao?: string }): string {
  const proprio = p.vitrine.nome;
  if (!proprio) return p.nome;
  return p.variacao ? `${proprio} · ${p.variacao}` : proprio;
}

/** As fotos da loja, com a descrição dela, entram no lugar das da Yampi. Com nome próprio, o texto da Yampi não fica no `alt`. */
export function fotosDaPagina(
  v: Pick<Vitrine, "nome" | "fotos" | "descricaoDasFotos">, daYampi: ProdutoNaPagina["fotos"],
): ProdutoNaPagina["fotos"] {
  const descricoes = new Map(Object.entries(v.descricaoDasFotos ?? {}));
  if (v.fotos.length) return v.fotos.map((id) => ({ url: `${MIDIA_DA_LOJA}${id}`, alt: descricoes.get(id) ?? "" }));
  return v.nome ? daYampi.map((f) => ({ url: f.url, alt: "" })) : daYampi;
}

/** O endereço absoluto de uma foto de produto, para o dado estruturado e o compartilhamento; null = não serve. `pagina`: de quem é o host. */
export function enderecoDaFoto(url: string | undefined, pagina?: string | null): string | null {
  if (!url?.startsWith(MIDIA_DA_LOJA)) return urlHttps(url);
  const otimizada = urlDaImagem(url.slice(MIDIA_DA_LOJA.length), 1200);
  return otimizada && new URL(otimizada, pagina ?? getPublicSiteUrl()).href;
}

const precoDe = (p: ProdutoNaPagina) => p.precoPromocional ?? p.preco;
const primeiro = <T>(valores: readonly (T | null)[]): T | null => valores.find((v) => v !== null) ?? null;

function cartao(skus: readonly ProdutoNaPagina[]): Cartao {
  const comEstoque = skus.filter((p) => p.temEstoque);
  const valendo = comEstoque.length ? comEstoque : skus;
  const barato = valendo.reduce((a, b) => (precoDe(b) < precoDe(a) ? b : a));
  // Foto própria em uma variação vale para o produto: as da Yampi de um irmão sem ela não entram.
  const comFotos = skus.filter((p) => p.vitrine.fotos.length);
  const fotos = new Map((comFotos.length ? comFotos : skus).flatMap((p) => p.fotos).map((f) => [f.url, f]));
  const v = <K extends keyof Vitrine>(campo: K) => primeiro(skus.map((p) => p.vitrine[campo] as Vitrine[K] | null));
  return {
    sku: barato.sku,
    skus: skus.map((p) => p.sku),
    // Um SKU só na página (um tamanho escolhido): o nome próprio leva a variação, como o título da Yampi levava.
    nome: skus.length === 1 ? (skus[0].vitrine.nome ? nomeDoSku(skus[0]) : nomeDoProduto([skus[0].nome])) : (v("nome") ?? nomeDoProduto(skus.map((p) => p.nome))),
    nomeDaYampi: nomeDoProduto(skus.map((p) => p.nome)),
    slug: skus[0].slug,
    categoria: skus[0].categoria ?? SEM_CATEGORIA,
    preco: precoDe(barato),
    aPartirDe: valendo.some((p) => precoDe(p) !== precoDe(barato)),
    precoCheio: barato.precoPromocional !== null && barato.preco > barato.precoPromocional ? barato.preco : null,
    temEstoque: comEstoque.length > 0,
    fotos: [...fotos.values()],
    vitrine: {
      resumo: v("resumo"), selo: v("selo"), ordem: v("ordem"), visivel: true, idades: v("idades"), video: v("video"), nome: v("nome"), fotos: comFotos[0]?.vitrine.fotos ?? [],
      noKit: skus.find((p) => p.vitrine.noKit.length)?.vitrine.noKit ?? [],
    },
  };
}

/** Na ordem em que cada produto aparece na lista (a da vitrine). */
export function agruparPorProduto(produtos: readonly ProdutoNaPagina[]): Cartao[] {
  const porProduto = new Map<string, ProdutoNaPagina[]>();
  for (const p of produtos) {
    const juntos = porProduto.get(p.produto);
    if (juntos) juntos.push(p);
    else porProduto.set(p.produto, [p]);
  }
  return [...porProduto.values()].map(cartao);
}

export type Categoria = { slug: string; nome: string; cartoes: Cartao[] };

/** Nomes que dão o mesmo slug são a mesma categoria, com o nome que veio primeiro. */
export function porCategoria(cartoes: readonly Cartao[]): Categoria[] {
  const achadas = new Map<string, Categoria>();
  for (const c of cartoes) {
    const slug = slugDaCategoria(c.categoria);
    const categoria = achadas.get(slug);
    if (categoria) categoria.cartoes.push(c);
    else achadas.set(slug, { slug, nome: c.categoria, cartoes: [c] });
  }
  return [...achadas.values()];
}

/** Quantas peças a loja digitou (`30`, `1.000`, `30 peças`); 0 = não disse. */
export const pecasDe = (texto: string): number => Number(/\d{1,6}/.exec(texto.replaceAll(".", ""))?.[0] ?? 0);

/** A linha de "detalhes por produto" deste SKU. Peças de outra variação nunca dividem o preço deste. */
export function linhaDoSku<T extends Record<string, unknown>>(linhas: readonly T[], sku: string): T | null {
  return linhas.find((l) => Array.isArray(l.produto) && l.produto[0] === sku) ?? null;
}

/** `R$ 537`, `R$ 17,90`, `R$ 2.450`. */
export function reais(valor: number): string {
  const centavos = Math.round(valor * 100);
  const inteiro = String(Math.trunc(centavos / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const resto = Math.abs(centavos % 100);
  return `R$ ${inteiro}${resto ? `,${String(resto).padStart(2, "0")}` : ""}`;
}

/** O que a loja digita num campo de valor (`R$ 39,90`, `1.000`); null = não é valor. */
export function valorEmReais(texto: string): number | null {
  const limpo = texto.replace(/^\s*R\$/i, "").replace(/\s/g, "");
  if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(limpo)) return null;
  const n = Number(limpo.replace(/\./g, "").replace(",", "."));
  return n > 0 ? n : null;
}
