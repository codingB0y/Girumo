/**
 * As peças que o `corpo` de um modelo usa. Puro: roda na página pública e na prévia do editor.
 *
 * Confiança: tudo que vem da loja sai daqui já escapado, sempre entre aspas duplas, e endereço só sai de lista
 * fechada ou de `https:` conferido. O que entra SEM escapar (`classe`, `tag`, `sizes`, `html`) é constante do modelo ou
 * HTML que estas funções montaram, nunca texto da loja.
 */
import { lerVideo } from "@/lib/bio/video";
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { caminhoValido, PEDACO_RE } from "./caminho";
import { urlHttps, valorDe } from "./campos";
import { marcasEmHtml } from "./rico/marcas";
import { ancoraDaParte } from "./secoes";
import type { BlocoRico, ContextoDaPagina, Conteudo, ItemDeLista, ProdutoNaPagina, ValorDeLink } from "./tipos";

type Lista = Conteudo | ItemDeLista;
const TELEFONE_RE = /^\d{10,15}$/;

/** Só a parte `&w=…` muda entre as larguras do otimizador (`fotoDoCampo`, em contexto.ts). */
const LARGURA_RE = /&w=\d+&/;
/** O mesmo endereço noutra largura; o que não passa pelo otimizador volta como veio. */
const naLargura = (src: string, w: number): string => src.replace(LARGURA_RE, `&w=${w}&`);
const LARGURAS = [384, 640, 828, 1200, 1920] as const;

export function textoCru(c: Lista, campo: string): string {
  const v = valorDe(c, campo);
  return typeof v === "string" ? v : "";
}
export const texto = (c: Lista, campo: string): string => escapeHtml(textoCru(c, campo));
export const textoComQuebras = (c: Lista, campo: string): string => texto(c, campo).replace(/\n/g, "<br>");
/** Só `true` gravado liga. */
export const ligado = (c: Lista, campo: string): boolean => valorDe(c, campo) === true;

export function itens(c: Pick<ContextoDaPagina, "conteudo">, campo: string): ItemDeLista[] {
  const v = valorDe(c.conteudo, campo);
  return Array.isArray(v) ? (v as ItemDeLista[]).filter((i) => typeof i === "object" && i !== null) : [];
}

/** Os produtos escolhidos no campo, na ordem da loja. O que saiu do catálogo some. */
export function produtosDoCampo(c: ContextoDaPagina, campo: string): ProdutoNaPagina[] {
  const v = valorDe(c.conteudo, campo);
  const skus = Array.isArray(v) ? (v as unknown[]) : [];
  return skus.flatMap((sku) => c.produtos.find((p) => p.sku === sku) ?? []);
}

/**
 * A posição da linha de detalhes (`extras`, `indicados`) que diz `id` sobre um destes SKUs; -1 = nenhuma. Os SKUs vão do
 * que vale para o que empresta: o deste cartão primeiro, depois as outras variações.
 */
function linhaQueDiz(c: ContextoDaPagina, campo: string, skus: readonly string[], diz: (linha: ItemDeLista) => boolean): number {
  const linhas = valorDe(c.conteudo, campo);
  if (!Array.isArray(linhas)) return -1;
  for (const sku of skus) {
    const i = (linhas as ItemDeLista[]).findIndex((l) => Array.isArray(l?.produto) && l.produto[0] === sku && diz(l));
    if (i >= 0) return i;
  }
  return -1;
}

/** O texto da linha deste produto, "" sem ele. */
export function textoDaLinha(c: ContextoDaPagina, skus: readonly string[], id: string, campo = "extras"): string {
  const i = linhaQueDiz(c, campo, skus, (l) => textoCru(l, id).trim() !== "");
  return i < 0 ? "" : textoCru((valorDe(c.conteudo, campo) as ItemDeLista[])[i]!, id);
}

/** A opção de alguma linha deste produto está ligada. */
export function ligadoNaLinha(c: ContextoDaPagina, skus: readonly string[], id: string, campo = "extras"): boolean {
  return linhaQueDiz(c, campo, skus, (l) => ligado(l, id)) >= 0;
}

/** A foto `id` da linha deste produto; null sem ela. */
export function fotoDaLinha(c: ContextoDaPagina, skus: readonly string[], id: string, campo = "extras"): ReturnType<ContextoDaPagina["foto"]> {
  const i = linhaQueDiz(c, campo, skus, (l) => Boolean(l[id]));
  return i < 0 ? null : c.foto(`${campo}.${i}.${id}`);
}

/**
 * A imagem do cartão de um produto NESTA página: a que a loja pôs na linha dele ou, sem ela, a primeira do produto. O
 * `alt` fica vazio: o nome está ao lado.
 */
