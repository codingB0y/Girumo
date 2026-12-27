/**
 * Loja com sacola: avisos, topo com menu, três destaques, a prateleira principal, categorias em bolhas, até quatro
 * prateleiras, a prova, a loja, as perguntas, o rodapé e a gaveta da sacola.
 *
 * Produto, foto, preço, estoque e link vêm do catálogo na montagem. A loja só escreve quantas peças vêm em cada produto e
 * os textos; o preço por peça e o menor preço são contas sobre a tabela. Janelas de vídeo e de tamanhos são `popover`:
 * abrem sem JavaScript.
 */
import { lerVideo } from "@/lib/bio/video";
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { dinheiroDoBrinde, montarFrase, textoOuPadrao } from "../brinde";
import { conteudoSeguro, escondidasDoModelo, valorDe } from "../campos";
import { ICONE_DO_MENU, ICONE_DO_WHATSAPP, SIMBOLOS } from "../catalogo/icones";
import { agruparPorProduto, pecasDe, reais, type Cartao } from "../catalogo/produtos";
import { trocarLoja } from "../contexto";
import { enderecoEmUmaLinha, logoSobre } from "../marca";
import {
  ancora, destinoDoLink, imagemDaFoto, imagemDoProduto, fotoDoCartao, ligadoNaLinha, textoDaLinha, itens, ligado, logoDoInicio, parte, produtosDoCampo, texto,
  textoComQuebras, textoCru, videoDoCampo, mesDeAgora,
} from "../partes";
import { precoDeVenda } from "../sacola/conferir";
import { CSS_DA_SACOLA } from "../sacola/css";
import { botaoDaSacola, comprar } from "../sacola/marcacao";
import { SCRIPT_DA_SACOLA } from "../sacola/script.gerado";
import type { Campo, ContextoDaPagina, ItemDeLista, Modelo, ProdutoNaPagina, ValorDeLink } from "../tipos";
import { CSS } from "./css";
import { CSS_DA_GAVETA_COMPLETA, gavetaCompleta, PARTE_DA_GAVETA, SCRIPT_DA_GAVETA } from "./gaveta";
import { EXEMPLO } from "./exemplo";
import { ICONE_DA_SACOLA, ICONES_DA_LISTA } from "./icones";
import { ID_DA_PRINCIPAL, PRATELEIRAS_MAX, prateleirasEscritas } from "./prateleiras";
import { SCRIPT } from "./script";
import { CSS_DO_VISTO, idDoCartao, PARTE_DO_VISTO, SCRIPT_DO_CARTAO, temTira, tiraDoVisto } from "./visto";

const PERGUNTAS_MAX = 12;
const ESTILOS: Readonly<Record<string, string>> = { claro: "", branco: " branca", escuro: " painel", azul: " painel azul" };

/**
 * O que a loja disse a mais do SKU do preço mostrado. O de outra variação do produto só empresta texto: peças dela não
 * dividem este preço.
 */
function extraDe(c: ContextoDaPagina, p: Cartao): ItemDeLista {
  const deste = itens(c, "extras").find((e) => {
    const escolhido = valorDe(e, "produto");
    return Array.isArray(escolhido) && escolhido[0] === p.sku;
  }) ?? {};
  // Campo a campo: uma linha só com a foto não tira o que outra variação disse.
  const skus = [p.sku, ...p.skus];
  return {
    ...deste,
    quantidade: textoDaLinha(c, skus, "quantidade"),
    duracao: textoDaLinha(c, skus, "duracao"),
    selo: textoDaLinha(c, skus, "selo"),
    destaque: ligadoNaLinha(c, skus, "destaque"),
  };
}

const pecasDaLinha = (extra: ItemDeLista) => pecasDe(textoCru(extra, "pecas"));
const precoDaPeca = (c: ContextoDaPagina, p: Cartao) => p.preco / (pecasDaLinha(extraDe(c, p)) || 1);

type Item = { cartao: Cartao; skus: ProdutoNaPagina[]; n: number };
type Prateleira = { id: string; olho: ItemDeLista; titulo: string; menu: string; classe: string; itens: Item[]; de: ItemDeLista };

/** Uma lista de SKUs escolhidos vira um cartão por produto, com os SKUs de cada um. `n` é o número das janelas dele. */
function montar(produtos: readonly ProdutoNaPagina[], conta: { n: number }): Item[] {
  return agruparPorProduto(produtos).map((cartao) => ({ cartao, skus: produtos.filter((p) => cartao.skus.includes(p.sku)), n: ++conta.n }));
}

export type Trocas = Record<string, string>;

/** As marcas calculadas, sobre o que está à venda nestes cartões. Sem valor, "" (e o texto que a cita some). */
function marcasDe(c: ContextoDaPagina, lista: readonly Item[], outras: readonly Item[]): Trocas {
  const menor = (l: readonly Item[]) =>
    l.filter((i) => i.cartao.temEstoque).reduce<Item | null>((a, b) => (!a || precoDaPeca(c, b.cartao) < precoDaPeca(c, a.cartao) ? b : a), null);
  const barato = menor(lista);
  const fora = menor(outras);
  const cnpj = c.marca.cnpj?.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5");
  return {
    menor: barato ? reais(precoDaPeca(c, barato.cartao)) : "",
    menor_nome: barato ? escapeHtml(barato.cartao.nome) : "",
    menor_total: barato ? reais(barato.cartao.preco) : "",
    menor_quantidade: barato ? texto(extraDe(c, barato.cartao), "quantidade") : "",
    menor_prateleiras: fora ? reais(precoDaPeca(c, fora.cartao)) : "",
    mes: mesDeAgora(),
    cnpj: cnpj ? escapeHtml(cnpj) : "",
  };
}

/** O link geral do WhatsApp, com a mensagem pedida; some sem número na marca. */
export function zap(c: ContextoDaPagina, classe: string, html: string, mensagem = textoCru(c.conteudo, "mensagem_geral")): string {
  return ancora(c, { tipo: "whatsapp", mensagem }, { classe }, html);
}

/**
 * O texto da loja, escapado, com `**negrito**`, `[trecho]` (vira link do WhatsApp) e `{marca}`. Marca sem valor apaga o
 * texto inteiro: "desde ." é pior que nada.
 */
export function rico(c: ContextoDaPagina, cru: string, trocas: Trocas = {}): string {
  const html = escapeHtml(cru)
    .replace(/\*\*([^*<>]+)\*\*/g, "<b>$1</b>")
    .replace(/\[([^\][<>]+)\]/g, (_t, trecho: string) => zap(c, "", trecho) || trecho);
  let falta = false;
  const pronto = html.replace(/\{([a-z_]+)\}/g, (t, nome: string) => {
    if (!Object.hasOwn(trocas, nome)) return t;
    falta ||= !trocas[nome];
    return trocas[nome];
  });
  return falta ? "" : pronto;
}
export const frase = (c: ContextoDaPagina, campo: string, trocas: Trocas, de: ItemDeLista = c.conteudo) => rico(c, textoCru(de, campo), trocas);
export const tag = (nome: string, atributos: string, html: string) => (html ? `<${nome}${atributos}>${html}</${nome}>` : "");

export function avisos(c: ContextoDaPagina): string {
  const textos = itens(c, "avisos").map((a) => texto(a, "texto")).filter(Boolean);
  if (!textos.length) return "";
  const volta = textos.map((t) => `<span>${t}</span>`).join("");
  return parte(c, "avisos", { tag: "div", classe: "avisos" },
    `<p class="sr">${textos.join(". ")}.</p><div class="avisos-trilho" aria-hidden="true">${volta}${volta}</div>`);
}

