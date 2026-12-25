/**
 * O que a lista e o artigo têm em volta: barra do topo, fecho, rodapé, barra fixa e a caixa de quem escreve. Tudo lê de
 * `m`, o contexto da página do blog, que no artigo é `c.moldura`. Os cartões de artigo também moram aqui.
 */
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { valorDe } from "../campos";
import { enderecoEmUmaLinha, logoSobre } from "../marca";
import { ancora, imagemDaFoto, itens, logoDoInicio, parte, texto, textoCru } from "../partes";
import type { ArtigoNaLista, ContextoDaPagina, ValorDeLink } from "../tipos";
import { diaDoCalendario, diaPorExtenso } from "./artigos";
import { SIMBOLOS, ZAP } from "./icones";

const linkDe = (c: ContextoDaPagina, campo: string) => valorDe(c.conteudo, campo) as ValorDeLink | null;
export const nomeDaLoja = (m: ContextoDaPagina) => m.marca.nome || "nossa loja";
/** O título da página do blog, inteiro. */
export const nomeDoBlog = (m: ContextoDaPagina) =>
  [textoCru(m.conteudo, "titulo"), textoCru(m.conteudo, "titulo_destaque")].filter(Boolean).join(" ") || "Blog";
const seta = '<i aria-hidden="true">→</i>';

export function logo(m: ContextoDaPagina): string {
  const id = logoSobre(m.marca, "claro");
  const img = id
    ? imagemDaFoto(
      { src: `/_next/image?url=${encodeURIComponent(`/api/p/media/${id}`)}&w=384&q=75`, alt: nomeDaLoja(m), foco: "" },
      { sizes: "96px", carregamento: "normal", largura: 364, altura: 166 },
    )
    : "";
  return img || `<b>${escapeHtml(nomeDaLoja(m))}</b>`;
}

/** O botão que fala com a loja: o destino de `contato`, com o rótulo que a seção pedir. */
function contato(m: ContextoDaPagina, classe: string, rotulo: string, extra = ""): string {
  if (!rotulo) return "";
  return ancora(m, linkDe(m, "contato"), { classe }, `${ZAP}<span>${rotulo}</span>${extra}`);
}

export function topo(m: ContextoDaPagina): string {
  const menu = itens(m, "menu")
    .map((i) => {
      const destino = valorDe(i, "destino") as ValorDeLink | null;
      const a = textoCru(i, "nome") ? ancora(m, destino, {}, texto(i, "nome")) : "";
      return destino?.tipo === "pagina" && destino.caminho === "/blog" ? a.replace("<a", '<a aria-current="page"') : a;
    })
    .join("");
  const nome = escapeHtml(nomeDaLoja(m));
  const marca = logoDoInicio(m, "logo", logo(m)).replace('class="logo"', () => `class="logo" aria-label="${nome}, página inicial"`);
  const rotulo = texto(m.conteudo, "contato_botao");
  const botao = contato(m, "pill-zap", rotulo).replace("<a", () => `<a aria-label="${rotulo} no WhatsApp"`);
  return parte(m, "topo", { tag: "header", classe: "topo" },
    `<div class="in">${marca}${menu ? `<nav class="nav-blog" aria-label="Seções do site">${menu}</nav>` : ""}${botao}</div>`);
}

/** A foto redonda e o nome de quem escreve, na linha de cada artigo. */
/** `foto`: a do artigo, ou null para nenhuma; sem isto, a do blog. */
export function linhaDoArtigo(
  m: ContextoDaPagina,
  a: { autor: string; publicadoEm: string | null; minutos: number; foto?: ReturnType<ContextoDaPagina["foto"]> },
): string {
  const foto = a.foto === undefined ? m.foto("autor_foto") : a.foto;
  const rosto = foto ? imagemDaFoto({ ...foto, alt: "" }, { sizes: "30px", carregamento: "lazy", largura: 30, altura: 30 }) : "";
  const autor = a.autor || textoCru(m.conteudo, "autor_nome") || nomeDaLoja(m);
  const quando = a.publicadoEm
    ? `<time datetime="${diaDoCalendario(a.publicadoEm)}">${diaPorExtenso(a.publicadoEm)}</time>`
    : "";
  return `<div class="meta"><span class="autor-mini">${rosto}Por <b>${escapeHtml(autor)}</b></span>${quando}<span>${a.minutos} min de leitura</span></div>`;
}

