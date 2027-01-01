/**
 * Os blocos do texto de um artigo, com as classes do desenho. Todo texto passa por `marcasEmHtml`; nada da loja entra
 * cru.
 */
import { lerVideo } from "@/lib/bio/video";
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { nomeDoSku, reais } from "../catalogo/produtos";
import { PEDACO_RE } from "../caminho";
import { trocarLojaEMes } from "../contexto";
import { ancora, destinoDoLink, imagemDaFoto, imagemDoProduto, textoCru } from "../partes";
import { ancorasDosSubtitulos, blocoVazio } from "../rico/blocos";
import { marcasEmHtml, textoPuro, ZAP_DA_LOJA } from "../rico/marcas";
import { precoDeVenda } from "../sacola/conferir";
import type { BlocoRico, ContextoDaPagina, ProdutoNaPagina, ValorDeLink } from "../tipos";
import { ZAP } from "./icones";

type Bloco<T extends BlocoRico["tipo"]> = Extract<BlocoRico, { tipo: T }>;

/** Ids que a página já usa: um subtítulo com o mesmo nome ganha um final. */
const DA_PAGINA = new Set(["progresso", "indice-t", "rel-t", "fecho-t", "barra", "wa"]);

/** Codificação que não se lê (escrita à mão) vale como sem mensagem. */
function mensagemDoDestino(codificada: string): string {
  try {
    return decodeURIComponent(codificada);
  } catch {
    return "";
  }
}

/**
 * O destino de um link escrito no texto. Endereço da loja que não está no ar vira texto, sem travar a publicação:
 * artigo importado cita outro que ainda não veio.
 */