export type Ancoras = {
  produtos: boolean; loja: boolean; duvidas: boolean; vende: boolean; prateleiras: readonly Prateleira[];
  /** Fora da Loja: as prateleiras dela, para o menu do celular. */
  atalhos?: readonly Atalho[];
};

/** `nome` sem escapar; `href` leva à altura da prateleira na página da Loja. */
export type Atalho = { nome: string; href: string };

/** As prateleiras da Loja no ar que têm o que vender, para o menu do celular das outras páginas. */
export function atalhosDaLoja(c: ContextoDaPagina): Atalho[] {
  const caminho = c.loja && c.noAr(c.loja.caminho);
  if (!c.loja || !caminho) return [];
  const fora = escondidasDoModelo(modeloLoja, c.loja.escondidas);
  const conteudo = conteudoSeguro(modeloLoja, c.loja.conteudo);
  const aVenda = new Set((c.produtosDaLoja ?? c.produtos).filter((p) => p.temEstoque).map((p) => p.sku));
  const principal = {
    id: ID_DA_PRINCIPAL, nome: textoCru(conteudo, "destaque_menu") || textoCru(conteudo, "destaque_titulo"),
    skus: valorDe(conteudo, "destaque_produtos"),
  };
  const demais = prateleirasEscritas(conteudo).map(({ id, de }) =>
    ({ id, nome: textoCru(de, "menu") || textoCru(de, "titulo"), skus: valorDe(de, "produtos") }));
  return [...(fora.includes("destaque") ? [] : [principal]), ...(fora.includes("prateleiras") ? [] : demais)]
    .filter((p) => p.nome && Array.isArray(p.skus) && (p.skus as string[]).some((s) => aVenda.has(s)))
    .map((p) => ({ nome: trocarLoja(p.nome, c.marca), href: `${c.endereco(caminho)}#${p.id}` }));
}

/** Só o menu do celular usa: o do computador fica com o nome curto. */
export const CAMPO_TEXTO_GAVETA: Campo = { id: "texto_gaveta", nome: "Nome no menu do celular", ajuda: "Em branco, vale o nome de cima.", tipo: "texto", max: 40, opcional: true };

type LinkDoMenu = (classe: string, sufixo: string, noCelular?: boolean) => string;

/** Um item do menu: âncora desta página (some se a parte não existe) ou o campo `link`. */
function itemDoMenu(c: ContextoDaPagina, i: ItemDeLista, a: Ancoras): LinkDoMenu | null {
  const nome = texto(i, "texto");
  const destino = textoCru(i, "destino") || "link";
  if (!nome) return null;
  const rotulo = (noCelular?: boolean) => (noCelular && textoCru(i, "texto_gaveta").trim() ? texto(i, "texto_gaveta") : nome);
  if (destino !== "link") {
    const alvo = destino === "topo" ? "topo" : destino === "produtos" && a.produtos ? "destaque" : destino === "loja" && a.loja ? "loja" : destino === "duvidas" && a.duvidas ? "duvidas" : "";
    return alvo ? (classe, sufixo, noCelular) => `<a${classe ? ` class="${classe}"` : ""} href="#${alvo}">${rotulo(noCelular)}${sufixo}</a>` : null;
  }
  const link = valorDe(i, "link") as ValorDeLink | null;
  if (!link || (c.modo !== "previa" && !destinoDoLink(c, link))) return null;
  return (classe, sufixo, noCelular) => ancora(c, link, classe ? { classe } : {}, `${rotulo(noCelular)}${sufixo}`);
}

/** A lista dos atalhos na gaveta; "" sem nenhum. Na prévia, sem endereço: eles saem da página. */
export function listaDeAtalhos(c: ContextoDaPagina, atalhos: readonly Atalho[]): string {
  const linhas = atalhos.map((x) => `<li><a${c.modo === "previa" ? "" : ` href="${escapeHtml(x.href)}"`}>${escapeHtml(x.nome)}</a></li>`).join("");
  return linhas ? `<ul>${linhas}</ul>` : "";
}

/** `falar`: o botão de conversa de quem tem outro jeito de abrir (o chat, no Início); `rotulo` é o nome do de cima. */
export function topo(
  c: ContextoDaPagina,
  a: Ancoras,
  falar: (classe: string, html: string) => string = (classe, html) => zap(c, classe, html),
  rotulo = "Conversar pelo WhatsApp",
): string {
  const menu = itens(c, "menu").map((i) => itemDoMenu(c, i, a)).filter((x) => x !== null);
  const [primeiro, ...resto] = menu;
  // Na própria Loja, a âncora da página.
  const daqui = a.prateleiras.filter((p) => p.menu).map((p) => `<li><a href="#${p.id}">${p.menu}</a></li>`).join("");
  const atalhos = a.atalhos ? listaDeAtalhos(c, a.atalhos) : daqui && `<ul>${daqui}</ul>`;
  const gaveta =
    (primeiro ? primeiro("cab-forte", ' <i aria-hidden="true">→</i>', true) : "") + atalhos +
    resto.map((i) => i("", "", true)).join("") +
    falar("cab-zap-largo", `${ICONE_DO_WHATSAPP}<span>${texto(c.conteudo, "botao_menu")}</span>`);
  const nome = escapeHtml(c.marca.nome);
  // O cabeçalho é pintado com a cor principal (também no Produto e no Início, que usam este).
  const idDoLogo = logoSobre(c.marca, { principalDe: CSS });
  const logo = idDoLogo
    ? imagemDaFoto({ src: `/_next/image?url=${encodeURIComponent(`/api/p/media/${idDoLogo}`)}&w=384&q=75`, alt: c.marca.nome, foco: "" }, { sizes: "90px", carregamento: "normal", largura: 68, altura: 30 })
    : "";
  const botao = texto(c.conteudo, "botao_topo");
  const conversar = botao ? falar("cab-zap", `${ICONE_DO_WHATSAPP}<span>${botao}</span>`).replace("<a", () => `<a aria-label="${rotulo}"`) : "";
  const sacola = a.vende ? botaoDaSacola(c, { classe: "saco" }, `${ICONE_DA_SACOLA}<span class="sr">Abrir o pedido</span>`) : "";
  return parte(c, "topo", { tag: "header", classe: "cab" },
    `<div class="cab-in"><details class="cab-menu"><summary aria-label="Mostrar o menu">${ICONE_DO_MENU}</summary><nav class="cab-gaveta" aria-label="Navegação">${gaveta}</nav></details>` +
    `${logoDoInicio(c, "cab-logo", logo || `<b>${nome}</b>`)}<nav class="cab-links" aria-label="Menu">${menu.map((i) => i("", "")).join("")}</nav>${conversar}${sacola}</div>`);
}

const imagemDoBanner = (c: ContextoDaPagina, campo: string, sizes: string, prioridade: boolean) =>
  imagemDaFoto(c.foto(campo), { classe: "b-foto", sizes, carregamento: prioridade ? "prioridade" : "lazy" });

