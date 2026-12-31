/**
 * Catálogo: chamada, grade por categoria com filtro, ficha do produto com o botão do WhatsApp, como funciona, a loja e
 * rodapé. Uma linha de `site_pages` atende a página geral, uma por categoria e, no catálogo que as liga, uma por produto
 * (`pagina-do-produto.ts`).
 *
 * Produto, foto e preço vêm do catálogo da loja na montagem. O filtro é um link (uma página por categoria), que na geral
 * o script troca por mostrar e esconder, e a ficha é um `popover`: os dois funcionam sem JavaScript.
 */
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { caminhoValido, SEM_CATEGORIA, slugDaCategoria } from "../caminho";
import { valorDe } from "../campos";
import { enderecoEmUmaLinha, logoSobre } from "../marca";
import { ancora, imagemDaFoto, imagemDoProduto, itens, ligado, logoDoInicio, parte, produtosDoCampo, fotoDoCartao, texto, textoDaLinha, textoComQuebras, textoCru, videoDoCampo, destinoDoLink, linkDoCartao, mesDeAgora } from "../partes";
import type { ContextoDaPagina, ItemDeLista, Modelo, OndeTemPagina, ValorDeLink } from "../tipos";
import { CSS } from "./css";
import { CSS_DO_PRODUTO } from "./css-do-produto";
import { EXEMPLO } from "./exemplo";
import { ICONE_DO_MENU, ICONE_DO_WHATSAPP, ICONES_DOS_PASSOS, SIMBOLOS } from "./icones";
import { abreAqui, buscaDaPagina, O_QUE_O_CARTAO_ABRE, paginaDoProduto, PARTES_DO_PRODUTO, type Aberto } from "./pagina-do-produto";
import { agruparPorProduto, porCategoria, reais, valorEmReais, type Cartao, linhaDoSku, pecasDe } from "./produtos";
import { SCRIPT } from "./script";
import { atalhosDaLoja, CAMPO_TEXTO_GAVETA, listaDeAtalhos } from "../loja";
import { ICONE_DA_SACOLA } from "../loja/icones";
import { SCRIPT_DO_CONTADOR } from "../sacola/contador.gerado";

/** A esteira sem produto escolhido: os primeiros que têm foto. */
const NA_ESTEIRA = 16;
/** Acima disto o navegador só desenha o cartão que está perto da tela. */
const MUITOS = 40;
/** Os cartões no fim da página de um produto. */
const OUTROS = 3;

type Grupo = { slug: string; nome: string; chip: string; titulo: string; texto: string; sub: string; cartoes: Cartao[] };

/** `*trecho*` vira destaque. Recebe o texto já escapado. */
const enfase = (html: string) => html.replace(/\*([^*<>]+)\*/g, "<em>$1</em>");
const quantos = (c: ContextoDaPagina, n: number) =>
  `${n} ${textoCru(c.conteudo, n === 1 ? "item_um" : "item_muitos") || (n === 1 ? "produto" : "produtos")}`;

function cartoesDaPagina(c: OndeTemPagina): Cartao[] {
  const esconde = textoCru(c.conteudo, "sem_estoque") === "esconder";
  return agruparPorProduto(c.produtos).filter((p) => p.temEstoque || !esconde);
}

const escolhidosDe = (item: ItemDeLista): string[] => (Array.isArray(item.produtos) ? (item.produtos as string[]) : []);
const comTextos = (item: ItemDeLista, nome: string) =>
  ({ nome, chip: textoCru(item, "chip").trim() || nome, titulo: textoCru(item, "titulo").trim() || nome, texto: textoCru(item, "texto"), sub: textoCru(item, "sub") });

/**
 * Os grupos que a loja montou (itens com produtos) e o endereço de cada um, na ordem da lista. O endereço sai do nome no
 * filtro, senão do título, e não repete o de outro grupo nem o de categoria de algum produto da página. Contam também os
 * escolhidos e os esgotados: o endereço não muda quando um produto acaba ou entra num grupo.
 */
function montados(c: OndeTemPagina): { slug: string; item: ItemDeLista; nome: string; produtos: string[] }[] {
  const lista = itens(c, "grupos").filter((item) => escolhidosDe(item).length);
  if (!lista.length) return [];
  const usados = new Set(porCategoria(agruparPorProduto(c.produtos)).map((g) => g.slug));
  return lista.map((item, i) => {
    const nome = ["chip", "titulo", "categoria"].map((id) => textoCru(item, id).trim()).find(Boolean) || `Grupo ${i + 1}`;
    const base = slugDaCategoria(nome);
    let slug = base;
    for (let n = 2; usados.has(slug); n++) slug = `${base}-${n}`;
    usados.add(slug);
    return { slug, item, nome, produtos: escolhidosDe(item) };
  });
}

/**
 * Primeiro os grupos da loja, com o produto no primeiro que o escolheu. Depois o resto por categoria: as da lista na
 * ordem dela e as que ela não citou na ordem dos produtos.
 */
