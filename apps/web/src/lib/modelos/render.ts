/**
 * O HTML de uma página-modelo, montado por concatenação (sem React), como o link da bio. A MESMA função desenha a
 * página pública e a prévia do editor. Puro: roda no servidor e no navegador.
 *
 * A CSP da superfície `site` só aceita estilo e script com nonce: nenhum `style=` e nenhum `on…=` no HTML.
 */
import { CHAVE_RE } from "@/lib/jornada/codigo";
import { urlDaImagem } from "@/lib/bio/render/partes";
import { scriptDeRastreio } from "@/lib/bio/render/script";
import { getPublicSiteUrl } from "@/lib/brand";
import { escapeHtml } from "@/lib/campaigns/entry-page";
import { nonceAttribute } from "@/lib/security/csp";

import { urlHttps } from "./campos";
import { regrasDoFoco } from "./contexto";
import { comCoresProntas } from "./cor-pronta";
import { comJanelas, SCRIPT_DAS_JANELAS } from "./janelas";
import { corNaPagina, variaveisDaMarca } from "./marca";
import { textoCru } from "./partes";
import type { ContextoDaPagina, DadosDaPagina, Marca, ModoDaPagina } from "./tipos";

/** A chave pública da etiqueta (`journey_sites.site_key`). */
export const CHAVE_DO_MEDIDOR_RE = /^gs_[a-z0-9]{16}$/;

/** Com `viewport-fit=cover`, a barra do pé encosta na borda do iPhone, e os `env(safe-area-inset-*)` dos modelos passam a valer. */
const META_DO_CELULAR = '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">';

/**
 * O outro lado dele: no celular deitado, o recorte da câmera ficaria em cima do texto. Em pé e no computador, é zero. Vem
 * antes do CSS do modelo, que pode cuidar disso do jeito dele (o quiz). O que é `position:fixed` conta o recorte por si.
 */
const LADOS_LIVRES = "body{padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)}";

/**
 * No domínio do site o ícone tem endereço fixo (`icone-do-site.ts`): é o que o buscador guarda, e trocar a imagem não troca o
 * endereço. Nos outros hosts `/favicon.ico` é o da Girumo, e a imagem da loja sai pelo otimizador.
 */
function icone(marca: Marca, noDominioDoSite: boolean): string {
  const id = marca.icone ?? marca.logo;
  if (id && noDominioDoSite) return `<link rel="icon" href="/favicon.ico">${marca.icone ? '<link rel="apple-touch-icon" href="/apple-touch-icon.png">' : ""}`;
  const src = id ? urlDaImagem(id, 384) : null;
  return `<link rel="icon" href="${src ? escapeHtml(src) : "data:,"}">`;
}

/** Página na busca: a foto pode sair grande no resultado. As outras ficam de fora dela. */
const paraOsRobos = (naBusca: boolean): string => `<meta name="robots" content="${naBusca ? "max-image-preview:large" : "noindex"}">`;

const og = (nome: string, valor: string | null): string =>
  valor ? `<meta property="${nome}" content="${escapeHtml(valor)}">` : "";

/** O que o artigo diz de si para quem monta o cartão do link. */
function doArtigo(d: DadosDaPagina): string {
  if (d.modelo.blog !== "artigo") return "";
  const datas = d.contexto.datas;
  return og("article:published_time", datas?.publicadoEm ?? null) + og("article:modified_time", datas?.atualizadoEm ?? null) +
    og("article:section", textoCru(d.contexto.conteudo, "categoria"));
}