function destaques(c: ContextoDaPagina, trocas: Trocas, a: Ancoras, perguntas: string): string {
  const banners: string[] = [];
  const alvo = a.produtos ? "destaque" : (a.prateleiras[0]?.id ?? "");
  const titulo = texto(c.conteudo, "titulo");
  if (titulo) {
    const rotulo = frase(c, "oferta_rotulo", trocas);
    const valor = frase(c, "oferta_valor", trocas);
    const etiqueta = valor ? `<p class="b-pendura"><span class="b-tag"><span>${rotulo}</span><b>${valor}</b></span></p>` : "";
    const botao = texto(c.conteudo, "oferta_botao");
    banners.push(
      `<article class="banner b-oferta">${imagemDoBanner(c, "oferta_foto", "(min-width:900px) 380px, (min-width:600px) 264px, calc(60vw - 34px)", true)}` +
      `<div class="b-txt"><h1 id="destaques-t">${titulo}</h1>${etiqueta}${botao && alvo ? `<a class="btn b-cta" href="#${alvo}">${botao}<i aria-hidden="true">↓</i></a>` : ""}</div></article>`);
  }
  const lateral = (classe: string, id: "loja_banner" | "envio", link: string) => {
    const t = frase(c, `${id}_titulo`, trocas);
    if (!t) return;
    const selo = frase(c, `${id}_selo`, trocas);
    banners.push(
      `<article class="banner ${classe}">${imagemDoBanner(c, `${id}_foto`, "(min-width:900px) 190px, 45vw", false)}` +
      `<div class="b-txt">${selo ? `<span class="olho">${selo}</span>` : ""}<h2>${t}</h2>${tag("p", "", frase(c, `${id}_texto`, trocas))}${link}</div></article>`);
  };
  const botaoDaLoja = texto(c.conteudo, "loja_banner_botao");
  lateral("b-loja", "loja_banner", botaoDaLoja ? zap(c, "b-link", `${ICONE_DO_WHATSAPP}${botaoDaLoja}`, textoCru(c.conteudo, "loja_banner_mensagem")) : "");
  const pergunta = Number(textoCru(c.conteudo, "envio_pergunta"));
  const botaoDoEnvio = texto(c.conteudo, "envio_botao");
  const tem = perguntas.includes(` id="q-${pergunta}"`);
  lateral("b-envio", "envio", botaoDoEnvio && tem ? `<a class="b-link" href="#q-${pergunta}" data-abre="q-${pergunta}">${botaoDoEnvio}<i aria-hidden="true">→</i></a>` : "");
  if (!banners.length) return "";
  const pontos = banners.length > 1 ? `<div class="b-pontos" data-pontos aria-hidden="true">${banners.map((_b, i) => (i ? "<i></i>" : '<i class="on"></i>')).join("")}</div>` : "";
  return parte(c, "destaques", { tag: "section", classe: "topo-d" },
    `<div class="banners"><div class="b-trilho" data-trilho role="group" aria-label="Em destaque">${banners.join("")}</div>${pontos}</div>`);
}

export const juntado = (t: string) => t.replace(/\s+/g, " ").trim();

/**
 * O começo comum fica no nome do produto; o que sobra do título de cada SKU é o tamanho (ou a cor) dele. Sem sobra, ou
 * com título que começa de outro jeito, vai o título inteiro. "Opção N" só quando dois SKUs têm o mesmo título.
 */
export function tamanhoDe(c: Cartao, skus: readonly ProdutoNaPagina[], i: number): string {
  const titulo = juntado(skus[i].nome);
  if (skus.some((p, k) => k !== i && juntado(p.nome).toLowerCase() === titulo.toLowerCase())) return `Opção ${i + 1}`;
  if (!titulo.toLowerCase().startsWith(c.nomeDaYampi.toLowerCase())) return titulo;
  const resto = titulo.slice(c.nomeDaYampi.length)
    .replace(/^[\s\-–—/|,:(]+/, "")
    .replace(/^(tamanho|tam\.?|cor)[\s:]+/i, "")
    .replace(/\)$/, "")
    .trim();
  return resto || titulo;
}

/** A conversa no lugar do pagamento (sem Yampi); "" sem WhatsApp. */
export function pedir(c: ContextoDaPagina, p: ProdutoNaPagina, nome: string): string {
  const mensagem = textoCru(c.conteudo, "mensagem_compra").replaceAll("{produto}", () => nome).replaceAll("{codigo}", () => p.sku);
  const a = zap(c, "btn zap", `${ICONE_DO_WHATSAPP}<span>${texto(c.conteudo, "botao_zap")}</span>`, mensagem);
  return a.replace("<a", () => `<a data-girumo-produto="${escapeHtml(p.sku)}"`);
}

export const acabou = (c: ContextoDaPagina) => `<p class="acabou">${texto(c.conteudo, "esgotado") || "Acabou"}</p>`;

/** A conversa do produto esgotado, no lugar da compra; "" sem o nome do botão ou sem WhatsApp. */
export function perguntarReposicao(c: ContextoDaPagina, p: { sku: string }, nome: string, rotulo = texto(c.conteudo, "botao_esgotado")): string {
  if (!rotulo) return "";
  const mensagem = textoCru(c.conteudo, "mensagem_esgotado").replaceAll("{produto}", () => nome).replaceAll("{codigo}", () => p.sku);
  const a = zap(c, "btn zap", `${ICONE_DO_WHATSAPP}<span>${rotulo}</span>`, mensagem);
  return a.replace("<a", () => `<a data-girumo-produto="${escapeHtml(p.sku)}"`);
}

/** O botão da reposição está em uso: a loja escreveu o nome dele e tem WhatsApp. */
export const temReposicao = (c: ContextoDaPagina): boolean => perguntarReposicao(c, { sku: "" }, "") !== "";

const FAIXAS_DO_CARIMBO = [[1, "carimbo_um"], [5, "carimbo_ultimos"], [15, "carimbo_restam"], [Infinity, "carimbo_prontos"]] as const;

/**
 * O carimbo da etiqueta, já escapado. Sem número de estoque, ou sem texto na faixa, não há. O do esgotado repete o aviso
 * e só vale com o botão da reposição: sem ele, o aviso no lugar dos botões já diz.
 */
export function carimboDe(c: ContextoDaPagina, estoque: number | null | undefined, temEstoque: boolean): { html: string; texto: string } {
  let dito = "";
  let nivel = "";
  if (typeof estoque === "number" && !temEstoque) {
    if (temReposicao(c)) [dito, nivel] = [texto(c.conteudo, "esgotado") || "Acabou", "zero"];
  } else if (typeof estoque === "number" && estoque > 0) {
    const faixa = FAIXAS_DO_CARIMBO.find(([ate]) => estoque <= ate)!;
    dito = texto(c.conteudo, faixa[1]).replaceAll("{n}", String(estoque));
    if (faixa[1] === "carimbo_prontos") nivel = "ok";
  }
  return { texto: dito, html: dito ? `<p class="carimbo"${nivel ? ` data-nivel="${nivel}"` : ""}>${dito}</p>` : "" };
}

const linhaDeBotoes = (botoes: string) => (botoes ? `<div class="par-compra">${botoes}</div>` : "");

/** Os botões de um SKU: comprar direto e pôr na sacola; sem pagamento, a conversa; sem estoque, a reposição ou o aviso. */
function botoesDoSku(c: ContextoDaPagina, p: ProdutoNaPagina, nome: string): string {
  if (!p.temEstoque) return linhaDeBotoes(perguntarReposicao(c, p, nome)) || acabou(c);
  const direto = comprar(c, p.sku, { classe: "btn", direto: true }, texto(c.conteudo, "botao_comprar"));
  const sacola = direto
    ? comprar(c, p.sku, { classe: "add" }, `${ICONE_DA_SACOLA}<i aria-hidden="true">+</i><span class="sr">Adicionar ${escapeHtml(nome)}</span>`)
    : "";
  return linhaDeBotoes(direto ? direto + sacola : pedir(c, p, nome));
}