export function fotoDoCartao(
  c: ContextoDaPagina, p: { skus: readonly string[]; fotos: ProdutoNaPagina["fotos"] }, o: Omit<OpcoesDaFoto, "sizes"> & { sizes?: string }, campo = "extras",
): string {
  const sua = fotoDaLinha(c, p.skus, "foto", campo);
  if (sua) return imagemDaFoto({ ...sua, alt: "" }, { ...o, sizes: o.sizes ?? "100vw" });
  return p.fotos[0] ? imagemDoProduto({ url: p.fotos[0].url, alt: "" }, o) : "";
}

const MES = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", month: "long", year: "numeric" });
/** `dezembro de 2026`, o que `{mes}` vira: o preço da página é o de agora, e a página é montada a cada visita. */
export const mesDeAgora = (agora = new Date()): string => MES.format(agora);

/** O elemento de uma parte, com o `data-parte` que liga a prévia ao campo; "" se a loja escondeu. */
export function parte(c: ContextoDaPagina, id: string, o: { tag: string; classe?: string; id?: string }, html: string): string {
  if (c.escondidas.includes(id)) return "";
  const classe = o.classe ? ` class="${o.classe}"` : "";
  return `<${o.tag}${o.id ? ` id="${o.id}"` : ""}${classe} data-parte="${escapeHtml(id)}">${html}</${o.tag}>`;
}

/** O destino, sem escapar; null = não há para onde ir (página fora do ar, campanha apagada, loja sem WhatsApp). */
export function destinoDoLink(c: ContextoDaPagina, link: ValorDeLink): string | null {
  switch (link.tipo) {
    case "pagina": {
      const caminho = caminhoValido(link.caminho) ? c.noAr(link.caminho) : null;
      const ancora = ancoraDaParte(link.parte);
      return caminho ? `${c.endereco(caminho)}${ancora ? `#${ancora}` : ""}` : null;
    }
    case "grupo":
      // `/r/<slug>` abre igual nos três endereços, e é por onde a campanha conta o clique.
      return link.slug && PEDACO_RE.test(link.slug) ? `/r/${link.slug}` : null;
    case "whatsapp": {
      if (!c.marca.whatsapp || !TELEFONE_RE.test(c.marca.whatsapp)) return null;
      const mensagem = link.mensagem?.trim();
      return `https://wa.me/${c.marca.whatsapp}${mensagem ? `?text=${encodeURIComponent(mensagem.toWellFormed())}` : ""}`;
    }
    case "produto": {
      // Quem abre o produto é a página de produto.
      const deCima = PEDACO_RE.test(link.slug) ? c.caminhoDoProduto : null;
      return deCima ? c.endereco(`${deCima}/${link.slug}`) : null;
    }
    case "url":
      return urlHttps(link.url);
  }
}

/**
 * `<a>` de um campo `link` (ou de um valor já lido, dentro de lista). Sem destino, some na página; na prévia fica, sem
 * `href`, para a loja ver o botão e poder tocar nele.
 */
export function ancora(c: ContextoDaPagina, link: string | ValorDeLink | null, o: { classe?: string }, html: string): string {
  const v = typeof link === "string" ? (valorDe(c.conteudo, link) as ValorDeLink | null) : link;
  const destino = v && typeof v === "object" && "tipo" in v ? destinoDoLink(c, v) : null;
  const classe = o.classe ? ` class="${o.classe}"` : "";
  if (c.modo === "previa") return `<a${classe}>${html}</a>`;
  if (!destino) return "";
  const fora = v?.tipo === "url" ? ' rel="noopener"' : "";
  return `<a${classe} href="${escapeHtml(destino)}"${fora}>${html}</a>`;
}

/** O cartão que só vira link com a página de produto no ar; "" = o modelo desenha como sempre. */
export function linkDoCartao(c: ContextoDaPagina, slug: string, o: { classe?: string }, html: string): string {
  return c.comProduto ? ancora(c, { tipo: "produto", slug }, o, html) : "";
}

/** O logo que leva à página inicial. Sem página inicial no ar, fica o logo e some o link. */
export function logoDoInicio(c: ContextoDaPagina, classe: string, html: string): string {
  return ancora(c, { tipo: "pagina", caminho: "/" }, { classe }, html) || `<span class="${classe}">${html}</span>`;
}

export type OpcoesDaFoto = {
  classe?: string;
  sizes: string;
  /** `prioridade` = a foto do topo. */
  carregamento: "prioridade" | "normal" | "lazy";
  largura?: number;
  altura?: number;
};

/** `srcset` e `sizes` do otimizador; foto de fora dele (a de exemplo) vai só no endereço dela. */
export function srcsetDaFoto(src: string, sizes: string): string {
  const lista = LARGURA_RE.test(src) ? LARGURAS.map((w) => `${escapeHtml(naLargura(src, w))} ${w}w`).join(", ") : "";
  return lista ? ` srcset="${lista}" sizes="${sizes}"` : ` srcset="${escapeHtml(src)}"`;
}