export function destinoNoTexto(c: ContextoDaPagina, destino: string): string | null {
  // `whatsapp://send?…`, o formato antigo, segue como foi escrito.
  if (destino.startsWith(ZAP_DA_LOJA) && !destino.startsWith(`${ZAP_DA_LOJA}//`)) {
    // A mensagem vem codificada: as marcas dela só aparecem aqui.
    const mensagem = trocarLojaEMes(mensagemDoDestino(destino.slice(ZAP_DA_LOJA.length)), c.marca);
    return destinoDoLink(c, { tipo: "whatsapp", mensagem });
  }
  if (!destino.startsWith("/") || /^\/[rc]\//.test(destino)) return destino;
  const corte = destino.search(/[?#]/);
  const caminho = corte < 0 ? destino : destino.slice(0, corte);
  const resto = corte < 0 ? "" : destino.slice(corte);
  const daPagina = (p: string) => destinoDoLink(c, { tipo: "pagina", caminho: p });
  let url = daPagina(caminho);
  // `/catalogo/<categoria>` e `/produto/<slug>` são atendidos pela página de cima.
  const filho = url ? null : /^(\/(?:catalogo|produto))\/([^/]+)$/.exec(caminho);
  if (filho && PEDACO_RE.test(filho[2])) {
    // Produto segue a regra do botão: só com a página de produto no ar em `/produto`.
    const deCima = filho[1] === "/produto" ? null : c.noAr(filho[1]);
    url = filho[1] === "/produto" ? destinoDoLink(c, { tipo: "produto", slug: filho[2] }) : deCima && c.endereco(`${deCima}/${filho[2]}`);
  }
  return url && `${url}${resto}`;
}

export const marcado = (c: ContextoDaPagina, t: string): string => marcasEmHtml(t, (d) => destinoNoTexto(c, d));
/** O mesmo, num texto corrido: a quebra de linha digitada aparece (o texto já saiu escapado). */
export const emLinhas = (c: ContextoDaPagina, t: string): string => marcado(c, t).replace(/\n/g, "<br>");

export type EntradaDoIndice = { id: string; html: string };

const numero = (t: string | undefined) => Number(/\d{1,6}/.exec((t ?? "").replaceAll(".", ""))?.[0] ?? 0);

const visivel = (c: ContextoDaPagina, sku: string): ProdutoNaPagina | undefined =>
  c.produtos.find((p) => p.sku === sku && p.vitrine.visivel);

/** O preço de cada peça no primeiro cartão que diz quantas vêm: é contra ele que os outros economizam. */
function precoBase(c: ContextoDaPagina, blocos: readonly BlocoRico[]): { bloco: BlocoRico; unidade: number } | null {
  for (const b of blocos) {
    if (b.tipo !== "produto") continue;
    const p = visivel(c, b.sku);
    const pecas = numero(b.pecas);
    if (p && pecas) return { bloco: b, unidade: precoDeVenda(p) / pecas };
  }
  return null;
}

function fotoDoCartao(c: ContextoDaPagina, b: Bloco<"produto">, p: ProdutoNaPagina | undefined): string {
  const tamanho = { largura: 720, altura: 1280, carregamento: "lazy" as const, sizes: "(min-width:620px) 136px, 88px" };
  const sua = c.fotoDoValor(b.foto ?? null);
  if (sua) return imagemDaFoto({ ...sua, alt: sua.alt || (p ? nomeDoSku(p) : "") }, tamanho);
  return p?.fotos[0] ? imagemDoProduto({ url: p.fotos[0].url, alt: nomeDoSku(p) }, tamanho) : "";
}

/** `antes` = o nome do produto, no botão compacto. */
function botaoDoProduto(c: ContextoDaPagina, p: ProdutoNaPagina, total: number, antes = ""): string {
  if (!p.temEstoque) return antes ? "" : '<span class="acabou">Acabou</span>';
  const comNome = (rotulo: string) =>
    antes ? `<span>${antes} · <span class="rotulo">${rotulo}</span></span>` : `<span class="rotulo">${rotulo}</span>`;
  const rotulo = comNome(escapeHtml(textoCru(c.conteudo, "produto_botao") || "Comprar por {preco}").replaceAll("{preco}", () => `<span class="preco">${reais(total)}</span>`));
  if (c.modo === "previa") return `<a class="btn-comprar">${rotulo}</a>`;
  const link = c.venda && Object.hasOwn(c.venda.links, p.sku) ? c.venda.links[p.sku] : null;
  if (link) return `<a class="btn-comprar" href="${escapeHtml(link)}" data-girumo-produto="${escapeHtml(p.sku)}">${rotulo}</a>`;
  const zap: ValorDeLink = { tipo: "whatsapp", mensagem: `Olá! Tenho interesse em ${nomeDoSku(p)}.` };
  return ancora(c, zap, { classe: "btn-comprar" }, comNome("Pedir pelo WhatsApp"));
}

/** "" quando o produto saiu do catálogo ou foi escondido; na prévia, o lugar dele fica. */
function cartaoDoProduto(c: ContextoDaPagina, b: Bloco<"produto">, base: ReturnType<typeof precoBase>, tag: "h2" | "h3"): string {
  const p = visivel(c, b.sku);
  if (!p && c.modo !== "previa") return "";
  const total = p ? precoDeVenda(p) : 0;
  const pecas = numero(b.pecas);
  const unidade = escapeHtml(textoCru(c.conteudo, "produto_unidade"));
  const inteiro = escapeHtml(textoCru(c.conteudo, "produto_inteiro"));
  const preco = !p ? "" : pecas
    ? `<p class="kit-site-preco"><b>${reais(total / pecas)}</b> ${unidade} · <span>${reais(total)}</span> ${inteiro}</p>`
    : `<p class="kit-site-preco"><b>${reais(total)}</b></p>`;
  const economia = p && pecas && base && base.bloco !== b ? Math.round(base.unidade * pecas * 100) - Math.round(total * 100) : 0;
  const foto = fotoDoCartao(c, b, p);
  const quantidade = b.quantidade?.trim() || p?.vitrine.resumo;
  return (
    `<article class="kit-site${foto ? "" : " sem-foto"} rv">${foto}<div class="kit-site-txt"><${tag}>${escapeHtml(p ? nomeDoSku(p) : "Produto")}</${tag}>` +
    (quantidade ? `<p class="kit-site-qtd">${escapeHtml(quantidade)}</p>` : "") +
    preco +
    (economia > 0 ? `<p class="kit-site-eco">Economize ${reais(economia / 100)}</p>` : "") +
    (b.texto ? `<p>${marcado(c, b.texto)}</p>` : "") +
    (p ? botaoDoProduto(c, p, total) : "") +
    "</div></article>"
  );
}

function botaoCompacto(c: ContextoDaPagina, b: Bloco<"produto">): string {
  const p = visivel(c, b.sku);
  return p ? botaoDoProduto(c, p, precoDeVenda(p), escapeHtml(nomeDoSku(p))) : "";
}

/** A foto como link para ela grande; na prévia, sem endereço. */
function queAbreMaior(c: ContextoDaPagina, foto: Bloco<"foto">["foto"], f: { alt: string }, img: string): string {
  // O arquivo, e não `/_next/image`: aquele responde com `Content-Disposition: attachment`, e o toque baixaria a foto.
  const destino = c.modo === "previa" || !foto || !("midia" in foto) ? "" : ` href="/api/p/media/${escapeHtml(foto.midia)}" target="_blank" rel="noopener"`;
  const alt = f.alt.trim();
  return `<a${destino} aria-label="${escapeHtml(`Abrir a foto maior${alt ? `: ${alt}` : ""}`)}">${img}</a>`;
}

/** A foto em `<figure>`; "" sem foto, para não sobrar moldura vazia. */
function figura(c: ContextoDaPagina, b: Bloco<"foto">): string {
  const f = c.fotoDoValor(b.foto);
  if (!f) return "";
  const img = imagemDaFoto(f, {
    largura: 1200, altura: b.meia ? 900 : 800, carregamento: "lazy",
    sizes: b.meia ? "(min-width:620px) 340px, 100vw" : "(min-width:1000px) 700px, 100vw",
  });
  return `<figure class="rv">${b.ampliar ? queAbreMaior(c, b.foto, f, img) : img}${b.legenda ? `<figcaption>${marcado(c, b.legenda)}</figcaption>` : ""}</figure>`;
}

/**
 * A capa do vídeo; o vídeo só é pedido no toque (`script.ts`), e sem JavaScript a capa é um link para ele. "" sem vídeo
 * que a página toque ou sem capa.
 */
function video(c: ContextoDaPagina, b: Bloco<"video">): string {
  const lido = lerVideo(b.video);
  const capa = c.fotoDoValor(b.capa);
  if (!lido || !capa) return "";
  const deitado = lido.video.tipo === "player" && !lido.video.emPe;
  const img = imagemDaFoto(capa, {
    largura: deitado ? 1280 : 720, altura: deitado ? 720 : 1280, carregamento: "lazy",
    sizes: deitado ? "(min-width:1000px) 700px, 100vw" : "(min-width:420px) 380px, 100vw",
  });
  const titulo = escapeHtml(b.titulo);
  const toque = c.modo === "previa" ? "" :
    ` href="${escapeHtml(lido.href)}" target="_blank" rel="noopener" data-video="${escapeHtml(lido.video.src)}" data-tipo="${lido.video.tipo}" data-titulo="${titulo}"`;
  return (
    `<div class="video-bloco rv${deitado ? " deitado" : ""}"><a class="video-toque"${toque} aria-label="Assistir ao vídeo${titulo ? `: ${titulo}` : ""}">${img}` +
    `<span class="video-texto"><i aria-hidden="true">▶</i>${titulo ? `<b>${titulo}</b>` : ""}${b.texto ? `<small>${escapeHtml(b.texto)}</small>` : ""}</span></a></div>`
  );
}

/** Item ou linha em branco não vai para a página. */
const escrito = (t: string) => t.trim() !== "";
const preenchida = (linha: readonly string[]) => linha.some(escrito);

function tabela(c: ContextoDaPagina, b: Bloco<"tabela">): string {
  const celula = (tag: "th" | "td", t: string) => `<${tag}>${emLinhas(c, t)}</${tag}>`;
  const linha = (tag: "th" | "td", celulas: readonly string[]) => `<tr>${celulas.map((t) => celula(tag, t)).join("")}</tr>`;
  const cabeca = b.cabecalho.some((t) => t.trim()) ? `<thead>${linha("th", b.cabecalho)}</thead>` : "";
  return `<div class="tabela-rolo rv" tabindex="0" role="region" aria-label="Tabela"><table>${cabeca}<tbody>${b.linhas.filter(preenchida).map((l) => linha("td", l)).join("")}</tbody></table></div>`;
}

/** Na etiqueta, `texto | detalhe` põe o detalhe embaixo, menor. */
function caixa(c: ContextoDaPagina, b: Bloco<"caixa">, tag: "h2" | "h3"): string {
  const titulo = marcado(c, b.titulo);
  if (b.estilo !== "etiqueta") {
    return `<aside class="nota${b.estilo === "azul" ? " azul" : ""} rv">${titulo ? `<b class="t">${titulo}</b>` : ""}${b.itens.filter(escrito).map((i) => `<p>${emLinhas(c, i)}</p>`).join("")}</aside>`;
  }
  const itens = b.itens.filter(escrito).map((i) => {
    const corte = i.indexOf(" | ");
    return corte < 0 ? `<li>${marcado(c, i)}</li>` : `<li>${marcado(c, i.slice(0, corte))}<small>${marcado(c, i.slice(corte + 3))}</small></li>`;
  });
  return `<aside class="kraft rv">${titulo ? `<${tag}>${titulo}</${tag}>` : ""}${itens.length ? `<ul>${itens.join("")}</ul>` : ""}</aside>`;
}

/** O convite do meio do texto, escrito na parte `chamada`; "" sem título. */
function chamada(c: ContextoDaPagina): string {
  const t = (campo: string) => escapeHtml(textoCru(c.conteudo, campo));
  if (c.escondidas.includes("chamada") || !t("chamada_titulo")) return "";
  const m = c.moldura;
  const zap = t("chamada_botao")
    ? ancora(m, (m.conteudo.contato as ValorDeLink | undefined) ?? { tipo: "whatsapp" }, { classe: "btn-zap" }, `${ZAP}<span>${t("chamada_botao")}</span>`)
    : "";
  const destino = c.conteudo.chamada_destino2 as ValorDeLink | undefined;
  const segundo = t("chamada_botao2") && destino ? ancora(c, destino, { classe: "btn-2" }, t("chamada_botao2")) : "";
  return (
    `<aside class="cta-meio rv" data-parte="chamada"><div><p class="t">${t("chamada_titulo")}</p>${t("chamada_texto") ? `<p>${t("chamada_texto")}</p>` : ""}</div>` +
    `${zap || segundo ? `<div class="acoes">${zap}${segundo}</div>` : ""}</aside>`
  );
}

/** Quantos blocos seguidos a partir de `i` passam no teste. */
function seguidos(blocos: readonly BlocoRico[], i: number, passa: (b: BlocoRico) => boolean): BlocoRico[] {
  let fim = i;
  while (fim < blocos.length && passa(blocos[fim])) fim++;
  return blocos.slice(i, fim);
}

export function blocosDoArtigo(c: ContextoDaPagina, todos: readonly BlocoRico[]): { html: string; indice: EntradaDoIndice[] } {
  // Bloco sem nada escrito não vai para a página nem para o índice.
  const blocos = todos.filter((b) => !blocoVazio(b));
  const ancoras = ancorasDosSubtitulos(blocos);
  const base = precoBase(c, blocos);
  const indice: EntradaDoIndice[] = [];
  const saida: string[] = [];
  let temH2 = false;
  let perguntas = 0;
  /** Sem um `<h2>` antes, o nível 3 pularia do título da página. */
  const nivel = (): "h2" | "h3" => (temH2 ? "h3" : "h2");

  for (let i = 0; i < blocos.length; i++) {
    const b = blocos[i];
    switch (b.tipo) {
      case "paragrafo":
        saida.push(`<p>${emLinhas(c, b.texto)}</p>`);
        break;
      case "subtitulo": {
        const nome = ancoras.get(i)!;
        const id = DA_PAGINA.has(nome) ? `${nome}-secao` : nome;
        const miolo = marcado(c, b.texto);
        if (b.nivel === 3) {
          const tag = nivel();
          saida.push(`<${tag} id="${id}"${tag === "h2" ? ' class="nivel-3"' : ""}>${miolo}</${tag}>`);
        } else {
          temH2 = true;
          indice.push({ id, html: escapeHtml(textoPuro(b.texto)) });
          saida.push(`<h2 id="${id}">${miolo}</h2>`);
        }
        break;
      }
      case "citacao":
        saida.push(`<blockquote><p>${emLinhas(c, b.texto)}</p>${b.autor ? `<cite>${marcado(c, b.autor)}</cite>` : ""}</blockquote>`);
        break;
      case "lista": {
        const tag = b.ordenada ? "ol" : "ul";
        saida.push(`<${tag}>${b.itens.filter(escrito).map((t) => `<li>${marcado(c, t)}</li>`).join("")}</${tag}>`);
        break;
      }
      case "foto": {
        const grupo = b.meia ? (seguidos(blocos, i, (x) => x.tipo === "foto" && x.meia === true) as Bloco<"foto">[]) : [b];
        i += grupo.length - 1;
        const figuras = grupo.map((f) => figura(c, f)).filter(Boolean);
        saida.push(figuras.length > 1 ? `<div class="duas">${figuras.join("")}</div>` : (figuras[0] ?? ""));
        break;
      }
      case "video":
        saida.push(video(c, b));
        break;
      case "tabela":
        saida.push(tabela(c, b));
        break;
      case "produto": {
        const compacto = b.compacto === true;
        const grupo = seguidos(blocos, i, (x) => x.tipo === "produto" && (x.compacto === true) === compacto) as Bloco<"produto">[];
        i += grupo.length - 1;
        const cartoes = c.escondidas.includes("produtos")
          ? ""
          : grupo.map((p) => (compacto ? botaoCompacto(c, p) : cartaoDoProduto(c, p, base, nivel()))).join("");
        if (cartoes) saida.push(`<div class="${compacto ? "kits-botoes" : "kits-site"}">${cartoes}</div>`);
        break;
      }
      case "caixa":
        saida.push(caixa(c, b, nivel()));
        break;
      case "chamada":
        saida.push(chamada(c));
        break;
      case "pergunta": {
        const grupo = seguidos(blocos, i, (x) => x.tipo === "pergunta") as Bloco<"pergunta">[];
        i += grupo.length - 1;
        // A primeira pergunta do artigo já vem aberta.
        const caixas = grupo.map((q) =>
          `<details class="rv"${perguntas++ ? "" : " open"}><summary>${marcado(c, q.pergunta)}</summary><p>${emLinhas(c, q.resposta)}</p></details>`);
        saida.push(`<div class="faq">${caixas.join("")}</div>`);
        break;
      }
    }
  }
  return { html: saida.join("\n"), indice };
}