/** Como um produto de vários SKUs se vende: pagamento, conversa ou nada. */
function comoVende(c: ContextoDaPagina, i: Item): "paga" | "zap" | "" {
  const emEstoque = i.skus.filter((p) => p.temEstoque);
  if (emEstoque.some((p) => comprar(c, p.sku, { direto: true }, "x"))) return "paga";
  return emEstoque.some((p) => pedir(c, p, i.cartao.nome)) ? "zap" : "";
}

const botaoDoZap = (c: ContextoDaPagina, abre: string) =>
  `<button class="btn zap" ${abre}>${ICONE_DO_WHATSAPP}<span>${texto(c.conteudo, "botao_zap")}</span></button>`;

/** O cartão de um produto com vários SKUs: os botões abrem a janela de tamanhos. */
function botoesDoCartao(c: ContextoDaPagina, i: Item): string {
  if (i.skus.length === 1) return botoesDoSku(c, i.skus[0], i.cartao.nome);
  // Acabou em todos os tamanhos: uma pergunta só, pelo produto.
  if (!i.cartao.temEstoque) return linhaDeBotoes(perguntarReposicao(c, i.cartao, i.cartao.nome)) || acabou(c);
  const jeito = comoVende(c, i);
  const abre = `type="button" popovertarget="e-${i.n}"`;
  if (jeito === "paga") {
    return `<div class="par-compra"><button class="btn" ${abre}>${texto(c.conteudo, "botao_comprar")}</button>` +
      `<button class="add" ${abre}>${ICONE_DA_SACOLA}<i aria-hidden="true">+</i><span class="sr">Escolher o tamanho de ${escapeHtml(i.cartao.nome)}</span></button></div>`;
  }
  return jeito ? `<div class="par-compra">${botaoDoZap(c, abre)}</div>` : "";
}

export const temVideo = (v: string | null) => Boolean(v && lerVideo(v));

export const fechar = (id: string, rotulo: string) =>
  `<button class="x" type="button" popovertarget="${id}" popovertargetaction="hide" aria-label="${rotulo}" autofocus>✕</button>`;

/** A janela de tamanhos e a do vídeo, fora dos cartões: fechadas não carregam nada. */
function janelasDo(c: ContextoDaPagina, i: Item): string {
  const { cartao, n } = i;
  const nome = escapeHtml(cartao.nome);
  let html = "";
  if (i.skus.length > 1 && cartao.temEstoque) {
    const linhas = i.skus
      .map((p, k) => {
        const tamanho = tamanhoDe(cartao, i.skus, k);
        // Sem nome próprio, o tamanho que é o título inteiro já diz o produto.
        const titulo = tamanho === juntado(p.nome) && !cartao.vitrine.nome ? tamanho : `${cartao.nome} ${tamanho}`;
        const cheio = p.precoPromocional !== null && p.preco > p.precoPromocional ? `<s>${reais(p.preco)}</s> ` : "";
        return `<li><b>${escapeHtml(tamanho)}</b><span>${cheio}${reais(precoDeVenda(p))}</span>${botoesDoSku(c, p, titulo)}</li>`;
      })
      .join("");
    html += `<div class="escolha" id="e-${n}" popover role="dialog" aria-labelledby="e-${n}-t" data-ver="${escapeHtml(cartao.sku)}">` +
      `<div class="e-topo"><h3 id="e-${n}-t">${nome}</h3>${fechar(`e-${n}`, "Fechar")}</div><ul>${linhas}</ul></div>`;
  }
  if (temVideo(cartao.vitrine.video)) {
    const abre = `type="button" popovertarget="e-${n}"`;
    const jeito = i.skus.length > 1 ? comoVende(c, i) : "";
    const comprarNoVideo = !cartao.temEstoque
      ? perguntarReposicao(c, cartao, cartao.nome)
      : i.skus.length > 1
        ? jeito === "paga" ? `<button class="btn" ${abre}>${texto(c.conteudo, "botao_comprar")}</button>` : jeito ? botaoDoZap(c, abre) : ""
        : comprar(c, cartao.sku, { classe: "btn", direto: true }, texto(c.conteudo, "botao_comprar")) || pedir(c, i.skus[0], cartao.nome);
    html += `<div class="player" id="v-${n}" popover role="dialog" aria-label="Vídeo: ${nome}" data-ver="${escapeHtml(cartao.sku)}">${fechar(`v-${n}`, "Fechar vídeo")}` +
      videoDoCampo(c, "video", { titulo: `Vídeo: ${cartao.nome}` }, { video: cartao.vitrine.video }) +
      `<div class="pbar"><div class="pr"><b>${nome}</b><small>${reais(cartao.preco)} o ${texto(c.conteudo, "item_um") || "produto"}</small></div>${comprarNoVideo}</div></div>`;
  }
  return html;
}

/** O preço da etiqueta: por peça e o total, quando a loja disse quantas vêm; senão, o do produto. */
function preco(c: ContextoDaPagina, p: Cartao, extra: ItemDeLista): string {
  const pecas = pecasDaLinha(extra);
  const unidade = texto(extra, "unidade") || texto(c.conteudo, "unidade");
  const rotulo = [p.aPartirDe ? "a partir de" : "", unidade].filter(Boolean).join(" · ");
  const cheio = p.precoCheio ? `<s>${reais(p.precoCheio)}</s> ` : "";
  const embaixo = rotulo ? `<span>${rotulo}</span>` : "";
  if (!pecas) return `<p class="preco">${cheio}<b>${reais(p.preco)}</b>${embaixo}</p>`;
  const total = texto(extra, "total_rotulo") || texto(c.conteudo, "total_rotulo");
  return `<p class="preco"><b>${reais(p.preco / pecas)}</b>${embaixo}</p><p class="total">${total} ${cheio}<b>${reais(p.preco)}</b></p>`;
}

function cartaoDo(c: ContextoDaPagina, i: Item): string {
  const { cartao: p, n } = i;
  const extra = extraDe(c, p);
  const nome = escapeHtml(p.nome);
  const daLinha = { skus: [p.sku, ...p.skus], fotos: p.fotos };
  const foto = fotoDoCartao(c, daLinha, { carregamento: "lazy", largura: 480, altura: 600, sizes: "(min-width:980px) 236px, (min-width:600px) 31vw, 45vw" });
  const duracao = texto(extra, "duracao");
  const topo = temVideo(p.vitrine.video)
    ? `<button class="filme" type="button" popovertarget="v-${n}" aria-label="Assistir: ${nome}${duracao ? `, ${duracao}` : ""}">${foto}<span class="dur"><i aria-hidden="true">▶</i>${duracao}</span></button>`
    : `<div class="filme">${foto}</div>`;
  const rotulo = texto(extra, "selo") || escapeHtml(p.vitrine.selo ?? "");
  const selo = rotulo ? `<p class="selo${ligado(extra, "destaque") ? " campeao" : ""}">${rotulo}</p>` : "";
  const quantidade = texto(extra, "quantidade");
  const idades = escapeHtml(p.vitrine.idades ?? "");
  const linhas = [quantidade, idades].filter(Boolean).map((t) => `<span>${t}</span>`).join("<br>");
  // Um cartão que junta vários tamanhos não tem um número só: carimba quando acabou tudo.
  const estoque = i.skus.length === 1 ? i.skus[0]!.estoque : p.temEstoque ? null : i.skus.every((s) => typeof s.estoque === "number") ? 0 : null;
  const ver = texto(c.conteudo, "botao_ver");
  // Com a tira do último visto, o cartão diz de quem é: é por isto que a tira guarda e volta.
  const visto = temTira(c) && p.temEstoque ? `<span class="vc" id="${idDoCartao(n)}" data-visto-slug="${escapeHtml(p.slug)}"></span>` : "";
  return (
    `<li class="cartao">${visto}${topo}<i class="fio" aria-hidden="true"></i><div class="tag">${selo}<h3>${nome}</h3>${linhas ? `<p class="qtd">${linhas}</p>` : ""}${preco(c, p, extra)}${carimboDe(c, estoque, p.temEstoque).html}</div>` +
    `${botoesDoCartao(c, i)}${ver ? ancora(c, { tipo: "produto", slug: p.slug }, { classe: "ver" }, ver) : ""}</li>`
  );
}