function grupos(c: OndeTemPagina, cartoes: readonly Cartao[]): Grupo[] {
  const postos = new Set<Cartao>();
  const daLoja = montados(c).flatMap(({ slug, item, nome, produtos }): Grupo[] => {
    const dele = produtos.flatMap((sku) => {
      const p = cartoes.find((x) => x.skus.includes(sku));
      if (!p || postos.has(p)) return [];
      postos.add(p);
      return [p];
    });
    return dele.length ? [{ slug, ...comTextos(item, nome), cartoes: dele }] : [];
  });
  const ditos = new Map<string, { posicao: number; item: ItemDeLista }>();
  itens(c, "grupos").forEach((item, posicao) => {
    const nome = textoCru(item, "categoria");
    const slug = nome && !escolhidosDe(item).length ? slugDaCategoria(nome) : "";
    if (slug && !ditos.has(slug)) ditos.set(slug, { posicao, item });
  });
  const resto = porCategoria(cartoes.filter((p) => !postos.has(p)))
    .map((g) => ({ ...g, ...comTextos(ditos.get(g.slug)?.item ?? {}, g.nome) }))
    .sort((a, b) => (ditos.get(a.slug)?.posicao ?? Infinity) - (ditos.get(b.slug)?.posicao ?? Infinity));
  return [...daLoja, ...resto];
}

/**
 * Os que têm página embaixo desta (`cartao_abre`). O endereço de grupo ou de categoria vem primeiro: `<catálogo>/<slug>` já
 * era dele. No catálogo que é a página inicial não há: `/<slug>` seria o endereço de outra página.
 */
function comPagina(c: OndeTemPagina, cartoes: readonly Cartao[]): Cartao[] {
  if (!abreAqui(c.conteudo) || !ligado(c.conteudo, "mostrar_preco") || c.caminho === "/") return [];
  const escolhidos = valorDe(c.conteudo, "na_compra");
  const naCompra = new Set(Array.isArray(escolhidos) ? (escolhidos as unknown[]) : []);
  const ocupados = new Set([...porCategoria(agruparPorProduto(c.produtos)), ...montados(c)].map((g) => g.slug));
  return cartoes.filter((p) => !p.skus.some((sku) => naCompra.has(sku)) && !ocupados.has(p.slug) && caminhoValido(`${c.caminho}/${p.slug}`));
}

/** O produto desta visita e o grupo dele na lista; null = a visita é da lista inteira ou de uma categoria. */
function produtoAberto(c: ContextoDaPagina, cartoes: readonly Cartao[], lista: readonly Grupo[]): Aberto | null {
  const cartao = c.filho === null ? undefined : comPagina(c, cartoes).find((p) => p.slug === c.filho);
  if (!cartao) return null;
  const dono = lista.find((g) => g.cartoes.includes(cartao))!;
  // "Outros" não diz nada de um produto sozinho.
  const titulo = dono.titulo === SEM_CATEGORIA ? "" : dono.titulo;
  return { cartao, grupo: { titulo, sub: dono.sub, menor: marcasDosFatos(c, dono.cartoes)["{menor}"]! }, total: cartoes.length };
}

/** O link geral do WhatsApp; some sem número na marca. */
function zap(c: ContextoDaPagina, classe: string, html: string, rotulo?: string): string {
  const link: ValorDeLink = { tipo: "whatsapp", mensagem: textoCru(c.conteudo, "mensagem_geral") };
  const a = ancora(c, link, { classe }, html);
  return rotulo ? a.replace("<a", () => `<a aria-label="${escapeHtml(rotulo)}"`) : a;
}

function avisos(c: ContextoDaPagina): string {
  const textos = itens(c, "avisos").map((a) => texto(a, "texto")).filter(Boolean);
  if (!textos.length) return "";
  const volta = textos.map((t) => `<span>${t}</span>`).join("");
  return parte(c, "avisos", { tag: "div", classe: "avisos" },
    `<p class="sr">${textos.join(". ")}.</p><div class="avisos-trilho" aria-hidden="true">${volta}${volta}</div>`);
}

/**
 * O atalho para o carrinho, que abre na Loja (`#carrinho`). Só com a Loja no ar e algo à venda aqui. A contagem vem do
 * que a sacola guardou no navegador (`sacola/contador.ts`); sem JavaScript é só o link.
 */
function carrinho(c: ContextoDaPagina, temOQueVender: boolean): string {
  const caminho = temOQueVender && c.loja ? c.noAr(c.loja.caminho) : null;
  if (!caminho) return "";
  const href = c.modo === "previa" ? "" : ` href="${escapeHtml(c.endereco(caminho))}#carrinho"`;
  const chave = c.venda ? ` data-sacola-contador="${escapeHtml(c.venda.sacola)}"` : "";
  return `<a class="cab-saco"${href}${chave}>${ICONE_DA_SACOLA}<span class="sr">Ver o carrinho</span> <span class="gs-conta" hidden></span></a>`;
}