function cabeca(d: DadosDaPagina, publica: boolean): string {
  const titulo = escapeHtml(d.busca.titulo);
  const descricao = escapeHtml(d.busca.descricao);
  const canonica = d.busca.canonica ? urlHttps(d.busca.canonica) : null;
  const imagem = d.busca.imagem ? urlHttps(d.busca.imagem) : null;
  const doNavegador = d.modelo.corDoNavegador ? corNaPagina(d.contexto.marca, d.modelo.css, d.modelo.corDoNavegador) : null;
  // A prévia é um iframe que ninguém indexa nem compartilha.
  const paraFora = publica
    ? [
        descricao ? `<meta name="description" content="${descricao}">` : "",
        canonica ? `<link rel="canonical" href="${escapeHtml(canonica)}">` : "",
        doNavegador ? `<meta name="theme-color" content="${doNavegador}">` : "",
        d.feed ? `<link rel="alternate" type="application/atom+xml" href="${escapeHtml(d.feed)}">` : "",
        og("og:type", d.modelo.blog === "artigo" ? "article" : "website"),
        og("og:locale", "pt_BR"),
        og("og:site_name", d.contexto.marca.nome),
        og("og:title", d.busca.titulo),
        og("og:description", d.busca.descricao),
        og("og:url", canonica),
        og("og:image", imagem),
        imagem ? '<meta name="twitter:card" content="summary_large_image">' : "",
        doArtigo(d),
      ].join("")
    : "";
  return `${META_DO_CELULAR}<title>${titulo}</title>${paraOsRobos(publica && d.busca.indexar)}${paraFora}${icone(d.contexto.marca, d.contexto.endereco("/") === "/")}`;
}

/** `<` vira `\u003c`: nenhum texto da loja fecha o `<script>`. */
function dadoEstruturado(c: ContextoDaPagina, d: DadosDaPagina, nonce: string): string {
  return (d.modelo.dadosDaBusca?.(c, d.busca.descricao) ?? [])
    .map((o) => `<script type="application/ld+json"${nonce}>${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`)
    .join("");
}

/** O `window.Girumo` de quem fica fora da conta: a etiqueta vê o nome ocupado e não começa. */
const SEM_ETIQUETA = 'window.Girumo={visita:function(){return""},consentimento:function(){},evento:function(){}};';

const paraScript = (v: unknown): string => JSON.stringify(v).replace(/</g, "\\u003c");

/**
 * O primeiro script da página no teste A/B, antes de o corpo ser pintado. Navegador que não guardou o cookie para a
 * leitura e recarrega com `gsem=1` (a publicada, fora da conta). Chave sorteada agora, com a antiga ainda no
 * `localStorage`: a antiga volta ao cookie e a página recarrega com o texto dela.
 */
function doTeste(d: DadosDaPagina, nonce: string): string {
  if (d.semMedir) return `<script${nonce}>${SEM_ETIQUETA}</script>`;
  const tirar = d.tirarGv ? 'var s=new URL(location.href);s.searchParams.delete("gv");history.replaceState(history.state,"",s);' : "";
  const c = d.confereCookie;
  if (!c) return tirar ? `<script${nonce}>${tirar}</script>` : "";
  const tem = (par: string): string => `document.cookie.split("; ").indexOf(${par})`;
  const r = c.restaurar;
  const volta = r
    ? `else{try{var v=localStorage.getItem(${paraScript(r.local)}),p=${paraScript(`${r.nome}=`)}+v,a=${paraScript(r.atributos)};` +
      `if(v&&/${CHAVE_RE.source}/.test(v)&&p!==k){document.cookie=p+a;if(${tem("p")}>=0){` +
      `${r.aviso ? `document.cookie=${paraScript(r.aviso)}+a;` : ""}window.stop();location.reload()}}}catch(e){}}`
    : "";
  return `<script${nonce}>${tirar}var k=${paraScript(c.cookie)};if(${tem("k")}<0){window.stop();var u=new URL(location.href);u.searchParams.set("gsem","1");location.replace(u)}${volta}</script>`;
}

function scripts(c: ContextoDaPagina, d: DadosDaPagina, nonce: string, temJanela: boolean): string {
  const chave = d.medidor?.chave ?? "";
  const rastreio = scriptDeRastreio(d.rastreio, d.aviso);
  return [
    dadoEstruturado(c, d, nonce),
    CHAVE_DO_MEDIDOR_RE.test(chave) ? `<script async src="${escapeHtml(getPublicSiteUrl())}/j/t.js" data-girumo="${chave}"${nonce}></script>` : "",
    rastreio ? `<script${nonce}>${rastreio}</script>` : "",
    temJanela ? `<script${nonce}>${SCRIPT_DAS_JANELAS}</script>` : "",
    d.modelo.script ? `<script${nonce}>${d.modelo.script}</script>` : "",
  ].join("");
}