function secaoDeProdutos(c: ContextoDaPagina, o: { parte: string; id: string; classe: string; olho: string; titulo: string; texto: string; itens: readonly Item[] }): string {
  return parte(c, o.parte, { tag: "section", id: o.id, classe: o.classe },
    `<div class="in">${o.olho ? `<span class="olho">${o.olho}</span>` : ""}${tag("h2", ` id="${o.id}-t"`, o.titulo)}${tag("p", ' class="lead"', o.texto)}` +
    `<ul class="grade">${o.itens.map((i) => cartaoDo(c, i)).join("")}</ul></div>`);
}

function bolhas(c: ContextoDaPagina, lista: readonly Prateleira[]): string {
  const links = lista
    .flatMap((p, posicao) => {
      const nome = texto(p.de, "bolha_nome") || p.menu;
      if (!nome) return [];
      const i = itens(c, "prateleiras").indexOf(p.de);
      const enviada = imagemDaFoto(c.foto(`prateleiras.${i}.bolha_foto`), { sizes: "58px", carregamento: "lazy", largura: 176, altura: 176 });
      const doProduto = p.itens.flatMap((x) => x.cartao.fotos)[0];
      const foto = enviada || (doProduto ? imagemDoProduto({ url: doProduto.url, alt: "" }, { carregamento: "lazy", largura: 176, altura: 176, sizes: "58px" }) : "");
      const n = p.itens.length;
      const quantos = `${n} ${texto(c.conteudo, n === 1 ? "item_um" : "item_muitos") || (n === 1 ? "produto" : "produtos")}`;
      return [`<a href="#${p.id}" data-n="${posicao}">${foto}<b>${nome}</b><small>${quantos}</small></a>`];
    })
    .join("");
  if (!links) return "";
  const titulo = texto(c.conteudo, "bolhas_titulo");
  return parte(c, "bolhas", { tag: "div" },
    `${titulo ? `<p class="bolhas-t" id="bolhas-t">${titulo}</p>` : ""}<nav class="bolhas" ${titulo ? 'aria-labelledby="bolhas-t"' : 'aria-label="Categorias"'}>${links}</nav>`);
}

/**
 * O bilhete do brinde da Yampi, entre as bolhas e as prateleiras. O nome em branco é o do produto; a foto em branco, a
 * dele. Sem mínimo, todo pedido leva.
 */
function bilhete(c: ContextoDaPagina): string {
  const b = c.brinde;
  if (!b) return "";
  const semValor = b.minimo === null ? ["minimo"] : [];
  const trocas = { brinde: escapeHtml(b.nome), minimo: b.minimo === null ? "" : dinheiroDoBrinde(b.minimo) };
  const nome = montarFrase(textoOuPadrao(textoCru(c.conteudo, "brinde_nome"), "{brinde}", semValor), trocas);
  const padrao = b.minimo === null ? "Todo pedido leva" : "Brinde nas compras a partir de {minimo}";
  const selo = montarFrase(textoOuPadrao(textoCru(c.conteudo, "brinde_selo"), padrao, semValor), { ...trocas, brinde: nome });
  const foto =
    imagemDaFoto(c.foto("brinde_foto"), { sizes: "30px", carregamento: "lazy" }) ||
    (b.foto ? imagemDoProduto({ url: b.foto, alt: "" }, { carregamento: "lazy", sizes: "30px" }) : "");
  return parte(c, "brinde", { tag: "div", classe: foto ? "bilhete" : "bilhete sem-foto" }, `${foto}<p><small>${selo}</small><b>${nome}</b></p>`);
}

/** O rodapé da janela de um vídeo que não vende nada: o nome da loja e a linha dela. */
const peDaLoja = (c: ContextoDaPagina): string =>
  c.marca.nome ? `<div class="pbar"><div class="pr"><b>${escapeHtml(c.marca.nome)}</b>${tag("small", "", texto(c.conteudo, "loja_video_rodape"))}</div></div>` : "";

/** O botão que abre um vídeo da página (o da prova e o da loja); o conteúdo é a capa e o nome. `pe` = o rodapé da janela. */
export function capaDoVideo(c: ContextoDaPagina, o: { id: string; video: string; capa: string; titulo: string; duracao: string; classe: string; tamanhos: string; altura: number; pe: string }) {
  if (!temVideo(textoCru(c.conteudo, o.video))) return { botao: "", janela: "" };
  const titulo = texto(c.conteudo, o.titulo);
  const duracao = texto(c.conteudo, o.duracao);
  const foto = imagemDaFoto(c.foto(o.capa), { sizes: o.tamanhos, carregamento: "lazy", largura: o.altura === 960 ? 540 : 576, altura: o.altura });
  const rotulo = `Assistir: ${titulo || "vídeo"}${duracao ? `, ${duracao}` : ""}`;
  const botao = o.classe === "pv-video"
    ? `<button class="pv-video" type="button" popovertarget="${o.id}" aria-label="${rotulo}">${foto}<i aria-hidden="true">▶</i><span>${titulo}${tag("small", "", duracao)}</span></button>`
    : `<button class="filme" type="button" popovertarget="${o.id}" aria-label="${rotulo}">${foto}<span class="play"><i aria-hidden="true">▶</i><b>${titulo}</b>${tag("small", "", duracao)}</span></button>`;
  const janela = `<div class="player" id="${o.id}" popover role="dialog" aria-label="${titulo || "Vídeo"}">${fechar(o.id, "Fechar vídeo")}` +
    `${videoDoCampo(c, o.video, { titulo: textoCru(c.conteudo, o.titulo) || "Vídeo" })}${o.pe}</div>`;
  return { botao, janela };
}

function prova(c: ContextoDaPagina, trocas: Trocas) {
  const video = capaDoVideo(c, { id: "v-prova", video: "prova_video", capa: "prova_capa", titulo: "prova_video_titulo", duracao: "prova_duracao", classe: "pv-video", tamanhos: "190px", altura: 960, pe: peDaLoja(c) });
  const figuras = itens(c, "prova_prints")
    .map((f, i) => {
      const img = imagemDaFoto(c.foto(`prova_prints.${i}.foto`), { sizes: "(min-width:900px) 370px, 80vw", carregamento: "lazy" });
      const nome = texto(f, "nome");
      return img ? `<figure>${img}${nome ? `<figcaption>${nome}</figcaption>` : ""}</figure>` : "";
    })
    .filter(Boolean);
  if (!video.botao && !figuras.length) return { html: "", janela: "" };
  const colunas = figuras.flatMap((_f, i) => (i % 2 ? [] : [`<div class="pv-col">${figuras.slice(i, i + 2).join("")}</div>`])).join("");
  const olho = frase(c, "prova_olho", trocas);
  const html = parte(c, "prova", { tag: "section", classe: "sec prova" },
    `<div class="in">${olho ? `<span class="olho">${olho}</span>` : ""}${tag("h2", "", frase(c, "prova_titulo", trocas))}</div>` +
    `<div class="pv-trilho" tabindex="0" role="group" aria-label="Recados de clientes">${video.botao}${colunas}</div>`);
  return { html, janela: html ? video.janela : "" };
}

