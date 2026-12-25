/**
 * O que se cola (Word, Google Docs, um site) vira blocos. Nada do HTML colado sobra: só o texto, escapado, mais negrito,
 * itálico e link conferido. Puro: lê uma árvore mínima, que o `body` do `DOMParser` já é.
 */
import { lerVideo } from "@/lib/bio/video";

import type { BlocoRico } from "../tipos";
import { escaparMarcas, linkSeguro, textoPuro } from "./marcas";

export type NoHtml = {
  readonly nodeType: number;
  readonly nodeName: string;
  readonly nodeValue: string | null;
  readonly childNodes: ArrayLike<NoHtml>;
  getAttribute?(nome: string): string | null;
};
export type Colado = { blocos: BlocoRico[]; fotosFora: number; cortados: number };

const BLOCOS_MAX = 300;
const FUNDO_MAX = 200;
const FORA = new Set([
  "SCRIPT", "STYLE", "IFRAME", "NOSCRIPT", "TEMPLATE", "OBJECT", "EMBED", "SVG", "MATH", "FORM", "BUTTON", "INPUT",
  "SELECT", "TEXTAREA", "VIDEO", "AUDIO", "HEAD", "TITLE", "META", "LINK", "O:P",
]);
const DE_BLOCO = new Set([
  "P", "DIV", "SECTION", "ARTICLE", "HEADER", "FOOTER", "MAIN", "ASIDE", "NAV", "FIGURE", "FIGCAPTION", "PRE", "HR",
  "DL", "DT", "DD", "ADDRESS", "DETAILS", "SUMMARY", "CENTER", "CAPTION", "LI", "TR", "TD", "TH", "TBODY", "THEAD",
  "TFOOT", "TABLE", "UL", "OL", "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6",
]);

type Formato = { b: boolean; i: boolean; href: string | null };
/** `v === "\n"` é um `<br>`. */
type Trecho = Formato & { v: string };
const SEM_FORMATO: Formato = { b: false, i: false, href: null };
const mesmo = (a: Formato, b: Formato) => a.b === b.b && a.i === b.i && a.href === b.href;

// ------------------------------------------------------------------- texto marcado

/** Espaço repetido, na ponta ou dos dois lados de um trecho vira um só. */
function limpar(trechos: readonly Trecho[]): Trecho[] {
  const limpos: Trecho[] = [];
  let espaco = true;
  for (const t of trechos) {
    let v = t.v.replace(/[\s\u00a0]+/g, " ");
    if (espaco && v.startsWith(" ")) v = v.slice(1);
    if (!v) continue;
    espaco = v.endsWith(" ");
    limpos.push({ ...t, v });
  }
  const ultimo = limpos.at(-1);
  if (ultimo?.v.endsWith(" ")) {
    ultimo.v = ultimo.v.slice(0, -1);
    if (!ultimo.v) limpos.pop();
  }
  return limpos;
}

function agrupar<T>(itens: readonly Trecho[], chave: (t: Trecho) => T): [T, Trecho[]][] {
  const grupos: [T, Trecho[]][] = [];
  for (const t of itens) {
    const k = chave(t);
    const ultimo = grupos.at(-1);
    if (ultimo && ultimo[0] === k) ultimo[1].push(t);
    else grupos.push([k, [t]]);
  }
  return grupos;
}

/** A marca não pode encostar em espaço por dentro. */
function envolver(s: string, antes: string, depois = antes): string {
  const nucleo = s.trim();
  if (!nucleo) return s;
  return `${s.startsWith(" ") ? " " : ""}${antes}${nucleo}${depois}${s.endsWith(" ") ? " " : ""}`;
}

function escrever(trechos: readonly Trecho[]): string {
  const escrito = agrupar(trechos, (t) => t.href).map(([href, doLink]) => {
    const dentro = agrupar(doLink, (t) => t.b).map(([b, doNegrito]) => {
      const meio = agrupar(doNegrito, (t) => t.i)
        .map(([i, g]) => {
          const s = escaparMarcas(g.map((t) => t.v).join(""));
          return i ? envolver(s, "*") : s;
        })
        .join("");
      return b ? envolver(meio, "**") : meio;
    }).join("");
    return href ? envolver(dentro, "[", `](${href})`) : dentro;
  }).join("");
  // Marcas que se atrapalhariam (asteriscos encostados demais): vale o texto, sem formato.
  const plano = trechos.map((t) => t.v).join("");
  return textoPuro(escrito) === plano ? escrito : escaparMarcas(plano);
}