/** Cartão de um artigo na grade; `destaque` é o primeiro da lista. Sem link (página fora do ar), não sai. */
/** `curto` (início da loja): só foto, categoria, título e o convite. */
export function cartao(c: ContextoDaPagina, a: ArtigoNaLista, o: { destaque?: boolean; botao: string; curto?: true }): string {
  const m = c.moldura;
  const capa = c.fotoDoValor(a.capa);
  const foto = capa
    ? imagemDaFoto({ ...capa, alt: "" }, o.destaque
      ? { sizes: "(min-width:860px) 55vw, 100vw", carregamento: "prioridade", largura: 1200, altura: 900 }
      : { sizes: "(min-width:700px) 360px, 100vw", carregamento: "lazy", largura: 900, altura: 675 })
    : "";
  const miolo =
    (a.categoria ? `<span class="cat">${escapeHtml(a.categoria)}</span>` : "") +
    `<h3>${escapeHtml(a.titulo)}</h3>${o.curto ? "" : `${a.texto ? `<p>${escapeHtml(a.texto)}</p>` : ""}${linhaDoArtigo(m, { ...a, foto: a.autorFoto ? c.fotoDoValor(a.autorFoto) : undefined })}`}` +
    `<span class="ler">${escapeHtml(o.botao)} ${seta}</span>`;
  return ancora(c, { tipo: "pagina", caminho: a.caminho }, { classe: o.destaque ? "destaque rv" : "post-card rv" },
    `<div class="foto">${foto}</div>${o.destaque ? `<div class="texto">${miolo}</div>` : miolo}`);
}

/** O miolo da caixa de quem escreve; tudo já em HTML. */
function caixaDoAutor(o: { foto: ReturnType<ContextoDaPagina["foto"]>; rotulo: string; nome: string; sobre: string; link: string }): string {
  const foto = imagemDaFoto(o.foto, { sizes: "72px", carregamento: "lazy", largura: 72, altura: 72 });
  return `${foto}<div>${o.rotulo ? `<small>${o.rotulo}</small>` : ""}<b>${o.nome}</b>${o.sobre ? `<p>${o.sobre}</p>` : ""}${o.link ? `<p>${o.link}</p>` : ""}</div>`;
}

function linkDoAutor(m: ContextoDaPagina): string {
  const rotulo = texto(m.conteudo, "autor_link_texto");
  return rotulo ? ancora(m, linkDe(m, "autor_link"), {}, `${rotulo} →`) : "";
}

export function autor(m: ContextoDaPagina): string {
  const sobre = texto(m.conteudo, "autor_texto");
  if (!sobre && !textoCru(m.conteudo, "autor_nome")) return "";
  return parte(m, "autor", { tag: "aside", classe: "autor rv" }, caixaDoAutor({
    foto: m.foto("autor_foto"), rotulo: texto(m.conteudo, "autor_rotulo"),
    nome: texto(m.conteudo, "autor_nome") || escapeHtml(nomeDaLoja(m)), sobre, link: linkDoAutor(m),
  }));
}

/** O artigo tem autor próprio quando escreve a foto, o rótulo ou o texto de quem escreveu; o nome sozinho não basta. */
export function autorProprio(c: ContextoDaPagina): { proprio: boolean; outro: boolean } {
  const nome = textoCru(c.conteudo, "autor").trim();
  return {
    proprio: Boolean(valorDe(c.conteudo, "autor_foto") || textoCru(c.conteudo, "autor_rotulo").trim() || textoCru(c.conteudo, "autor_texto").trim()),
    /** Outra pessoa que não a do blog: o texto, a foto e o link do blog não são dela. */
    outro: nome !== "" && nome !== textoCru(c.moldura.conteudo, "autor_nome").trim(),
  };
}

/** A caixa no fim do artigo: a do blog, ou a do próprio artigo (editada na parte "fim" dele). */
export function autorDoArtigo(c: ContextoDaPagina): { html: string; doBlog: boolean } {
  const m = c.moldura;
  const { proprio, outro } = autorProprio(c);
  if (!proprio) return { html: autor(m), doBlog: true };
  const sobre = textoCru(c.conteudo, "autor_texto").trim();
  const html = caixaDoAutor({
    foto: c.foto("autor_foto") ?? (outro ? null : m.foto("autor_foto")),
    rotulo: texto(c.conteudo, "autor_rotulo").trim() || texto(m.conteudo, "autor_rotulo"),
    nome: texto(c.conteudo, "autor") || texto(m.conteudo, "autor_nome") || escapeHtml(nomeDaLoja(m)),
    sobre: sobre ? escapeHtml(sobre).replace(/\n/g, "<br>") : outro ? "" : texto(m.conteudo, "autor_texto"),
    link: sobre || outro ? "" : linkDoAutor(m),
  });
  return { html: parte(c, "fim", { tag: "aside", classe: "autor rv" }, html), doBlog: false };
}