/** `pe` = o rodapé do vídeo dela: na página do produto, o do produto. */
export function aLoja(c: ContextoDaPagina, trocas: Trocas, pe = peDaLoja(c)) {
  const video = capaDoVideo(c, { id: "v-loja", video: "loja_video", capa: "loja_capa", titulo: "loja_video_titulo", duracao: "loja_duracao", classe: "filme", tamanhos: "(min-width:600px) 240px, 45vw", altura: 1024, pe });
  const capa = video.botao ||
    (c.foto("loja_capa") ? `<div class="filme">${imagemDaFoto(c.foto("loja_capa"), { sizes: "(min-width:600px) 240px, 45vw", carregamento: "lazy", largura: 576, altura: 1024 })}</div>` : "");
  const titulo = texto(c.conteudo, "endereco_titulo");
  const linhas = textoComQuebras(c.conteudo, "endereco") || escapeHtml(enderecoEmUmaLinha(c.marca));
  const mapa = ancora(c, "mapa", { classe: "mapa" }, `${texto(c.conteudo, "mapa_texto") || "Abrir no mapa"} ↗`);
  const endereco = titulo || linhas
    ? `<div class="endereco">${titulo ? `<b>${titulo}</b>` : ""}${linhas}${valorDe(c.conteudo, "mapa") && mapa ? `<br>${mapa}` : ""}</div>`
    : "";
  const pontos = itens(c, "loja_itens")
    .map((i) => tag("li", "", ((t) => (t ? `${ICONES_DA_LISTA[textoCru(i, "icone")] ?? ICONES_DA_LISTA.loja}<span>${t}</span>` : ""))(frase(c, "texto", trocas, i))))
    .join("");
  if (!capa && !endereco && !pontos) return { html: "", janela: "" };
  const olho = frase(c, "loja_olho", trocas);
  const grade = capa || endereco ? `<div class="loja-grid${capa && endereco ? "" : " so"}">${capa}${endereco}</div>` : "";
  const html = parte(c, "loja", { tag: "section", id: "loja", classe: "sec loja" },
    `<div class="in">${olho ? `<span class="olho">${olho}</span>` : ""}${tag("h2", "", frase(c, "loja_titulo", trocas))}${tag("p", ' class="lead"', frase(c, "loja_texto", trocas))}` +
    `${grade}${pontos ? `<ul class="lista">${pontos}</ul>` : ""}</div>`);
  return { html, janela: html ? video.janela : "" };
}

export function duvidas(c: ContextoDaPagina, trocas: Trocas): string {
  const perguntas = itens(c, "perguntas")
    .map((p, i) => {
      const pergunta = texto(p, "pergunta");
      const resposta = frase(c, "resposta", trocas, p);
      return pergunta && resposta ? `<details id="q-${i + 1}"><summary>${pergunta}</summary><p>${resposta}</p></details>` : "";
    })
    .join("");
  if (!perguntas) return "";
  const olho = frase(c, "duvidas_olho", trocas);
  const mais = texto(c.conteudo, "duvidas_zap");
  return parte(c, "duvidas", { tag: "section", id: "duvidas", classe: "sec duvidas" },
    `<div class="in">${olho ? `<span class="olho">${olho}</span>` : ""}${tag("h2", "", frase(c, "duvidas_titulo", trocas))}${perguntas}` +
    `${tag("p", ' class="legenda"', mais ? zap(c, "", mais) : "")}</div>`);
}

export function rodape(c: ContextoDaPagina, trocas: Trocas): string {
  const razao = textoCru(c.conteudo, "razao_social") || c.marca.nome;
  const politicas = c.marca.politicas
    .map((p) => {
      const href = p.url.startsWith("/") ? destinoDoLink(c, { tipo: "pagina", caminho: p.url }) : p.url;
      return c.modo === "previa" || !href ? `<a>${escapeHtml(p.nome)}</a>` : `<a href="${escapeHtml(href)}">${escapeHtml(p.nome)}</a>`;
    })
    .join(" · ");
  const catalogo = texto(c.conteudo, "rodape_catalogo");
  const doCatalogo = catalogo ? ancora(c, { tipo: "pagina", caminho: "/catalogo" }, {}, catalogo) : "";
  const linhas = [
    tag("p", ' class="nota-preco"', frase(c, "nota_preco", trocas)),
    tag("p", "", [razao ? escapeHtml(razao) : "", trocas.cnpj ? `CNPJ ${trocas.cnpj}` : ""].filter(Boolean).join(" · ")),
    tag("p", "", escapeHtml(enderecoEmUmaLinha(c.marca))),
    // A classe dá o alvo de 44px: a linha inteira ganha quando o catálogo entra nela.
    tag("p", doCatalogo ? ' class="rodape-link"' : "", [doCatalogo, politicas].filter(Boolean).join(" · ")),
  ].join("");
  return parte(c, "rodape", { tag: "footer" }, `<div class="in">${linhas}</div>`);
}

/** Os carimbos do estoque, iguais nos dois modelos. */
export const CAMPOS_DO_CARIMBO: readonly Campo[] = ([
  ["carimbo_um", "Carimbo: última unidade"], ["carimbo_ultimos", "Carimbo: de 2 a 5 unidades"],
  ["carimbo_restam", "Carimbo: de 6 a 15 unidades"], ["carimbo_prontos", "Carimbo: 16 unidades ou mais"],
] as const).map(([id, nome]) => ({
  id, nome, tipo: "texto", max: 24, opcional: true, ajuda: "{n} é a quantidade em estoque. Vazio: sem carimbo nesta faixa.",
}));
export const AJUDA_DO_BOTAO_ESGOTADO = "Abre o WhatsApp da loja perguntando quando volta. Vazio: só o aviso de esgotado.";

export const campo = (id: string, nome: string, max: number, o: { promessa?: true; linhas?: number; opcional?: true } = { opcional: true }): Campo =>
  ({ id, nome, tipo: "texto", max, ...o });
export const foto = (id: string, nome: string, proporcao: readonly [number, number], minimo: readonly [number, number]): Campo =>
  ({ id, nome, tipo: "foto", proporcao, minimo, opcional: true });
export const PROMESSA = { opcional: true, promessa: true } as const;
const produtos = (id: string, nome: string, max: number): Campo => ({ id, nome, tipo: "produtos", min: 0, max, opcional: true, papel: "compra" });