const sobra = (f: Formato) => (f.b ? 4 : 0) + (f.i ? 2 : 0) + (f.href ? f.href.length + 4 : 0);

/** Parte o texto em pedaços de até `max` já escritos, de preferência no fim de uma frase. */
function cortar(trechos: readonly Trecho[], max: number): string[] {
  const palavras: Trecho[] = [];
  for (const t of limpar(trechos)) {
    for (const v of t.v.match(/[^ ]* +|[^ ]+/g) ?? []) {
      // Formato que sozinho não cabe é largado; palavra que não cabe é partida no meio.
      const f: Trecho = { ...t, v, href: t.href && t.href.length + 4 > max / 2 ? null : t.href };
      const passo = Math.floor((max - sobra(f)) / 2);
      if (escaparMarcas(v).length + sobra(f) <= max) palavras.push(f);
      else for (let i = 0; i < v.length; i += passo) palavras.push({ ...f, v: v.slice(i, i + passo) });
    }
  }
  const custos = palavras.map((p, i) => ({ letras: escaparMarcas(p.v).length, muda: i === 0 || !mesmo(p, palavras[i - 1]) }));

  const pedacos: string[] = [];
  let inicio = 0;
  while (inicio < palavras.length) {
    let tamanho = 0;
    let fim = inicio;
    let frase = 0;
    for (; fim < palavras.length; fim++) {
      const extra = custos[fim].letras + (fim === inicio || custos[fim].muda ? sobra(palavras[fim]) : 0);
      if (fim > inicio && tamanho + extra > max) break;
      tamanho += extra;
      if (/[.!?…] *$/.test(palavras[fim].v) && tamanho >= max / 2) frase = fim + 1;
    }
    if (fim < palavras.length && frase) fim = frase;
    const s = escrever(limpar(palavras.slice(inicio, fim)));
    if (s) pedacos.push(s);
    inicio = fim;
  }
  return pedacos;
}

function emFatias<T>(itens: readonly T[], n: number): T[][] {
  const fatias: T[][] = [];
  for (let i = 0; i < itens.length; i += n) fatias.push(itens.slice(i, i + n));
  return fatias;
}

/** Um `<br>` dentro de item, célula ou título é só um espaço. */
const numaLinha = (trechos: readonly Trecho[]) => trechos.map((t) => (t.v === "\n" ? { ...t, v: " " } : t));

// ------------------------------------------------------------------- montar

class Montagem {
  blocos: BlocoRico[] = [];
  fotosFora = 0;
  cortados = 0;
  private soltos: Trecho[] = [];
  private lista: { ordenada: boolean; itens: string[] } | null = null;

  solto(t: Trecho): void {
    this.soltos.push(t);
  }

  /** O texto solto vira parágrafo; cada `<br>` começa outro. */
  fecharParagrafo(): void {
    if (!this.soltos.length) return;
    const linhas: Trecho[][] = [[]];
    for (const t of this.soltos) {
      if (t.v === "\n") linhas.push([]);
      else linhas[linhas.length - 1].push(t);
    }
    this.soltos = [];
    for (const linha of linhas) {
      const pedacos = cortar(linha, 5000);
      if (!pedacos.length) continue;
      this.fecharLista();
      for (const texto of pedacos) this.blocos.push({ tipo: "paragrafo", texto });
    }
  }

  private fecharLista(): void {
    if (!this.lista) return;
    const { ordenada, itens } = this.lista;
    this.lista = null;
    for (const parte of emFatias(itens, 50)) {
      this.blocos.push({ tipo: "lista", itens: parte, ...(ordenada ? { ordenada: true as const } : {}) });
    }
  }

