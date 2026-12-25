/** Um artigo do blog: título e capa, resumo, índice, o texto em blocos, quem escreveu e o que ler depois. */
import { urlDaImagem } from "@/lib/bio/render/partes";
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { valorDe } from "../campos";
import { ancora, imagemDaFoto, itens, parte, textoCru } from "../partes";
import type { BlocoRico, ContextoDaPagina, Modelo } from "../tipos";
import { minutosDoArtigo, palavrasDoArtigo, relacionadosDoArtigo } from "./artigos";
import { blocosDoArtigo, marcado, type EntradaDoIndice } from "./blocos";
import { PARTES_DO_ARTIGO } from "./campos-artigo";
import { CSS } from "./css";
import { EXEMPLO_DO_ARTIGO } from "./exemplo";
import { ELO, ZAP } from "./icones";
import { modeloBlog } from "./lista";
import { autorDoArtigo, autorProprio, cartao, fecho, nomeDaLoja, pe, topo, linhaDoArtigo } from "./moldura";
import { SCRIPT } from "./script";

const ESQUEMA = "https://schema.org";
const cru = (c: ContextoDaPagina, campo: string) => textoCru(c.conteudo, campo);
const t = (c: ContextoDaPagina, campo: string) => escapeHtml(cru(c, campo));

const quemEscreveu = (c: ContextoDaPagina) => cru(c, "autor") || textoCru(c.moldura.conteudo, "autor_nome") || nomeDaLoja(c.moldura);

const minutos = (c: ContextoDaPagina) => minutosDoArtigo(c.conteudo);

/** "Início" e "Blog": o nome fica, o link só com a página no ar. */
const passo = (c: ContextoDaPagina, caminho: string, nome: string) =>
  ancora(c, { tipo: "pagina", caminho }, {}, nome) || `<span>${nome}</span>`;

function cabecalho(c: ContextoDaPagina): string {
  const titulo = t(c, "titulo");
  const sub = cru(c, "sub") ? marcado(c, cru(c, "sub")) : t(c, "texto");
  const capa = imagemDaFoto(c.foto("capa"), { sizes: "(min-width:900px) 46vw, 100vw", carregamento: "prioridade", largura: 1200, altura: 900 });
  const trilha = `<nav class="trilha" aria-label="Você está em"><ol><li>${passo(c, "/", "Início")}</li><li>${passo(c, "/blog", "Blog")}</li><li aria-current="page">${titulo}</li></ol></nav>`;
  // Sem foto própria e sendo outra pessoa, o rosto do blog não serve; `undefined` deixa o do blog.
  const { proprio, outro } = autorProprio(c);
  const rosto = c.foto("autor_foto") ?? (proprio && outro ? null : undefined);
  const linha = linhaDoArtigo(c.moldura, { autor: cru(c, "autor"), publicadoEm: c.datas?.publicadoEm ?? null, minutos: minutos(c), foto: rosto });
  return parte(c, "cabecalho", { tag: "header", classe: "p-hero" },
    `<div class="in"><div>${trilha}${t(c, "categoria") ? `<span class="cat">${t(c, "categoria")}</span>` : ""}<h1>${titulo}</h1>` +
    `${sub ? `<p class="sub">${sub}</p>` : ""}${linha}</div>${capa ? `<div class="moldura capa">${capa}</div>` : ""}</div>`);
}

function indice(c: ContextoDaPagina, entradas: readonly EntradaDoIndice[]): string {
  if (!entradas.length) return "";
  const lista = entradas.map((e) => `<li><a href="#${e.id}">${e.html}</a></li>`).join("");
  return `<nav class="indice" aria-labelledby="indice-t"><details><summary id="indice-t">${t(c, "indice_titulo") || "Neste artigo"}</summary><ol>${lista}</ol></details></nav>`;
}

function resumo(c: ContextoDaPagina): string {
  const topicos = itens(c, "topicos").map((i) => textoCru(i, "texto")).filter((x) => x.trim()).map((x) => `<li>${marcado(c, x)}</li>`);
  if (!topicos.length) return "";
  const titulo = t(c, "resumo_titulo");
  return parte(c, "resumo", { tag: "aside", classe: "resumo" }, `${titulo ? `<b class="t">${titulo}</b>` : ""}<ul>${topicos.join("")}</ul>`);
}