export const modeloLoja: Modelo = {
  id: "loja",
  mostraBrinde: true,
  mostraFrete: true,
  versao: 1,
  nome: "Loja",
  descricao: "A loja com prateleiras de produtos, sacola e pagamento",
  funil: "catalogo",
  corDoNavegador: "principal",
  partes: [
    {
      id: "avisos", nome: "Faixa de avisos", podeEsconder: true,
      campos: [{ id: "avisos", nome: "Avisos", tipo: "lista", min: 0, max: 8, opcional: true, item: [campo("texto", "Aviso", 70, PROMESSA)] }],
    },
    {
      id: "topo", nome: "Topo e menu",
      campos: [
        {
          id: "menu", nome: "Menu", ajuda: "O primeiro fica em destaque. As prateleiras entram sozinhas.", tipo: "lista", min: 0, max: 6, opcional: true,
          item: [
            campo("texto", "Nome", 30, {}),
            CAMPO_TEXTO_GAVETA,
            {
              id: "destino", nome: "Leva para", tipo: "escolha",
              opcoes: [
                { valor: "topo", nome: "O começo da página" }, { valor: "produtos", nome: "A prateleira principal" },
                { valor: "loja", nome: "A loja" }, { valor: "duvidas", nome: "As perguntas" }, { valor: "link", nome: "Outro lugar" },
              ],
            },
            { id: "link", nome: "Outro lugar", tipo: "link", opcional: true },
          ],
        },
        campo("botao_topo", "Botão do WhatsApp no topo", 24),
        campo("botao_menu", "Botão do WhatsApp no menu", 40),
        campo("mensagem_geral", "Mensagem desses botões", 200),
      ],
    },
    PARTE_DO_VISTO,
    {
      id: "destaques", nome: "Destaques", podeEsconder: true,
      campos: [
        foto("oferta_foto", "Destaque 1: foto", [4, 5], [560, 700]),
        campo("titulo", "Destaque 1: título", 70, {}),
        campo("oferta_rotulo", "Destaque 1: texto da etiqueta", 40),
        { ...campo("oferta_valor", "Destaque 1: valor da etiqueta", 30, PROMESSA), ajuda: "{menor} é o menor preço por peça do catálogo." },
        campo("oferta_botao", "Destaque 1: botão", 30),
        foto("loja_banner_foto", "Destaque 2: foto", [4, 5], [600, 750]),
        campo("loja_banner_selo", "Destaque 2: linha de cima", 40, PROMESSA),
        campo("loja_banner_titulo", "Destaque 2: título", 60),
        campo("loja_banner_texto", "Destaque 2: texto", 120, PROMESSA),
        campo("loja_banner_botao", "Destaque 2: botão do WhatsApp", 40),
        campo("loja_banner_mensagem", "Destaque 2: mensagem", 200),
        foto("envio_foto", "Destaque 3: foto", [4, 5], [600, 750]),
        campo("envio_selo", "Destaque 3: linha de cima", 40, PROMESSA),
        campo("envio_titulo", "Destaque 3: título", 60, PROMESSA),
        campo("envio_texto", "Destaque 3: texto", 120, PROMESSA),
        campo("envio_botao", "Destaque 3: botão", 30),
        {
          id: "envio_pergunta", nome: "Destaque 3: o botão abre qual pergunta", tipo: "escolha", opcional: true,
          opcoes: Array.from({ length: PERGUNTAS_MAX }, (_v, i) => ({ valor: String(i + 1), nome: `Pergunta ${i + 1}` })),
        },
      ],
    },
    {
      id: "destaque", nome: "Prateleira principal",
      campos: [
        campo("destaque_olho", "Linha de cima", 50),
        campo("destaque_titulo", "Título", 50),
        campo("destaque_menu", "Nome no menu", 40),
        { ...campo("destaque_bolha", "Nome curto no Início", 24), ajuda: "No bloco de categorias da página inicial. Vazio: o nome no menu." },
        campo("texto", "Texto", 160),
        produtos("destaque_produtos", "Produtos", 60),
      ],
    },
    {
      id: "bolhas", nome: "Categorias em bolhas", podeEsconder: true,
      campos: [campo("bolhas_titulo", "Título", 50), campo("item_um", "Como chamar um produto", 16), campo("item_muitos", "Como chamar vários", 16)],
    },
    {
      id: "brinde", nome: "Brinde", podeEsconder: true,
      campos: [
        { ...campo("brinde_selo", "Linha de cima", 60, PROMESSA), ajuda: "Só aparece com brinde ligado na Yampi. {minimo} é o valor da compra e {brinde}, o que vai junto." },
        { ...campo("brinde_nome", "O que vai junto com o pedido", 60, PROMESSA), ajuda: "Em branco, vale o nome do produto." },
        { id: "brinde_foto", nome: "Foto do brinde", tipo: "foto", proporcao: [1, 1], minimo: [120, 120], semCorte: true, opcional: true, ajuda: "Aparece inteira. Em branco, vale a foto do produto." },
      ],
    },
    {
      id: "prateleiras", nome: "Prateleiras",
      campos: [{
        id: "prateleiras", nome: "Prateleiras", tipo: "lista", min: 0, max: PRATELEIRAS_MAX, opcional: true,
        item: [
          campo("olho", "Linha de cima", 50),
          campo("titulo", "Título", 50),
          campo("texto", "Texto", 160),
          campo("menu", "Nome no menu", 40),
          {
            id: "estilo", nome: "Fundo", tipo: "escolha", opcional: true,
            opcoes: [{ valor: "claro", nome: "Claro" }, { valor: "branco", nome: "Branco" }, { valor: "escuro", nome: "Painel escuro" }, { valor: "azul", nome: "Painel colorido" }],
          },
          campo("bolha_nome", "Nome na bolha", 24),
          foto("bolha_foto", "Foto da bolha", [1, 1], [176, 176]),
          produtos("produtos", "Produtos", 200),
        ],
      }],
    },
    {
      id: "cartoes", nome: "Cartão do produto",
      campos: [
        campo("botao_comprar", "Botão de compra", 24, {}),
        campo("botao_ver", "Link para o produto inteiro", 30),
        campo("botao_zap", "Botão sem pagamento (WhatsApp)", 30),
        { ...campo("mensagem_compra", "Mensagem sem pagamento", 200), ajuda: "{produto} e {codigo} são trocados pelos do produto." },
        campo("esgotado", "Aviso de esgotado", 24),
        { ...campo("botao_esgotado", "Botão do produto esgotado", 30), ajuda: AJUDA_DO_BOTAO_ESGOTADO },
        { ...campo("mensagem_esgotado", "Mensagem do esgotado", 200), ajuda: "{produto} e {codigo} são trocados pelos do produto." },
        ...CAMPOS_DO_CARIMBO,
        campo("unidade", "Embaixo do preço", 30),
        campo("total_rotulo", "Antes do preço total", 30),
        {
          id: "extras", nome: "Detalhes por produto", ajuda: "Com o número de peças, a etiqueta mostra o preço de cada uma.", tipo: "lista", min: 0, max: 200, opcional: true,
          item: [
            { id: "produto", nome: "Produto", tipo: "produtos", min: 1, max: 1, papel: "dados" },
            campo("pecas", "Quantas peças vêm", 6),
            campo("quantidade", "Frase da quantidade", 40),
            { ...foto("foto", "Foto do cartão nesta página", [4, 5], [480, 600]), ajuda: "Vazio: a primeira foto do produto." },
            { ...campo("selo", "Selo nesta página", 40), ajuda: "No cartão daqui, no lugar do selo do produto." },
            campo("unidade", "Embaixo do preço", 30),
            campo("total_rotulo", "Antes do preço total", 30),
            campo("duracao", "Duração do vídeo", 8),
            { id: "destaque", nome: "Selo em destaque", tipo: "liga" },
          ],
        },
      ],
    },
    {
      id: "prova", nome: "Recados de clientes", podeEsconder: true,
      campos: [
        campo("prova_olho", "Linha de cima", 40),
        campo("prova_titulo", "Título", 90),
        { id: "prova_video", nome: "Vídeo", tipo: "video", opcional: true },
        foto("prova_capa", "Capa do vídeo", [9, 16], [540, 960]),
        campo("prova_video_titulo", "Nome do vídeo", 40),
        campo("prova_duracao", "Duração do vídeo", 30),
        {
          id: "prova_prints", nome: "Prints das mensagens", tipo: "lista", min: 0, max: 12, opcional: true,
          item: [{ id: "foto", nome: "Print", tipo: "foto", proporcao: [4, 3], minimo: [480, 80], semCorte: true }, campo("nome", "Quem escreveu", 30)],
        },
      ],
    },
    {
      id: "loja", nome: "A loja", podeEsconder: true,
      campos: [
        campo("loja_olho", "Linha de cima", 40),
        campo("loja_titulo", "Título", 80),
        campo("loja_texto", "Texto", 200),
        { id: "loja_video", nome: "Vídeo", tipo: "video", opcional: true },
        foto("loja_capa", "Capa do vídeo", [9, 16], [576, 1024]),
        campo("loja_video_titulo", "Nome do vídeo", 30),
        campo("loja_duracao", "Duração do vídeo", 30),
        { ...campo("loja_video_rodape", "Embaixo do nome da loja, nos vídeos", 60), ajuda: "Aparece no pé da janela do vídeo da loja e do vídeo dos recados." },
        campo("endereco_titulo", "Nome do lugar", 60),
        campo("endereco", "Endereço", 200, { opcional: true, linhas: 3 }),
        { id: "mapa", nome: "Link do mapa", tipo: "link", opcional: true },
        campo("mapa_texto", "Texto do link do mapa", 30),
        {
          id: "loja_itens", nome: "Lista de informações", tipo: "lista", min: 0, max: 6, opcional: true,
          item: [
            {
              id: "icone", nome: "Desenho", tipo: "escolha", opcional: true,
              opcoes: [{ valor: "loja", nome: "Loja" }, { valor: "video", nome: "Vídeo" }, { valor: "entrega", nome: "Entrega" }, { valor: "pagamento", nome: "Pagamento" }],
            },
            { ...campo("texto", "Texto", 200, { promessa: true, opcional: true }), ajuda: "[entre colchetes] vira link do WhatsApp; {cnpj} é o da loja." },
          ],
        },
      ],
    },
    {
      id: "duvidas", nome: "Perguntas", podeEsconder: true,
      campos: [
        campo("duvidas_olho", "Linha de cima", 40),
        campo("duvidas_titulo", "Título", 80),
        {
          id: "perguntas", nome: "Perguntas", tipo: "lista", min: 0, max: PERGUNTAS_MAX, opcional: true,
          item: [campo("pergunta", "Pergunta", 100, {}), campo("resposta", "Resposta", 500, { promessa: true, linhas: 3 })],
        },
        campo("duvidas_zap", "Link de outra dúvida (WhatsApp)", 60),
      ],
    },
    {
      id: "rodape", nome: "Rodapé",
      campos: [
        { ...campo("nota_preco", "Observação sobre preços", 300, { opcional: true, linhas: 2 }), ajuda: "{menor}, {menor_nome}, {menor_total} e {menor_prateleiras} são calculados; {mes} é o mês de hoje." },
        campo("razao_social", "Razão social", 120),
        { ...campo("rodape_catalogo", "Link para o catálogo", 40), ajuda: "Aparece no fim da página quando o catálogo está no ar." },
      ],
    },
    PARTE_DA_GAVETA,
  ],
  exemplo: EXEMPLO,
  css: CSS + CSS_DA_SACOLA + CSS_DA_GAVETA_COMPLETA + CSS_DO_VISTO,
  script: `${SCRIPT_DA_SACOLA};${SCRIPT_DA_GAVETA};${SCRIPT};${SCRIPT_DO_CARTAO}`,
  corpo(c) {
    const conta = { n: 0 };
    const principais = c.escondidas.includes("destaque") ? [] : montar(produtosDoCampo(c, "destaque_produtos"), conta);
    const prateleiras: Prateleira[] = c.escondidas.includes("prateleiras") ? [] : prateleirasEscritas(c.conteudo).flatMap(({ id, de }) => {
      const skus = valorDe(de, "produtos");
      const escolhidos = (Array.isArray(skus) ? (skus as unknown[]) : []).flatMap((s) => c.produtos.find((p) => p.sku === s) ?? []);
      const lista = montar(escolhidos, conta);
      if (!lista.length) return [];
      const titulo = texto(de, "titulo");
      return [{ id, olho: de, titulo, menu: texto(de, "menu") || titulo, classe: ESTILOS[textoCru(de, "estilo")] ?? "", itens: lista, de }];
    });
    const daPrateleira = prateleiras.flatMap((p) => p.itens);
    const trocas = marcasDe(c, [...principais, ...daPrateleira], daPrateleira);

    const recados = prova(c, trocas);
    const loja = aLoja(c, trocas);
    const perguntas = duvidas(c, trocas);
    // Sem nenhum link de pagamento na página (sem Yampi), não há o que pôr na sacola.
    const vende = c.modo === "previa" || [...principais, ...daPrateleira].some((i) => i.skus.some((s) => s.temEstoque && comprar(c, s.sku, {}, "x")));
    const menuPrincipal = principais.length ? texto(c.conteudo, "destaque_menu") || texto(c.conteudo, "destaque_titulo") : "";
    const ancoras: Ancoras = {
      produtos: principais.length > 0, loja: Boolean(loja.html), duvidas: Boolean(perguntas), vende,
      prateleiras: [
        ...(menuPrincipal ? [{ id: ID_DA_PRINCIPAL, menu: menuPrincipal } as Prateleira] : []),
        ...prateleiras,
      ],
    };

    const principal = principais.length
      ? secaoDeProdutos(c, {
          parte: "destaque", id: ID_DA_PRINCIPAL, classe: "sec prateleira painel",
          olho: frase(c, "destaque_olho", trocas), titulo: frase(c, "destaque_titulo", trocas), texto: frase(c, "texto", trocas), itens: principais,
        })
      : "";
    const secoes = prateleiras.map((p, i) => {
      const dela = { ...trocas, ...marcasDe(c, p.itens, daPrateleira) };
      dela.menor_prateleiras = trocas.menor_prateleiras;
      const ultima = i === prateleiras.length - 1 && p.classe.includes("painel") ? " ultima" : "";
      return secaoDeProdutos(c, {
        parte: "prateleiras", id: p.id, classe: `sec prateleira${p.classe}${ultima}`,
        olho: frase(c, "olho", dela, p.de), titulo: frase(c, "titulo", dela, p.de), texto: frase(c, "texto", dela, p.de), itens: p.itens,
      });
    });
    if (recados.html) secoes.splice(1, 0, recados.html);

    const janelas = [...principais, ...daPrateleira].map((i) => janelasDo(c, i)).join("") + recados.janela + loja.janela;
    const gaveta = !vende ? "" : gavetaCompleta(c);
    const pagina =
      SIMBOLOS + avisos(c) + topo(c, ancoras) + '<main id="topo">' + tiraDoVisto(c, [...principais, ...daPrateleira]) + destaques(c, trocas, ancoras, perguntas) + principal + bolhas(c, prateleiras) + (vende ? bilhete(c) : "") +
      secoes.join("") + loja.html + perguntas + "</main>" + rodape(c, trocas) + janelas + gaveta;
    const cores = [c.marca.cores.principal && "cor-p", c.marca.cores.destaque && "cor-d", (c.marca.cores.fundo || c.marca.cores.texto) && "cor-f"].filter(Boolean).join(" ");
    return cores ? `<div class="pg ${cores}">${pagina}</div>` : pagina;
  },
};