  /** Itens seguidos (os parágrafos de lista do Word) entram na mesma lista. */
  item(trechos: readonly Trecho[], ordenada: boolean): void {
    this.fecharParagrafo();
    const pedacos = cortar(numaLinha(trechos), 2000);
    if (!pedacos.length) return;
    if (this.lista && this.lista.ordenada !== ordenada) this.fecharLista();
    this.lista ??= { ordenada, itens: [] };
    for (const p of pedacos) this.lista.itens.push(p);
  }

  /** Antes de qualquer bloco que não é parágrafo nem item. */
  fechar(): void {
    this.fecharParagrafo();
    this.fecharLista();
  }

  celula(trechos: readonly Trecho[], max: number): string {
    const [primeiro = "", ...resto] = cortar(numaLinha(trechos), max);
    if (resto.length) this.cortados++;
    return primeiro;
  }

  /** O vídeo de dentro de item, citação ou célula espera o bloco fechar: entra depois do texto dele. */
  private videos: string[] = [];
  readonly solta = (t: Trecho): void => this.solto(t);

  video(href: string): void {
    this.videos.push(href);
  }

  despejarVideos(): void {
    if (!this.videos.length) return;
    this.fechar();
    for (const video of this.videos) this.blocos.push({ tipo: "video", video, capa: null, titulo: "" });
    this.videos = [];
  }

  tabela(linhas: Trecho[][][]): void {
    this.fechar();
    const [cabecalho, ...corpo] = linhas.map((celulas, n) => {
      // Passou de oito colunas: o resto vai para a última.
      const juntas = celulas.length > 8
        ? [...celulas.slice(0, 7), celulas.slice(7).flatMap((c) => [...c, { ...SEM_FORMATO, v: " " }])]
        : celulas;
      return juntas.map((c) => this.celula(c, n === 0 ? 120 : 500));
    });
    const fatias = corpo.length ? emFatias(corpo, 60) : [[]];
    for (const fatia of fatias) this.blocos.push({ tipo: "tabela", cabecalho, linhas: fatia });
  }

  pronto(): Colado {
    this.fechar();
    const demais = Math.max(0, this.blocos.length - BLOCOS_MAX);
    return { blocos: this.blocos.slice(0, BLOCOS_MAX), fotosFora: this.fotosFora, cortados: this.cortados + demais };
  }
}

// ------------------------------------------------------------------- ler o HTML

const atributo = (no: NoHtml, nome: string): string => no.getAttribute?.(nome) ?? "";
const nomeDe = (no: NoHtml): string => (no.nodeType === 1 ? no.nodeName.toUpperCase() : "");
const filhosDe = (no: NoHtml): NoHtml[] => Array.from(no.childNodes);
const ignorado = (no: NoHtml): boolean => FORA.has(nomeDe(no)) || /mso-list\s*:\s*ignore/i.test(atributo(no, "style"));

function estilo(style: string, propriedade: "font-weight" | "font-style"): string {
  return new RegExp(`(?:^|;)\\s*${propriedade}\\s*:\\s*([a-z0-9]+)`, "i").exec(style)?.[1].toLowerCase() ?? "";
}

/** O `href` colado: desfaz o redirecionamento do Google Docs e confere. */
function destino(bruto: string): string | null {
  let href = bruto;
  if (href.startsWith("https://www.google.com/url?")) {
    try {
      href = new URL(href).searchParams.get("q") ?? "";
    } catch {
      return null;
    }
  }
  // O destino de uma marca acaba no primeiro `)`.
  return linkSeguro(href.replaceAll(")", "%29"));
}

function formatoDe(no: NoHtml, de: Formato): Formato {
  const nome = nomeDe(no);
  let { b, i, href } = de;
  if (nome === "B" || nome === "STRONG") b = true;
  if (nome === "I" || nome === "EM") i = true;
  if (nome === "A") href = destino(atributo(no, "href"));
  const style = atributo(no, "style");
  // O estilo manda na tag: o Google Docs embrulha tudo num `<b style="font-weight:normal">`.
  const peso = estilo(style, "font-weight");
  if (peso) b = peso === "bold" || peso === "bolder" || Number(peso) >= 600;
  const inclinado = estilo(style, "font-style");
  if (inclinado) i = inclinado === "italic" || inclinado === "oblique";
  return { b, i, href };
}