/** `<img>` de `c.foto(…)`, com `srcset` do otimizador; "" sem foto. */
export function imagemDaFoto(f: ReturnType<ContextoDaPagina["foto"]>, o: OpcoesDaFoto): string {
  if (!f) return "";
  const classes = [o.classe, f.foco].filter(Boolean).join(" ");
  const srcset = LARGURA_RE.test(f.src) ? srcsetDaFoto(f.src, o.sizes) : "";
  const carga = o.carregamento === "prioridade" ? ' fetchpriority="high"' : o.carregamento === "lazy" ? ' loading="lazy"' : "";
  const tamanho = o.largura && o.altura ? ` width="${o.largura}" height="${o.altura}"` : "";
  return `<img${classes ? ` class="${classes}"` : ""} src="${escapeHtml(f.src)}"${srcset}${tamanho} alt="${escapeHtml(f.alt)}"${carga} decoding="async">`;
}

/** O host das fotos da Yampi: o único de fora que o otimizador aceita (`images.remotePatterns`, next.config). */
const HOST_DA_YAMPI = "images.yampi.me";

/** A mídia pública da loja, montada no servidor (`fotosDaPagina`): o único endereço relativo aceito. */
const MIDIA_DA_LOJA_RE = /^\/api\/p\/media\/[A-Za-z0-9_-]+$/;

/**
 * Foto de produto: a que a loja enviou ou a do catálogo (Yampi), esta só `https:`. A da Yampi passa pelo otimizador, na largura que o
 * `sizes` pedir; a Yampi guarda só o tamanho grande.
 */
export function imagemDoProduto(foto: { url: string; alt: string }, o: Omit<OpcoesDaFoto, "sizes"> & { sizes?: string }): string {
  const daLoja = MIDIA_DA_LOJA_RE.test(foto.url);
  const url = daLoja ? foto.url : urlHttps(foto.url);
  if (!url) return "";
  const src = daLoja || new URL(url).hostname === HOST_DA_YAMPI ? `/_next/image?url=${encodeURIComponent(url)}&w=640&q=75` : url;
  return imagemDaFoto({ src, alt: foto.alt, foco: "" }, { ...o, sizes: o.sizes ?? "100vw" });
}

/**
 * Arquivo em `<video>`, YouTube e Vimeo em `<iframe>`; nunca toca sozinho. "" sem vídeo. Na prévia sai só o lugar dele: a
 * CSP do painel não deixa o player abrir. `de` = o item, quando o vídeo está dentro de uma lista.
 */
export function videoDoCampo(c: ContextoDaPagina, campo: string, o: { classe?: string; titulo: string }, de: Lista = c.conteudo): string {
  const lido = lerVideo(textoCru(de, campo));
  if (!lido) return "";
  const classe = o.classe ? ` class="${o.classe}"` : "";
  const src = escapeHtml(lido.video.src);
  const titulo = escapeHtml(o.titulo);
  if (c.modo === "previa") return `<div${classe} data-video="" role="img" aria-label="${titulo}"></div>`;
  return lido.video.tipo === "arquivo"
    ? `<video${classe} src="${src}" aria-label="${titulo}" controls playsinline preload="none"></video>`
    : `<iframe${classe} src="${src}" title="${titulo}" loading="lazy" allow="fullscreen; picture-in-picture; encrypted-media" referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
}

/** Destino que o HTML simples desenha: só `https:`. */
const soHttps = (destino: string): string | null => (/^https:/i.test(destino) ? destino : null);

function blocoEmHtml(b: BlocoRico): string {
  const marcas = (t: string) => marcasEmHtml(t, soHttps);
  switch (b.tipo) {
    case "paragrafo":
      return `<p>${marcas(b.texto)}</p>`;
    case "subtitulo":
      return b.nivel === 3 ? `<h3>${marcas(b.texto)}</h3>` : `<h2>${marcas(b.texto)}</h2>`;
    case "citacao":
      return `<blockquote>${marcas(b.texto)}${b.autor ? `<cite>${marcas(b.autor)}</cite>` : ""}</blockquote>`;
    case "lista": {
      const tag = b.ordenada ? "ol" : "ul";
      return `<${tag}>${b.itens.map((i) => `<li>${marcas(i)}</li>`).join("")}</${tag}>`;
    }
    default:
      return "";
  }
}

/** Um campo `rico` em HTML simples: só os blocos de texto. */
export function blocos(c: Lista, campo: string): string {
  const v = valorDe(c, campo);
  return (Array.isArray(v) ? (v as BlocoRico[]) : []).map(blocoEmHtml).join("");
}