export function renderPagina(d: DadosDaPagina, o: { modo: ModoDaPagina; nonce: string | null }): string {
  const c: ContextoDaPagina = { ...d.contexto, modo: o.modo };
  // A moldura segue o modo, e continua sendo a própria página quando é ela.
  c.moldura = d.contexto.moldura === d.contexto ? c : { ...d.contexto.moldura, modo: o.modo };
  const nonce = nonceAttribute(o.nonce);
  // O script em linha do corpo (a tira do último visto) recebe o nonce aqui. Texto de loja sai escapado: não forja um.
  const corpo = d.modelo.corpo(c).replaceAll("<script data-nonce>", () => `<script${nonce}>`);
  const css = comCoresProntas(`${LADOS_LIVRES}${d.modelo.css}${d.modelo.cssDaPagina?.(c) ?? ""}${variaveisDaMarca(c.marca, d.modelo.css)}${regrasDoFoco(corpo)}`);
  const publica = o.modo === "publica";
  // Na prévia não há script: a janela fica por conta do navegador.
  const temJanela = publica && corpo.includes(" popover ");
  return `<!doctype html><html lang="pt-BR"><head>${publica ? cabeca(d, publica).replace(META_DO_CELULAR, () => META_DO_CELULAR + doTeste(d, nonce)) : cabeca(d, publica)}<style${nonce}>${temJanela ? comJanelas(css) : css}</style></head><body>${corpo}${publica ? scripts(c, d, nonce, temJanela) : ""}</body></html>`;
}

const CSS_404 =
  ':root{--marca-principal:#1A1A1A;--marca-destaque:#1A1A1A;--marca-fundo:#F4F4F2;--marca-texto:#1A1A1A;--marca-sobre-principal:#FFFFFF;--marca-sobre-destaque:#FFFFFF}' +
  'body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;background:var(--marca-fundo);color:var(--marca-texto);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:center}' +
  "img{max-width:160px;max-height:96px}h1{margin:16px 0 8px;font-size:22px;line-height:1.25}p{margin:0}" +
  "a{display:inline-block;margin-top:20px;padding:13px 22px;border-radius:8px;background:var(--marca-principal);color:var(--marca-sobre-principal);text-decoration:none}";

/**
 * O 404 não tem nada na borda da tela, então não vai até ela. E ele também sai no domínio de links, que está em anúncio no ar:
 * lá nada muda sem querer (`e2e/dominio-de-links.spec.ts`).
 */
const META_DO_404 = '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">';

/** O 404 de uma loja que está no ar: nome, logo e cor dela. `inicio` = endereço da página inicial, se ela existe. */
export function renderNaoEncontrada(o: { marca: Marca; inicio: string | null; nonce: string | null }): string {
  const nonce = nonceAttribute(o.nonce);
  const nome = escapeHtml(o.marca.nome);
  const logo = o.marca.logo ? urlDaImagem(o.marca.logo, 384) : null;
  return `<!doctype html><html lang="pt-BR"><head>${META_DO_404}<meta name="robots" content="noindex"><title>Página não encontrada</title>${icone(o.marca, false)}<style${nonce}>${CSS_404}${variaveisDaMarca(o.marca, CSS_404)}</style></head><body><main>${logo ? `<img src="${escapeHtml(logo)}" alt="${nome}">` : nome ? `<p>${nome}</p>` : ""}<h1>Página não encontrada</h1><p>Ela mudou de endereço ou saiu do ar.</p>${o.inicio ? `<a href="${escapeHtml(o.inicio)}">Ir para o início</a>` : ""}</main></body></html>`;
}
