/**
 * "Você estava vendo": quem volta à Loja acha no topo o último produto que abriu. Tudo fica no `localStorage` de quem
 * visita, e nada sai dele. A página do produto grava ao abrir; a Loja, no toque em comprar ou no vídeo de um cartão.
 * A tira só existe com a frase escrita (`visto_olho`): página já gravada não muda.
 */
import { escapeHtml } from "@/lib/campaigns/entry-page";
import { urlDaImagem } from "@/lib/bio/render/partes";

import { urlHttps } from "../campos";
import { destinoDoLink, parte, texto } from "../partes";
import type { Cartao } from "../catalogo/produtos";
import type { ContextoDaPagina, Parte } from "../tipos";

export const PARTE_DO_VISTO: Parte = {
  id: "visto", nome: "Último produto visto", podeEsconder: true,
  campos: [
    { id: "visto_olho", nome: "Linha de cima", ajuda: "Vazio: a tira não aparece.", tipo: "texto", max: 40, opcional: true },
    { id: "visto_botao", nome: "Botão", tipo: "texto", max: 24, opcional: true },
  ],
};

/** O nome da chave segue o da sacola: no host da Girumo leva a marca da loja. */
const chave = (c: ContextoDaPagina): string => (c.venda ? c.venda.sacola.replace("girumo_sacola", "girumo_visto") : "");

/** A foto pequena, sempre do próprio host; "" quando ela mora em outro lugar. */
function foto(url: string | undefined): string {
  if (!url) return "";
  if (url.startsWith("/api/p/media/")) return urlDaImagem(url.slice("/api/p/media/".length), 256) ?? "";
  const fora = urlHttps(url);
  return fora && new URL(fora).hostname === "images.yampi.me" ? `/_next/image?url=${encodeURIComponent(fora)}&w=256&q=75` : "";
}

/** O que a página do produto grava, escrito no `<main>`; "" sem onde gravar (prévia). */
export function guardarVisto(c: ContextoDaPagina, p: Pick<Cartao, "slug" | "nome" | "fotos">): string {
  const k = chave(c);
  if (!k || c.modo === "previa") return "";
  const src = foto(p.fotos[0]?.url);
  return ` data-visto="${escapeHtml(k)}" data-visto-slug="${escapeHtml(p.slug)}" data-visto-nome="${escapeHtml(p.nome)}"` +
    (src ? ` data-visto-foto="${escapeHtml(src)}"` : "");
}

/** A tira entra nesta Loja? */
export const temTira = (c: ContextoDaPagina): boolean => !c.escondidas.includes("visto") && texto(c.conteudo, "visto_olho") !== "";

export type CartaoNaTira = { cartao: Cartao; n: number };
export const idDoCartao = (n: number): string => `vc-${n}`;

/**
 * A tira, escondida, e o script que a preenche antes da primeira pintura. A lista do que está à venda vai nela: o script
 * roda antes de os cartões existirem. O toque leva à página do produto; sem ela no ar, ao cartão.
 */
export function tiraDoVisto(c: ContextoDaPagina, cartoes: readonly CartaoNaTira[]): string {
  if (!temTira(c)) return "";
  const aVenda = cartoes.filter((i) => i.cartao.temEstoque);
  if (!aVenda.length) return "";
  const botao = `<strong>${texto(c.conteudo, "visto_botao") || "Continuar"} <i aria-hidden="true">→</i></strong>`;
  const olho = `<small>${texto(c.conteudo, "visto_olho")}</small>`;
  // Na prévia, a tira como quem volta a veria, com o primeiro produto.
  if (c.modo === "previa") {
    const p = aVenda[0]!.cartao;
    const src = foto(p.fotos[0]?.url);
    return parte(c, "visto", { tag: "div" },
      `<a class="visto">${src ? `<img src="${escapeHtml(src)}" alt="" width="54" height="54">` : ""}<span>${olho}<b>${escapeHtml(p.nome)}</b></span>${botao}</a>`);
  }
  const k = chave(c);
  if (!k) return "";
  const itens = Object.fromEntries(aVenda.map((i) => [
    i.cartao.slug,
    (c.comProduto ? destinoDoLink(c, { tipo: "produto", slug: i.cartao.slug }) : null) ?? `#${idDoCartao(i.n)}`,
  ]));
  return `<a class="visto" data-parte="visto" data-visto="${escapeHtml(k)}" data-itens="${escapeHtml(JSON.stringify(itens))}" hidden>` +
    `<img alt="" width="54" height="54"><span>${olho}<b></b></span>${botao}</a><script data-nonce>${PREENCHER}</script>`;
}