function compartilhar(c: ContextoDaPagina): string {
  const mandar = t(c, "compartilhar_botao") || "Mandar no WhatsApp";
  const href = c.url ? `https://wa.me/?text=${encodeURIComponent(`${cru(c, "titulo")} ${c.url}`.toWellFormed())}` : null;
  const zap = c.modo === "previa" ? `<a>${ZAP}<span>${mandar}</span></a>`
    : href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${ZAP}<span>${mandar}</span></a>` : "";
  const copiar = `<button type="button" data-copiar>${ELO}<span aria-live="polite">${t(c, "copiar_botao") || "Copiar o link"}</span></button>`;
  return `<div class="share" role="group" aria-label="Compartilhar este artigo" data-parte="fim">${zap}${copiar}</div>`;
}

function relacionados(c: ContextoDaPagina): string {
  const botao = textoCru(c.moldura.conteudo, "cartao_botao") || "Ler";
  const cartoes = relacionadosDoArtigo(c.artigos, c.caminho, cru(c, "categoria")).map((a) => cartao(c, a, { botao })).join("");
  if (!cartoes) return "";
  return `<section class="relacionados" aria-labelledby="rel-t" data-parte="fim"><div class="in">${t(c, "leia_selo") ? `<span class="eyebrow">${t(c, "leia_selo")}</span>` : ""}` +
    `<h2 id="rel-t">${t(c, "leia_titulo") || "Continue lendo"}</h2><div class="posts">${cartoes}</div></div></section>`;
}

/** As peças da moldura são editadas na página do blog: aqui não apontam para parte nenhuma. */
const daMoldura = (c: ContextoDaPagina, html: string) => (c.moldura === c ? html : html.replace(/ data-parte="[^"]*"/g, ""));

function corpo(c: ContextoDaPagina): string {
  const m = c.moldura;
  const v = valorDe(c.conteudo, "corpo");
  const texto = blocosDoArtigo(c, Array.isArray(v) ? (v as BlocoRico[]) : []);
  const nota = t(c, "nota").replace(/\r?\n/g, "<br>");
  const caixa = autorDoArtigo(c);
  const artigo = parte(c, "texto", { tag: "div", classe: "artigo" },
    `${resumo(c)}\n${texto.html}${nota ? `<p class="nota-preco">${nota}</p>` : ""}${compartilhar(c)}${caixa.doBlog ? daMoldura(c, caixa.html) : caixa.html}`);
  return (
    `<div class="progresso" id="progresso" aria-hidden="true"></div>${daMoldura(c, topo(m))}<main><article>${cabecalho(c)}` +
    `<div class="in leitura${texto.indice.length ? "" : " sem-indice"}">${indice(c, texto.indice)}${artigo}</div></article>` +
    `${relacionados(c)}${daMoldura(c, fecho(m))}</main>${daMoldura(c, pe(m))}`
  );
}

function dadosDaBusca(c: ContextoDaPagina): object[] {
  const titulo = cru(c, "titulo").trim();
  if (!titulo) return [];
  const absoluto = (src: string | null | undefined) => (src && c.url ? new URL(src, c.url).href : null);
  /** Página fora do ar entra na trilha só com o nome. */
  const noIndice = (caminho: string) => {
    const no = c.url ? c.noAr(caminho) : null;
    return no === null ? null : new URL(c.endereco(no), c.url!).href;
  };
  const loja = nomeDaLoja(c.moldura);
  const autorNome = quemEscreveu(c);
  const logo = absoluto(c.marca.logo ? urlDaImagem(c.marca.logo, 384) : null);
  const imagem = absoluto(c.foto("capa")?.src);
  const n = palavrasDoArtigo(c.conteudo);
  const post = {
    "@context": ESQUEMA,
    "@type": "BlogPosting",
    headline: titulo,
    ...(cru(c, "texto") ? { description: cru(c, "texto") } : {}),
    ...(c.url ? { url: c.url, mainEntityOfPage: { "@type": "WebPage", "@id": c.url } } : {}),
    ...(imagem ? { image: imagem } : {}),
    ...(c.datas ? { datePublished: c.datas.publicadoEm, dateModified: c.datas.atualizadoEm } : {}),
    author: { "@type": autorNome === loja ? "Organization" : "Person", name: autorNome },
    publisher: { "@type": "Organization", name: loja, ...(logo ? { logo: { "@type": "ImageObject", url: logo } } : {}) },
    ...(cru(c, "categoria") ? { articleSection: cru(c, "categoria") } : {}),
    wordCount: n,
    timeRequired: `PT${minutos(c)}M`,
  };
  const passos = [["Início", noIndice("/")], ["Blog", noIndice("/blog")], [titulo, null]] as const;
  return [post, {
    "@context": ESQUEMA,
    "@type": "BreadcrumbList",
    itemListElement: passos.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, ...(item ? { item } : {}) })),
  }];
}

export const modeloArtigo: Modelo = {
  id: "artigo",
  versao: 1,
  nome: "Artigo do blog",
  descricao: "Um texto com título, capa, índice e produtos da loja no meio. Aparece sozinho na lista do blog.",
  funil: "todos",
  semSacola: true,
  blog: "artigo",
  moldura: modeloBlog,
  partes: PARTES_DO_ARTIGO,
  exemplo: EXEMPLO_DO_ARTIGO,
  css: CSS,
  script: SCRIPT,
  corpo,
  dadosDaBusca,
};