function topo(c: ContextoDaPagina, temOQueVender: boolean): string {
  const links = itens(c, "menu").flatMap((i) => {
    const link = valorDe(i, "link") as ValorDeLink | null;
    const nome = texto(i, "texto");
    const naGaveta = textoCru(i, "texto_gaveta").trim() ? texto(i, "texto_gaveta") : nome;
    return nome && link && (c.modo === "previa" || destinoDoLink(c, link)) ? [{ link, nome, naGaveta }] : [];
  });
  const botao = textoCru(c.conteudo, "botao_topo");
  const itensDaGaveta = links.map((l, i) => (i ? ancora(c, l.link, {}, l.naGaveta) : ancora(c, l.link, { classe: "cab-forte" }, `${l.naGaveta} <i aria-hidden="true">→</i>`)));
  const gaveta = (itensDaGaveta[0] ?? "") + listaDeAtalhos(c, atalhosDaLoja(c)) + itensDaGaveta.slice(1).join("");
  const menu = `<details class="cab-menu"><summary aria-label="Abrir o menu">${ICONE_DO_MENU}</summary><nav class="cab-gaveta" aria-label="Menu da loja">${gaveta}${zap(c, "cab-zap-largo", `${ICONE_DO_WHATSAPP}<span>Falar com a loja no WhatsApp</span>`)}</nav></details>`;
  const idDoLogo = logoSobre(c.marca, { principalDe: CSS });
  const logo = idDoLogo ? imagemDaFoto({ src: `/_next/image?url=${encodeURIComponent(`/api/p/media/${idDoLogo}`)}&w=384&q=75`, alt: c.marca.nome, foco: "" }, { sizes: "90px", carregamento: "normal", largura: 68, altura: 30 }) : "";
  const inicio = logoDoInicio(c, "cab-logo", logo || `<b>${escapeHtml(c.marca.nome)}</b>`);
  return parte(c, "topo", { tag: "header", classe: "cab" },
    `<div class="cab-in">${menu}${inicio}<nav class="cab-links" aria-label="Menu">${links.map((l) => ancora(c, l.link, {}, l.nome)).join("")}</nav>${zap(c, "cab-zap", `${ICONE_DO_WHATSAPP}<span>${escapeHtml(botao)}</span>`, "Falar com a loja no WhatsApp")}${carrinho(c, temOQueVender)}</div>`);
}

export function esteira(c: ContextoDaPagina, cartoes: readonly Cartao[]): string {
  // Só o que tem cartão: o que a loja manda esconder também sai daqui.
  const naPagina = new Set(cartoes.flatMap((p) => p.skus));
  const escolhidos = produtosDoCampo(c, "esteira").filter((p) => naPagina.has(p.sku));
  const donos = escolhidos.length
    ? escolhidos.map((p) => ({ skus: [p.sku, ...(cartoes.find((x) => x.skus.includes(p.sku))?.skus ?? [])], fotos: p.fotos }))
    : cartoes.slice(0, NA_ESTEIRA).map((p) => ({ skus: [p.sku, ...p.skus], fotos: p.fotos }));
  const volta = donos
    .map((p) => fotoDoCartao(c, p, { carregamento: "lazy", largura: 576, altura: 600, sizes: "(min-width:1000px) 230px, 150px" }))
    .filter(Boolean)
    .map((img) => `<li>${img}</li>`)
    .join("");
  return volta ? `<div class="esteira" aria-hidden="true"><ul>${volta}${volta}</ul></div>` : "";
}

/** `{itens}` = quantos cartões a página geral mostra; `{menor}` = o menor preço por peça entre eles (sem peças, o menor preço). */
function marcasDosFatos(c: ContextoDaPagina, cartoes: readonly Cartao[]): Record<string, string> {
  const linhas = itens(c, "extras");
  const aVenda = cartoes.filter((p) => p.temEstoque);
  const porPeca = aVenda.flatMap((p) => {
    const extra = linhaDoSku(linhas, p.sku);
    const pecas = extra ? pecasDe(textoCru(extra, "pecas")) : 0;
    return pecas ? [p.preco / pecas] : [];
  });
  const valores = porPeca.length ? porPeca : aVenda.map((p) => p.preco);
  return { "{itens}": cartoes.length ? String(cartoes.length) : "", "{menor}": valores.length ? reais(Math.min(...valores)) : "" };
}

/** Os números da loja; o que cita uma conta sem valor sai inteiro. */
function fatosDa(c: ContextoDaPagina, cartoes: readonly Cartao[]): string {
  const marcas = marcasDosFatos(c, cartoes);
  return itens(c, "fatos")
    .flatMap((f) => {
      let falta = false;
      const valor = texto(f, "valor").replace(/\{(itens|menor)\}/g, (marca) => {
        falta ||= !marcas[marca];
        return marcas[marca]!;
      });
      return falta ? [] : [`<span>${texto(f, "rotulo")}<b>${valor}</b></span>`];
    })
    .join("");
}

function chamada(c: ContextoDaPagina, cartoes: readonly Cartao[]): string {
  const selo = texto(c.conteudo, "selo");
  const titulo = textoComQuebras(c.conteudo, "titulo");
  const destaque = texto(c.conteudo, "titulo_destaque");
  const forte = texto(c.conteudo, "destaque");
  const fatos = fatosDa(c, cartoes);
  return parte(c, "chamada", { tag: "header", classe: "hero escuro" },
    `<div class="in">${selo ? `<span class="eyebrow">${selo}</span>` : ""}<h1>${titulo}${destaque ? ` <em>${destaque}</em>` : ""}</h1>` +
    `<p class="lead">${forte ? `<b>${forte}</b> ` : ""}${texto(c.conteudo, "texto")}</p>${fatos ? `<div class="fatos">${fatos}</div>` : ""}</div>` +
    esteira(c, cartoes));
}