/** Roda logo depois da tira. O que está guardado é dado de fora: cada campo é conferido, e o nome entra como texto. */
const PREENCHER = `(function () {
  var a = document.currentScript.previousElementSibling;
  try {
    var v = JSON.parse(localStorage.getItem(a.getAttribute("data-visto"))), itens = JSON.parse(a.getAttribute("data-itens"));
    var idade = Date.now() - v.em;
    if (!(idade > 18e5 && idade < 2592e6)) return;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v.slug) || !Object.prototype.hasOwnProperty.call(itens, v.slug)) return;
    var nome = String(v.nome || "").trim().slice(0, 60), foto = a.querySelector("img");
    if (!nome) return;
    a.querySelector("b").textContent = nome;
    if (/^\\/(_next\\/image\\?url=|api\\/p\\/media\\/[A-Za-z0-9_-]+$)/.test(v.foto)) foto.src = v.foto;
    else foto.remove();
    a.href = itens[v.slug];
    a.hidden = false;
  } catch (e) {}
})();`.replace(/^ +/gm, "");

/** Na Loja: tocar em comprar ou no vídeo de um cartão guarda o produto dele. */
export const SCRIPT_DO_CARTAO = `(function () {
  var tira = document.querySelector("a.visto[data-visto]");
  if (!tira) return;
  document.addEventListener("click", function (e) {
    var toque = e.target.closest && e.target.closest(".cartao .filme, .cartao .par-compra");
    var cartao = toque && toque.closest(".cartao"), dono = cartao && cartao.querySelector("[data-visto-slug]");
    if (!dono) return;
    var foto = cartao.querySelector("img");
    try {
      localStorage.setItem(tira.getAttribute("data-visto"), JSON.stringify({
        slug: dono.getAttribute("data-visto-slug"), nome: cartao.querySelector("h3").textContent,
        foto: foto ? foto.getAttribute("src") : "", em: Date.now()
      }));
    } catch (x) {}
  }, true);
})();`.replace(/^ +/gm, "");

/** Na página do produto: abrir já guarda. */
export const SCRIPT_DO_PRODUTO = `(function () {
  var m = document.querySelector("main[data-visto-slug]");
  if (!m) return;
  try {
    localStorage.setItem(m.getAttribute("data-visto"), JSON.stringify({
      slug: m.getAttribute("data-visto-slug"), nome: m.getAttribute("data-visto-nome"), foto: m.getAttribute("data-visto-foto") || "", em: Date.now()
    }));
  } catch (e) {}
})();`.replace(/^ +/gm, "");

export const CSS_DO_VISTO =
  ".visto{display:flex;align-items:center;gap:12px;margin:10px 16px 2px;padding:8px 14px 8px 8px;border-radius:16px;background:var(--branco);color:var(--tinta);text-decoration:none;box-shadow:0 0 0 1px color-mix(in srgb,var(--tinta) 14%,transparent),0 10px 18px -14px rgb(8 22 40 / .55)}" +
  ".visto[hidden]{display:none}" +
  ".visto img{flex:none;width:54px;height:54px;border-radius:11px;object-fit:cover;object-position:50% 30%}" +
  ".visto span{flex:1;min-width:0}" +
  ".visto small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;line-height:1.3;color:var(--tinta-2)}" +
  ".visto b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:16px;font-weight:800;line-height:1.2}" +
  // Texto comprido do botão é cortado: o nome do produto não perde o lugar.
  ".visto strong{flex:0 1 auto;max-width:45%;overflow:hidden;text-overflow:ellipsis;font-size:14.5px;font-weight:800;white-space:nowrap;color:var(--marca-principal-no-fundo)}" +
  ".visto strong i{font-style:normal}" +
  // Fora do fluxo: marca o alto do cartão, abaixo do cabeçalho fixo.
  ".cartao .vc{position:absolute;scroll-margin-top:72px}" +
  "@media (min-width:720px){.visto{width:420px;margin:16px auto 2px max(24px,calc(50% - 484px))}}";