/** `botoes` e `classe`: o início da loja usa os botões e o desenho dele. */
export function fecho(m: ContextoDaPagina, o: { classe?: string; principal?: string; segundo?: string } = {}): string {
  const titulo = texto(m.conteudo, "fecho_titulo");
  if (!titulo) return "";
  const fotos = itens(m, "fecho_fotos")
    .map((_f, i) => imagemDaFoto(m.foto(`fecho_fotos.${i}.foto`), { sizes: "(min-width:860px) 270px, 50vw", carregamento: "lazy", largura: 720, altura: 900 }))
    .filter(Boolean)
    .map((img) => `<div class="moldura rv">${img}</div>`)
    .join("");
  const selo = texto(m.conteudo, "fecho_selo");
  const lead = texto(m.conteudo, "fecho_texto");
  const principal = o.principal ?? contato(m, "btn-zap", texto(m.conteudo, "fecho_botao"), '<i aria-hidden="true">↗</i>');
  const segundo = o.segundo ?? (textoCru(m.conteudo, "fecho_botao2")
    ? ancora(m, linkDe(m, "fecho_destino2"), { classe: "btn-2" }, texto(m.conteudo, "fecho_botao2"))
    : "");
  const links = itens(m, "fecho_links")
    .map((i) => (textoCru(i, "nome") ? ancora(m, valorDe(i, "destino") as ValorDeLink | null, {}, texto(i, "nome")) : ""))
    .join("");
  return parte(m, "fecho", { tag: "section", classe: o.classe ?? "b-fecho escuro" },
    `<div class="in">${fotos ? `<div class="fotos">${fotos}</div>` : ""}<div>${selo ? `<span class="eyebrow">${selo}</span>` : ""}` +
    `<h2 id="fecho-t">${titulo}</h2>${lead ? `<p class="lead">${lead}</p>` : ""}` +
    `${principal || segundo ? `<div class="ctas">${principal}${segundo}</div>` : ""}${links ? `<p class="links-2">${links}</p>` : ""}</div></div>`,
  ).replace("<section ", '<section aria-labelledby="fecho-t" ');
}

const cnpjFormatado = (cnpj: string) => cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5");

/** `extra` (uma linha a mais, já em HTML): para quem usa o mesmo rodapé fora do blog. */
export function rodape(m: ContextoDaPagina, o: { extra?: string } = {}): string {
  const razao = texto(m.conteudo, "razao_social") || escapeHtml(nomeDaLoja(m));
  const cnpj = m.marca.cnpj ? `CNPJ ${escapeHtml(cnpjFormatado(m.marca.cnpj))}` : "";
  const endereco = escapeHtml(enderecoEmUmaLinha(m.marca));
  const blog = textoCru(m.conteudo, "rodape_blog") ? ancora(m, { tipo: "pagina", caminho: "/blog" }, {}, texto(m.conteudo, "rodape_blog")) : "";
  const politicas = m.marca.politicas.map((p) =>
    ancora(m, p.url.startsWith("/") ? { tipo: "pagina", caminho: p.url } : { tipo: "url", url: p.url }, {}, escapeHtml(p.nome)));
  const links = [blog, ...politicas].filter(Boolean).join(" · ");
  return parte(m, "rodape", { tag: "footer" },
    `<div class="in"><p>${[`<b>${razao}</b>`, cnpj].filter(Boolean).join(" · ")}</p>${endereco ? `<p>${endereco}</p>` : ""}${links ? `<p>${links}</p>` : ""}${o.extra ?? ""}</div>`);
}

/** `botao` e `titulo` já em HTML. */
export function barraFixa(m: ContextoDaPagina, o: { botao?: string; titulo?: string } = {}): string {
  const botao = o.botao ?? contato(m, "btn-zap", texto(m.conteudo, "barra_botao"));
  const titulo = texto(m.conteudo, "barra_titulo") || (o.titulo ?? "");
  if (!botao) return "";
  // Cada pedaço fica inteiro na linha; o separador anda junto do que vem antes.
  const pedacos = textoCru(m.conteudo, "barra_texto").split(" · ");
  const sob = pedacos.filter(Boolean).map((t, i, todos) => `<span>${escapeHtml(t)}${i < todos.length - 1 ? " ·" : ""}</span>`).join(" ");
  return parte(m, "barra", { tag: "div", classe: "barra off", id: "barra" },
    `<div class="in"><div class="pr">${titulo ? `<b>${titulo}</b>` : ""}${sob ? `<small>${sob}</small>` : ""}</div>${botao}</div>`);
}

/** Do fim do `<main>` até o fim do corpo. */
export const pe = (m: ContextoDaPagina): string => `${rodape(m)}${barraFixa(m)}${SIMBOLOS}`;