/** O que a loja disse a mais do produto: peças (a conta por peça) e o preço de revenda (o lucro). Todo número sai do preço da tabela. */
function conta(c: ContextoDaPagina, p: Cartao): { etiqueta: string; linha: string } {
  if (!ligado(c.conteudo, "mostrar_preco")) return { etiqueta: "", linha: "" };
  const extra = linhaDoSku(itens(c, "extras"), p.sku);
  const pecas = extra ? pecasDe(textoCru(extra, "pecas")) : 0;
  const item = texto(c.conteudo, "item_um") || "produto";
  const apartir = p.aPartirDe ? "a partir de " : "";
  if (!extra || !pecas) {
    return {
      etiqueta: `<b>${reais(p.preco)}</b><small>${apartir}o ${item}</small>`,
      linha: p.precoCheio ? `de <s>${reais(p.precoCheio)}</s>` : "",
    };
  }
  const revenda = valorEmReais(textoCru(extra, "revenda"));
  const lucro = revenda === null ? 0 : revenda * pecas - p.preco;
  const rotulo = texto(extra, "revenda_rotulo") || "a peça";
  return {
    etiqueta: `<b>${reais(p.preco / pecas)}</b><small>${apartir}${texto(extra, "unidade") || "a peça"}</small>`,
    linha: `<b>${reais(p.preco)}</b> o ${item}${lucro > 0 ? ` <span class="lucro">lucro bruto de <b>${reais(lucro)}</b> vendendo a ${reais(revenda!)} ${rotulo}</span>` : ""}`,
  };
}

const idDaFicha = (p: Cartao) => `k-${escapeHtml(p.slug)}`;
const juntas = (...partes: (string | null)[]) => partes.filter((v): v is string => Boolean(v)).map(escapeHtml).join(" · ");
const linhaDaFicha = (p: Cartao) => juntas(p.vitrine.resumo, p.vitrine.idades);

/** No cartão a quantidade, quando a loja disse, entra no lugar do resumo; a deste SKU ou, sem ela, a de outra variação. */
function linhaDoCartao(c: ContextoDaPagina, p: Cartao): string {
  const quantidade = textoDaLinha(c, [p.sku, ...p.skus], "quantidade");
  return juntas(quantidade || p.vitrine.resumo, p.vitrine.idades);
}

/** O que o botão do cartão diz. Sem espaço antes da seta: num `flex` ele vira mais um vão, e o texto quebra na tela estreita. */
const rotuloDoCartao = (c: ContextoDaPagina, p: Cartao) =>
  `${texto(c.conteudo, "botao_ver")}<span class="sr">: ${escapeHtml(p.nome)}</span><i aria-hidden="true">→</i>`;

/**
 * A página do produto neste catálogo (`aqui`) ou, sem ela, a de compra no ar: o cartão leva a ela no lugar de abrir a
 * ficha. As duas mostram o preço: na loja que não o mostra aqui, fica a ficha. "" = ficha.
 */
function paraOProduto(c: ContextoDaPagina, p: Cartao, aqui: readonly Cartao[]): string {
  if (!ligado(c.conteudo, "mostrar_preco")) return "";
  if (!aqui.includes(p)) return linkDoCartao(c, p.slug, { classe: "ver" }, rotuloDoCartao(c, p));
  const href = c.modo === "previa" ? "" : ` href="${escapeHtml(c.endereco(`${c.caminho}/${p.slug}`))}"`;
  return `<a class="ver"${href}>${rotuloDoCartao(c, p)}</a>`;
}

function cartao(c: ContextoDaPagina, p: Cartao, aqui: readonly Cartao[]): string {
  const nome = escapeHtml(p.nome);
  const skus = [p.sku, ...p.skus];
  const foto = fotoDoCartao(c, { skus, fotos: p.fotos }, { carregamento: "lazy", largura: 576, altura: 600, sizes: "(min-width:1000px) 340px, (min-width:700px) 48vw, 40vw" });
  const { etiqueta, linha } = conta(c, p);
  const resumo = linhaDoCartao(c, p);
  const doSelo = textoDaLinha(c, skus, "selo") || p.vitrine.selo;
  const selo = doSelo ? `<p class="selo">${escapeHtml(doSelo)}</p>` : "";
  const esgotado = p.temEstoque ? "" : `<p class="selo esgotado">${texto(c.conteudo, "esgotado") || "Esgotado"}</p>`;
  return (
    `<article class="card rv"><div class="foto">${foto}</div><div class="info">` +
    (etiqueta ? `<span class="tag">${etiqueta}</span>` : "") +
    `<h3>${nome}</h3>${resumo ? `<p class="q">${resumo}</p>` : ""}${selo}${esgotado}<p class="kit">${linha}</p>` +
    (paraOProduto(c, p, aqui) || `<button class="ver" type="button" popovertarget="${idDaFicha(p)}">${rotuloDoCartao(c, p)}</button>`) +
    "</div></article>"
  );
}