/** O que fica fundo demais perde o formato, sem recursão. */
function textoFundo(no: NoHtml): string {
  const pilha = [no];
  let texto = "";
  while (pilha.length) {
    const n = pilha.pop()!;
    if (n.nodeType === 3) texto += n.nodeValue ?? "";
    else if (n.nodeType === 1 && !ignorado(n)) for (let i = n.childNodes.length - 1; i >= 0; i--) pilha.push(n.childNodes[i]);
  }
  return texto;
}

/**
 * O endereço de um `<iframe>` ou `<video>` colado, se a página souber tocá-lo. Só endereço completo: caminho relativo
 * viraria nome de site.
 */
function videoColado(no: NoHtml): string | null {
  const nome = nomeDe(no);
  if (nome !== "IFRAME" && nome !== "VIDEO") return null;
  const fonte = nome === "VIDEO" ? filhosDe(no).find((f) => nomeDe(f) === "SOURCE" && atributo(f, "src")) : undefined;
  const src = (atributo(no, "src") || (fonte ? atributo(fonte, "src") : "")).trim().replace(/^\/\//, "https://");
  if (!/^https?:\/\//i.test(src)) return null;
  // O código "com privacidade" do próprio YouTube usa outro domínio.
  return lerVideo(src.replace(/\/\/(?:www\.)?youtube-nocookie\.com\//i, "//www.youtube.com/"))?.href ?? null;
}

/**
 * Percorre o que está dentro de um nó e entrega o texto com formato. `abre` trata os elementos de bloco; devolver
 * `false` deixa o percurso seguir por dentro dele.
 */
function andar(
  m: Montagem,
  no: NoHtml,
  formato: Formato,
  fundo: number,
  sai: (t: Trecho) => void,
  abre: (filho: NoHtml, formato: Formato, fundo: number) => boolean,
): void {
  for (const filho of filhosDe(no)) {
    if (filho.nodeType === 3) sai({ ...formato, v: (filho.nodeValue ?? "").replace(/[\r\n]+/g, " ") });
    if (filho.nodeType !== 1) continue;
    const video = videoColado(filho);
    if (video) {
      m.video(video);
      if (sai === m.solta) m.despejarVideos();
    }
    if (ignorado(filho)) continue;
    const nome = nomeDe(filho);
    if (nome === "IMG") m.fotosFora++;
    else if (nome === "BR") sai({ ...formato, v: "\n" });
    else if (fundo >= FUNDO_MAX) sai({ ...formato, v: textoFundo(filho) });
    else {
      const novo = formatoDe(filho, formato);
      if (!abre(filho, novo, fundo + 1)) andar(m, filho, novo, fundo + 1, sai, abre);
    }
  }
}

/** Tudo o que há dentro, numa sequência só: os blocos de dentro viram espaço. */
function emLinha(m: Montagem, no: NoHtml, formato: Formato, fundo: number): Trecho[] {
  const trechos: Trecho[] = [];
  const sai = (t: Trecho) => trechos.push(t);
  const abre = (filho: NoHtml, f: Formato, d: number): boolean => {
    if (!DE_BLOCO.has(nomeDe(filho))) return false;
    sai({ ...SEM_FORMATO, v: " " });
    andar(m, filho, f, d, sai, abre);
    sai({ ...SEM_FORMATO, v: " " });
    return true;
  };
  andar(m, no, formato, fundo, sai, abre);
  return trechos;
}

/** Uma lista e as de dentro dela viram uma só. */
function itensDaLista(m: Montagem, no: NoHtml, formato: Formato, fundo: number, ordenada: boolean): void {
  let atual: Trecho[] = [];
  const fechaItem = () => {
    m.item(atual, ordenada);
    atual = [];
  };
  const sai = (t: Trecho) => atual.push(t);
  const abre = (filho: NoHtml, f: Formato, d: number): boolean => {
    const nome = nomeDe(filho);
    if (!DE_BLOCO.has(nome)) return false;
    const item = nome === "LI" || nome === "UL" || nome === "OL";
    if (item) fechaItem();
    else sai({ ...SEM_FORMATO, v: " " });
    andar(m, filho, f, d, sai, abre);
    if (item) fechaItem();
    return true;
  };
  andar(m, no, formato, fundo, sai, abre);
  fechaItem();
}

/** As linhas desta tabela (não as de uma tabela de dentro), cada uma com as suas células. */
function linhasDaTabela(no: NoHtml): NoHtml[][] {
  return filhosDe(no).flatMap((filho) => {
    const nome = nomeDe(filho);
    if (nome === "TR") return [filhosDe(filho).filter((c) => nomeDe(c) === "TD" || nomeDe(c) === "TH")];
    return nome === "THEAD" || nome === "TBODY" || nome === "TFOOT" ? linhasDaTabela(filho) : [];
  });
}

/** Parágrafo de lista do Word; o número no marcador diz se ela é numerada. */
function itemDoWord(no: NoHtml): { ordenada: boolean } | null {
  if (!/MsoListParagraph/.test(atributo(no, "class")) && !/mso-list\s*:/i.test(atributo(no, "style"))) return null;
  const marcador = filhosDe(no).find((f) => /mso-list\s*:\s*ignore/i.test(atributo(f, "style")));
  const texto = marcador ? filhosDe(marcador).map((f) => f.nodeValue ?? "").join("") : "";
  return { ordenada: /^\s*(?:\d+|[a-zA-Z])[.)]/.test(texto) };
}

/** O fluxo da página: cada elemento de bloco vira o bloco dele. */
function emFluxo(m: Montagem, raiz: NoHtml, formato: Formato, fundo: number): void {
  const sai = m.solta;
  const abre = (no: NoHtml, f: Formato, d: number): boolean => {
    const nome = nomeDe(no);
    if (!DE_BLOCO.has(nome)) return false;
    m.fecharParagrafo();
    const word = nome === "P" ? itemDoWord(no) : null;
    if (word) {
      m.item(emLinha(m, no, f, d), word.ordenada);
    } else if (/^H[1-6]$/.test(nome)) {
      m.fechar();
      const nivel = nome === "H1" || nome === "H2" ? 2 : 3;
      // Título já é forte: negrito dentro dele não vira marca.
      const trechos = numaLinha(emLinha(m, no, f, d)).map((t) => ({ ...t, b: false }));
      for (const texto of cortar(trechos, 200)) m.blocos.push({ tipo: "subtitulo", texto, nivel });
    } else if (nome === "UL" || nome === "OL") {
      m.fechar();
      itensDaLista(m, no, f, d, nome === "OL");
      m.fechar();
    } else if (nome === "BLOCKQUOTE") {
      m.fechar();
      for (const texto of cortar(numaLinha(emLinha(m, no, f, d)), 5000)) m.blocos.push({ tipo: "citacao", texto });
    } else if (nome === "TABLE") {
      const linhas = linhasDaTabela(no).filter((l) => l.length);
      // Uma coluna só é diagramação, não tabela.
      if (linhas.every((l) => l.length === 1)) andar(m, no, f, d, sai, abre);
      else m.tabela(linhas.map((l) => l.map((c) => emLinha(m, c, formatoDe(c, f), d))));
    } else {
      andar(m, no, f, d, sai, abre);
    }
    m.fecharParagrafo();
    m.despejarVideos();
    return true;
  };
  andar(m, raiz, formato, fundo, sai, abre);
}

export function htmlParaBlocos(raiz: NoHtml): Colado {
  const m = new Montagem();
  emFluxo(m, raiz, SEM_FORMATO, 0);
  return m.pronto();
}

/** Texto sem HTML: cada linha é um parágrafo; `-`, `•` e `1.` viram lista. */
export function textoParaBlocos(plain: string): Colado {
  const m = new Montagem();
  for (const bruta of plain.split(/\r\n?|\n/)) {
    const linha = bruta.trim();
    const item = /^(?:[-•*·]|(\d{1,3})[.)])\s+(.*)$/.exec(linha);
    if (item) m.item([{ ...SEM_FORMATO, v: item[2] }], item[1] !== undefined);
    else if (linha) {
      m.solto({ ...SEM_FORMATO, v: linha });
      m.fecharParagrafo();
    }
  }
  return m.pronto();
}