/** A ficha fica fora da grade e fechada: a foto dela só baixa quando abre. */
function ficha(c: ContextoDaPagina, p: Cartao): string {
  const id = idDaFicha(p);
  const titulo = `t-${escapeHtml(p.slug)}`;
  const nome = escapeHtml(p.nome);
  const fotos = p.fotos
    .map((f) => imagemDoProduto({ url: f.url, alt: f.alt || p.nome }, { carregamento: "lazy", largura: 576, altura: 720, sizes: "(min-width:560px) 520px, 92vw" }))
    .join("");
  const resumo = linhaDaFicha(p);
  const noKit = p.vitrine.noKit.map((i) => `<li>${escapeHtml(i)}</li>`).join("");
  const preco = ligado(c.conteudo, "mostrar_preco")
    ? `<p class="preco">${p.aPartirDe ? "a partir de " : ""}${p.precoCheio ? `<s>${reais(p.precoCheio)}</s> ` : ""}<b>${reais(p.preco)}</b></p>`
    : "";
  const mensagem = textoCru(c.conteudo, "mensagem").replaceAll("{produto}", () => p.nome).replaceAll("{codigo}", () => p.sku);
  const botao = ancora(c, { tipo: "whatsapp", mensagem }, { classe: "btn-zap" }, `${ICONE_DO_WHATSAPP}<span>${texto(c.conteudo, "botao_ficha")}</span>`);
  return (
    `<div class="ficha" id="${id}" popover role="dialog" aria-labelledby="${titulo}" data-girumo-produto="${escapeHtml(p.sku)}">` +
    `<button class="x" type="button" popovertarget="${id}" popovertargetaction="hide" aria-label="Fechar" autofocus>✕</button>` +
    (fotos ? `<div class="fotos-p">${fotos}</div>` : "") +
    `<div class="corpo"><h3 id="${titulo}">${nome}</h3>${resumo ? `<p>${resumo}</p>` : ""}${p.temEstoque ? "" : `<p>${texto(c.conteudo, "esgotado") || "Esgotado"}</p>`}${preco}` +
    (noKit ? `<h4>O que vem</h4><ul>${noKit}</ul>` : "") +
    videoDoCampo(c, "video", { titulo: `Vídeo: ${p.nome}` }, { video: p.vitrine.video }) +
    botao +
    "</div></div>"
  );
}

/** Só a geral tem todos os grupos no HTML: é nela que o filtro troca os cartões sem abrir outra página (`script.ts`). */
const naGeral = (c: ContextoDaPagina, dados: string) => (c.filho === null ? dados : "");

/** Sem JavaScript o filtro é o que é: um link para a página de cada categoria, já na altura da grade. */
function filtro(c: ContextoDaPagina, lista: readonly Grupo[]): string {
  // Na página inicial da loja não há `/<categoria>`: o endereço seria de outra página.
  if (c.caminho === "/" || !caminhoValido(c.caminho) || !lista.length) return "";
  const total = lista.reduce((n, g) => n + g.cartoes.length, 0);
  const chip = (nome: string, n: number, slug: string, atual: boolean) => {
    const href = c.modo === "previa" ? "" : ` href="${escapeHtml(c.endereco(slug ? `${c.caminho}/${slug}` : c.caminho))}#kits"`;
    const dados = naGeral(c, ` data-grupo="${escapeHtml(slug)}" data-conta="${escapeHtml(quantos(c, n))}"`);
    return `<a class="chip"${href}${dados}${atual ? ' aria-current="page"' : ""}>${escapeHtml(nome)} <small>${n}</small></a>`;
  };
  const atual = lista.find((g) => g.slug === c.filho);
  return (
    '<nav class="filtro" aria-label="Filtrar por categoria"><div class="in">' +
    chip("Todos", total, "", !atual) +
    lista.map((g) => chip(g.chip, g.cartoes.length, g.slug, g === atual)).join("") +
    `<span class="conta-kits" aria-live="polite">${escapeHtml(quantos(c, atual ? atual.cartoes.length : total))}</span></div></nav>`
  );
}

function grade(c: ContextoDaPagina, lista: readonly Grupo[], aqui: readonly Cartao[]): string {
  const visiveis = c.filho === null ? lista : lista.filter((g) => g.slug === c.filho);
  if (!visiveis.length) {
    const vazio = texto(c.conteudo, "vazio");
    return parte(c, "grade", { tag: "section", id: "kits", classe: "kits" },
      `<div class="in"><div class="vazio">${vazio ? `<p class="lead">${vazio}</p>` : ""}${zap(c, "btn-zap", `${ICONE_DO_WHATSAPP}<span>${texto(c.conteudo, "botao_ficha")}</span>`)}</div></div>`);
  }
  const muitos = visiveis.reduce((n, g) => n + g.cartoes.length, 0) > MUITOS ? " muitos" : "";
  const blocos = visiveis
    .map((g) => {
      const dados = naGeral(c, ` data-grupo="${escapeHtml(g.slug)}"`);
      return (
        `<div class="grupo-t"${dados}><h2>${escapeHtml(g.titulo)}</h2>${g.texto ? `<p>${escapeHtml(g.texto)}</p>` : ""}</div>` +
        `<div class="cards${muitos}"${dados}>${g.cartoes.map((p) => cartao(c, p, aqui)).join("")}</div>`
      );
    })
    .join("");
  const nota = texto(c.conteudo, "nota").replaceAll("{mes}", mesDeAgora());
  return (
    filtro(c, lista) +
    "<main>" +
    parte(c, "grade", { tag: "section", id: "kits", classe: "kits" },
      `<div class="in">${blocos}${nota ? `<p class="nota">${nota}</p>` : ""}</div>${visiveis.flatMap((g) => g.cartoes).filter((p) => !paraOProduto(c, p, aqui)).map((p) => ficha(c, p)).join("")}`)
  );
}

/** Os outros do grupo na página de um produto; sem mais ninguém nele, os primeiros do catálogo. Só quem tem para onde levar. */
function outros(c: ContextoDaPagina, { cartao: aberto }: Aberto, lista: readonly Grupo[], aqui: readonly Cartao[]): string {
  const deles = (cartoes: readonly Cartao[]) => cartoes.filter((p) => p !== aberto && paraOProduto(c, p, aqui));
  const doGrupo = deles(lista.find((g) => g.cartoes.includes(aberto))?.cartoes ?? []);
  return (doGrupo.length ? doGrupo : deles(lista.flatMap((g) => g.cartoes))).slice(0, OUTROS).map((p) => cartao(c, p, aqui)).join("");
}

function comoFunciona(c: ContextoDaPagina): string {
  const passos = itens(c, "passos")
    .map((p, i) =>
      `<li class="etapa"><span class="no">${ICONES_DOS_PASSOS[i % ICONES_DOS_PASSOS.length]}</span><div><small>${texto(p, "quando")}</small><b>${texto(p, "titulo")}</b><p>${enfase(texto(p, "texto"))}</p></div></li>`)
    .join("");
  if (!passos) return "";
  const selo = texto(c.conteudo, "como_selo");
  const titulo = texto(c.conteudo, "como_titulo");
  const sub = texto(c.conteudo, "como_texto");
  return parte(c, "como-funciona", { tag: "section", id: "como" },
    `<div class="in">${selo ? `<span class="eyebrow">${selo}</span>` : ""}${titulo ? `<h2>${titulo}</h2>` : ""}${sub ? `<p class="lead">${sub}</p>` : ""}<ol class="jornada rv">${passos}</ol></div>`);
}

function aLoja(c: ContextoDaPagina): string {
  const fotos = [1, 2]
    .map((n) => imagemDaFoto(c.foto(`foto_loja_${n}`), { sizes: "(min-width:860px) 270px, 45vw", carregamento: "lazy" }))
    .filter(Boolean)
    .map((img) => `<div class="moldura rv">${img}</div>`)
    .join("");
  const dados = itens(c, "dados")
    .map((d) => {
      const link = valorDe(d, "link") as ValorDeLink | null;
      const ir = link && texto(d, "link_texto") ? ancora(c, link, {}, texto(d, "link_texto")) : "";
      const p = [enfase(texto(d, "texto")), ir].filter(Boolean).join(" · ");
      return `<div><small>${texto(d, "rotulo")}</small><b>${texto(d, "titulo")}</b>${p ? `<p>${p}</p>` : ""}</div>`;
    })
    .join("");
  if (!fotos && !dados) return "";
  const selo = texto(c.conteudo, "loja_selo");
  const titulo = texto(c.conteudo, "loja_titulo");
  return parte(c, "loja", { tag: "section", classe: "loja escuro" },
    `<div class="in">${fotos ? `<div class="fotos">${fotos}</div>` : ""}<div>${selo ? `<span class="eyebrow">${selo}</span>` : ""}${titulo ? `<h2>${titulo}</h2>` : ""}<div class="dados dados-loja">${dados}</div></div></div>`);
}

function rodape(c: ContextoDaPagina): string {
  const razao = textoCru(c.conteudo, "razao_social") || c.marca.nome;
  const cnpj = c.marca.cnpj?.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5");
  const politicas = c.marca.politicas
    .map((p) => {
      const href = p.url.startsWith("/") ? destinoDoLink(c, { tipo: "pagina", caminho: p.url }) : p.url;
      return c.modo === "previa" || !href ? `<a>${escapeHtml(p.nome)}</a>` : `<a href="${escapeHtml(href)}">${escapeHtml(p.nome)}</a>`;
    })
    .join(" · ");
  const linhas = [
    [razao ? `<b>${escapeHtml(razao)}</b>` : "", cnpj ? `CNPJ ${cnpj}` : ""].filter(Boolean).join(" · "),
    escapeHtml(enderecoEmUmaLinha(c.marca)),
    politicas,
  ];
  return `<div class="in">${linhas.filter(Boolean).map((l) => `<p>${l}</p>`).join("")}</div>`;
}

const foto = (id: string, nome: string) =>
  ({ id, nome, tipo: "foto", proporcao: [4, 5], minimo: [480, 600], opcional: true }) as const;

export const modeloCatalogo: Modelo = {
  id: "catalogo",
  versao: 1,
  nome: "Catálogo",
  descricao: "Os produtos da loja por categoria, com o pedido pelo WhatsApp",
  funil: "catalogo",
  filhos: "categoria",
  semSacola: true,
  // O atalho do carrinho leva à Loja, e o menu do celular lista as prateleiras dela.
  prateleirasDaLoja: true,
  partes: [
    {
      id: "avisos", nome: "Faixa de avisos", podeEsconder: true,
      campos: [{ id: "avisos", nome: "Avisos", tipo: "lista", min: 0, max: 8, opcional: true, item: [{ id: "texto", nome: "Aviso", tipo: "texto", max: 60, promessa: true }] }],
    },
    {
      id: "topo", nome: "Topo",
      campos: [
        {
          id: "menu", nome: "Menu", tipo: "lista", min: 0, max: 6, opcional: true,
          item: [{ id: "texto", nome: "Nome", tipo: "texto", max: 30 }, CAMPO_TEXTO_GAVETA, { id: "link", nome: "Leva para", tipo: "link" }],
        },
        { id: "botao_topo", nome: "Botão do WhatsApp", tipo: "texto", max: 24 },
        { id: "mensagem_geral", nome: "Mensagem do botão", tipo: "texto", max: 200 },
      ],
    },
    {
      id: "chamada", nome: "Chamada",
      campos: [
        { id: "selo", nome: "Linha de cima", tipo: "texto", max: 60, opcional: true },
        { id: "titulo", nome: "Título", tipo: "texto", max: 60, linhas: 2 },
        { id: "titulo_destaque", nome: "Destaque do título", tipo: "texto", max: 30, opcional: true },
        { id: "destaque", nome: "Frase em negrito", tipo: "texto", max: 100, opcional: true, promessa: true },
        { id: "texto", nome: "Texto", tipo: "texto", max: 300, linhas: 3, promessa: true },
        {
          id: "fatos", nome: "Números da loja", tipo: "lista", min: 0, max: 4, opcional: true,
          item: [{ id: "rotulo", nome: "Nome", tipo: "texto", max: 30 }, { id: "valor", nome: "Valor", ajuda: "{itens} vira quantos produtos há; {menor}, o menor preço por peça.", tipo: "texto", max: 24, promessa: true }],
        },
        { id: "esteira", nome: "Fotos que passam", ajuda: "Vazio = os primeiros produtos com foto.", tipo: "produtos", min: 0, max: 16, opcional: true },
      ],
    },
    {
      id: "grade", nome: "Produtos",
      campos: [
        {
          id: "grupos", nome: "Grupos e categorias",
          ajuda: "Monte um grupo escolhendo os produtos, ou escreva o nome de uma categoria da Yampi para dar ordem e texto a ela. Os grupos aparecem primeiro; o que ficar de fora aparece depois, por categoria.",
          tipo: "lista", min: 0, max: 30, opcional: true,
          precisaDeUm: { campos: ["categoria", "produtos"], aviso: "Sem produtos e sem categoria, este item não aparece." },
          item: [
            { id: "categoria", nome: "Categoria na Yampi", tipo: "texto", max: 80, opcional: true },
            { id: "produtos", nome: "Produtos do grupo", ajuda: "Com produtos escolhidos, a categoria não é usada.", tipo: "produtos", min: 0, max: 200, opcional: true },
            { id: "chip", nome: "Nome no filtro", tipo: "texto", max: 30, opcional: true },
            { id: "titulo", nome: "Título", tipo: "texto", max: 60, opcional: true },
            { id: "texto", nome: "Texto", tipo: "texto", max: 140, opcional: true, promessa: true },
            {
              id: "sub", nome: "Linha na página do produto", tipo: "texto", max: 80, opcional: true, promessa: true,
              ajuda: "Depois do nome do grupo, no catálogo em que cada produto tem a própria página. {menor} é o menor preço por peça do grupo.",
            },
          ],
        },
        { id: "item_um", nome: "Como chamar um produto", tipo: "texto", max: 16 },
        { id: "item_muitos", nome: "Como chamar vários", tipo: "texto", max: 16 },
        { id: "botao_ver", nome: "Botão do cartão", tipo: "texto", max: 24 },
        O_QUE_O_CARTAO_ABRE,
        { id: "mostrar_preco", nome: "Mostrar o preço", tipo: "liga" },
        {
          id: "sem_estoque", nome: "Produto sem estoque", tipo: "escolha",
          opcoes: [{ valor: "mostrar", nome: "Aparece como esgotado" }, { valor: "esconder", nome: "Não aparece" }],
        },
        { id: "esgotado", nome: "Aviso de esgotado", tipo: "texto", max: 30, opcional: true },
        {
          id: "extras", nome: "Conta por peça", ajuda: "Com o número de peças, a etiqueta mostra o preço de cada uma. O preço por peça e a conta da revenda precisam de uma linha para cada variação à venda.", tipo: "lista", min: 0, max: 200, opcional: true,
          item: [
            { id: "produto", nome: "Produto", tipo: "produtos", min: 1, max: 1, papel: "dados" },
            { id: "pecas", nome: "Quantas peças vêm", tipo: "texto", max: 6, opcional: true },
            { id: "quantidade", nome: "Frase da quantidade", ajuda: "No cartão, no lugar do resumo.", tipo: "texto", max: 40, opcional: true },
            { id: "foto", nome: "Foto do cartão nesta página", ajuda: "Vazio: a primeira foto do produto.", tipo: "foto", proporcao: [20, 21], minimo: [576, 600], opcional: true },
            { id: "selo", nome: "Selo nesta página", ajuda: "No cartão daqui, no lugar do selo do produto.", tipo: "texto", max: 40, opcional: true },
            { id: "unidade", nome: "Embaixo do preço", tipo: "texto", max: 30, opcional: true },
            { id: "revenda", nome: "Preço de revenda sugerido", tipo: "texto", max: 12, opcional: true, promessa: true },
            { id: "revenda_rotulo", nome: "Depois do preço de revenda", tipo: "texto", max: 16, opcional: true },
          ],
        },
        { id: "vazio", nome: "Texto quando não há produto", tipo: "texto", max: 200, linhas: 2 },
        { id: "nota", nome: "Observação embaixo dos produtos", ajuda: "{mes} é o mês de hoje.", tipo: "texto", max: 300, linhas: 3, opcional: true, promessa: true },
      ],
    },
    {
      id: "ficha", nome: "Ficha do produto",
      campos: [
        { id: "botao_ficha", nome: "Botão do WhatsApp", tipo: "texto", max: 30 },
        { id: "mensagem", nome: "Mensagem", ajuda: "{produto} e {codigo} são trocados pelos do produto.", tipo: "texto", max: 200 },
      ],
    },
    ...PARTES_DO_PRODUTO,
    {
      id: "como-funciona", nome: "Como funciona", podeEsconder: true,
      campos: [
        { id: "como_selo", nome: "Linha de cima", tipo: "texto", max: 40, opcional: true },
        { id: "como_titulo", nome: "Título", tipo: "texto", max: 60, opcional: true },
        { id: "como_texto", nome: "Texto", tipo: "texto", max: 200, opcional: true, promessa: true },
        {
          id: "passos", nome: "Passos", tipo: "lista", min: 0, max: 5, opcional: true,
          item: [
            { id: "quando", nome: "Quando", tipo: "texto", max: 30 },
            { id: "titulo", nome: "Passo", tipo: "texto", max: 30 },
            { id: "texto", nome: "Texto", ajuda: "*entre asteriscos* fica em destaque.", tipo: "texto", max: 200, linhas: 2, promessa: true },
          ],
        },
      ],
    },
    {
      id: "loja", nome: "A loja", podeEsconder: true,
      campos: [
        { id: "loja_selo", nome: "Linha de cima", tipo: "texto", max: 40, opcional: true },
        { id: "loja_titulo", nome: "Título", tipo: "texto", max: 60, opcional: true },
        foto("foto_loja_1", "Foto 1"),
        foto("foto_loja_2", "Foto 2"),
        {
          id: "dados", nome: "Informações", tipo: "lista", min: 0, max: 6, opcional: true,
          item: [
            { id: "rotulo", nome: "Nome", tipo: "texto", max: 30 },
            { id: "titulo", nome: "Destaque", tipo: "texto", max: 80, promessa: true },
            { id: "texto", nome: "Texto", tipo: "texto", max: 160, opcional: true, promessa: true },
            { id: "link_texto", nome: "Texto do link", tipo: "texto", max: 30, opcional: true },
            { id: "link", nome: "Link", tipo: "link", opcional: true },
          ],
        },
      ],
    },
    { id: "rodape", nome: "Rodapé", campos: [{ id: "razao_social", nome: "Razão social", tipo: "texto", max: 120, opcional: true }] },
  ],
  exemplo: EXEMPLO,
  css: CSS,
  script: `${SCRIPT};${SCRIPT_DO_CONTADOR}`,
  corpo(c) {
    const cartoes = cartoesDaPagina(c);
    const lista = grupos(c, cartoes);
    const aqui = comPagina(c, cartoes);
    const aberto = produtoAberto(c, cartoes, lista);
    const cabeca = SIMBOLOS + avisos(c) + topo(c, cartoes.some((p) => p.temEstoque));
    const daLista = () => {
      const meio = grade(c, lista, aqui);
      // Sem produto não há filtro, e o `<main>` abre aqui.
      const abre = meio.includes("<main>") ? "" : "<main>";
      return chamada(c, cartoes) + abre + meio + comoFunciona(c) + aLoja(c) + "</main>";
    };
    const pagina =
      cabeca + (aberto ? paginaDoProduto(c, aberto, outros(c, aberto, lista, aqui)) : daLista()) + parte(c, "rodape", { tag: "footer" }, rodape(c));
    // O original tem tons fixos que só contrastam com as cores dele: com cor da loja, o CSS os troca (`.cor-p`, `.cor-d`).
    const cores = [c.marca.cores.principal && "cor-p", c.marca.cores.destaque && "cor-d"].filter(Boolean).join(" ");
    return cores ? `<div class="pg ${cores}">${pagina}</div>` : pagina;
  },
  cssDaPagina(c) {
    const cartoes = cartoesDaPagina(c);
    return c.filho !== null && comPagina(c, cartoes).some((p) => p.slug === c.filho) ? CSS_DO_PRODUTO : "";
  },
  comPagina: (c) => comPagina(c, cartoesDaPagina(c)).map((p) => ({ slug: p.slug, nome: p.nome })),
  resolverFilho(c, conhecidas) {
    const cartoes = cartoesDaPagina(c);
    const lista = grupos(c, cartoes);
    const grupo = lista.find((g) => g.slug === c.filho);
    if (grupo) return { titulo: grupo.titulo, descricao: grupo.texto || `${grupo.titulo}: ${quantos(c, grupo.cartoes.length)} no catálogo.` };
    const aberto = produtoAberto(c, cartoes, lista);
    if (aberto) return buscaDaPagina(c, aberto);
    // Grupo montado que hoje não tem o que mostrar, como a categoria vazia e o produto que a loja esconde sem estoque: leva à geral.
    const some = montados(c).some((g) => g.slug === c.filho) || comPagina(c, agruparPorProduto(c.produtos)).some((p) => p.slug === c.filho);
    return conhecidas.includes(c.filho ?? "") || some ? "vazio" : "nao_existe";
  },
};
