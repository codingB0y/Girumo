/**
 * Início da loja (a página da raiz): junta as peças dos outros modelos. Cabeçalho e gaveta são os da Loja; o chat, o
 * da página de Atendimento; os cartões de artigo, o rodapé, o fecho e a barra do celular, os do Blog; a esteira, a do
 * Catálogo. Categoria, preço, promoção e estoque saem do catálogo da loja.
 *
 * Cada parte opcional some inteira, e o fundo das seções se ajusta para nunca repetir o mesmo seguido.
 */
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { ICONES } from "../atendimento/icones";
import { barraFixa, cartao as cartaoDoArtigo, fecho, rodape } from "../blog/moldura";
import { artigosDoBloco } from "../blog/artigos";
import { slugDaCategoria } from "../caminho";
import { conteudoSeguro, escondidasDoModelo, valorDe } from "../campos";
import { esteira } from "../catalogo";
import { agruparPorProduto, linhaDoSku, pecasDe, porCategoria, reais, type Cartao } from "../catalogo/produtos";
import { blocoDoChat, botao, chatDaPagina, chatNoBotao, COMO_O_CHAT_ABRE, dadosDoVideo } from "../chat-na-pagina";
import { trocarLoja } from "../contexto";
import { enderecoPostal, ESQUEMA, idDaLoja, imagemDaBusca, instagramDaLoja, logoDaBusca, perguntasFrequentes } from "../dados-da-busca";
import { enderecoEmUmaLinha, linhasDoEndereco } from "../marca";
import { acabou, atalhosDaLoja, avisos, campo, CAMPO_TEXTO_GAVETA, foto, modeloLoja, pedir, PROMESSA, topo, type Ancoras } from "../loja";
import { prateleirasDaLoja } from "../loja/prateleiras";
import {
  ancora, destinoDoLink, imagemDaFoto, itens, ligado, linkDoCartao, parte, fotoDoCartao, produtosDoCampo, texto, textoCru, textoDaLinha, ligadoNaLinha,
  mesDeAgora,
} from "../partes";
import { escaparMarcas, marcasEmHtml, textoPuro } from "../rico/marcas";
import { gavetaCompleta, PARTE_DA_GAVETA, SCRIPT_DA_GAVETA } from "../loja/gaveta";
import { comprar } from "../sacola/marcacao";
import { precoDeVenda } from "../sacola/conferir";
import { SCRIPT_DA_SACOLA } from "../sacola/script.gerado";
import type { Campo, ContextoDaPagina, ItemDeLista, Modelo, ProdutoNaPagina, ValorDeFoto, ValorDeLink } from "../tipos";
import { CSS } from "./css";
import { EXEMPLO } from "./exemplo";
import { SCRIPT } from "./script";

const CATEGORIAS_MAX = 8;
const VENDIDOS_MAX = 6;
const PERGUNTAS_MAX = 12;

const ico = (nome: string) => `<svg class="ico" aria-hidden="true"><use href="#${nome}"/></svg>`;
const ZAP = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#wa"/></svg>';
const ZAP_NO_CIRCULO = `<span class="wa">${ZAP}</span>`;
const SETA = '<i aria-hidden="true">→</i>';

const linkDe = (c: ContextoDaPagina, id: string) => valorDe(c.conteudo, id) as ValorDeLink | null;
const tag = (nome: string, atributos: string, html: string) => (html ? `<${nome}${atributos}>${html}</${nome}>` : "");
const fotoDe = (c: ContextoDaPagina, id: string, o: Parameters<typeof imagemDaFoto>[1]) => imagemDaFoto(c.foto(id), o);

type Trocas = Record<string, string>;

/** `{marca}` calculada; sem valor, o texto inteiro some ("desde ." é pior que nada). */
function trocar(cru: string, trocas: Trocas): string {
  let falta = false;
  const pronto = cru.replace(/\{([a-z_]+)\}/g, (t, nome: string) => {
    if (!Object.hasOwn(trocas, nome)) return t;
    falta ||= !trocas[nome];
    return escaparMarcas(trocas[nome]);
  });
  return falta ? "" : pronto;
}

/** O texto da loja em HTML: marcas calculadas, `**negrito**` e `[texto](destino)` (página da loja ou `https:`). */
function rico(c: ContextoDaPagina, cru: string, trocas: Trocas): string {
  return marcasEmHtml(trocar(cru, trocas), (destino) => {
    if (destino.startsWith("/")) return c.modo === "previa" ? null : destinoDoLink(c, { tipo: "pagina", caminho: destino });
    return destino.startsWith("https:") ? destino : null;
  });
}

const frase = (c: ContextoDaPagina, id: string, trocas: Trocas) => rico(c, textoCru(c.conteudo, id), trocas);

/** Sobrancelha, título e texto de apoio de uma seção, cada um só se escrito. */
const cabeca = (c: ContextoDaPagina, prefixo: string, trocas: Trocas, id: string) =>
  tag("span", ' class="eyebrow"', frase(c, `${prefixo}_olho`, trocas)) +
  tag("h2", ` id="${id}"`, frase(c, `${prefixo}_titulo`, trocas)) +
  tag("p", ' class="lead"', frase(c, `${prefixo}_texto`, trocas));

const cnpjFormatado = (cnpj: string) => cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5");

/* Produtos */

/** Os SKUs de um cartão entre os da página, na ordem do catálogo. */
const skusDe = (c: ContextoDaPagina, p: Cartao) => c.produtos.filter((x) => p.skus.includes(x.sku));

/** O que a loja disse a mais. Peças de outra variação não dividem este preço. */
function extraDe(c: ContextoDaPagina, p: Cartao): ItemDeLista {
  // Campo a campo: uma linha só com a foto não tira o que outra variação disse.
  const skus = [p.sku, ...p.skus];
  return {
    ...(linhaDoSku(itens(c, "extras"), p.sku) ?? {}),
    quantidade: textoDaLinha(c, skus, "quantidade"),
    destaque: ligadoNaLinha(c, skus, "destaque"),
  };
}

type PorPeca = { nome: string; valor: number; total: number; quantidade: string };

/** O menor preço por peça de todos os produtos com peças ditas: o dos escolhidos e o dos outros. */
function marcas(c: ContextoDaPagina, escolhidos: ReadonlySet<string>): Trocas {
  const todos = agruparPorProduto(c.produtos).flatMap((p): (PorPeca & { escolhido: boolean })[] => {
    const extra = extraDe(c, p);
    const pecas = pecasDe(textoCru(extra, "pecas"));
    if (!pecas || !p.temEstoque) return [];
    return [{ nome: p.nome, valor: p.preco / pecas, total: p.preco, quantidade: textoCru(extra, "quantidade"), escolhido: p.skus.some((s) => escolhidos.has(s)) }];
  });
  const menor = (l: typeof todos) => l.reduce<(typeof todos)[number] | null>((a, b) => (!a || b.valor < a.valor ? b : a), null);
  const barato = menor(todos);
  const fora = menor(todos.filter((t) => !t.escolhido));
  return {
    menor: barato ? reais(barato.valor) : "",
    menor_nome: barato ? barato.nome : "",
    menor_total: barato ? reais(barato.total) : "",
    menor_quantidade: barato ? barato.quantidade : "",
    menor_outros: fora ? reais(fora.valor) : "",
    mes: mesDeAgora(),
  };
}

/** Comprar (entra na sacola), falar no WhatsApp ou, sem estoque, o aviso. Vários tamanhos: a escolha é na página dele. */
function botaoDoProduto(c: ContextoDaPagina, p: Cartao, skus: readonly ProdutoNaPagina[]): string {
  if (!p.temEstoque) return acabou(c);
  const rotulo = `${texto(c.conteudo, "botao_comprar")} ${SETA}`;
  const classe = "btn-compra vend-btn";
  // Sem pagamento: WhatsApp; sem número, o chat; sem os dois, o aviso. Cartão nenhum fica sem resposta.
  const comZap = () =>
    pedir(c, skus.find((s) => s.temEstoque) ?? skus[0]!, p.nome).replace('class="btn zap"', `class="${classe} zap"`) ||
    (chatDaPagina(c)
      ? botao(c, { classe: `${classe} zap`, produto: p.nome }, `${ZAP}<span>${texto(c.conteudo, "botao_zap") || "Falar com a loja"}</span>`)
      : '<p class="acabou">Indisponível</p>');
  // Link comum, o da foto: o medidor conta um clique, não um "pôs no carrinho".
  const doProduto = textoCru(c.conteudo, "botao_comprar_abre") === "produto" && skus.some((s) => s.vitrine.visivel);
  if (doProduto || skus.length > 1) {
    const link = linkDoCartao(c, p.slug, { classe }, rotulo);
    if (link) return link;
  }
  if (skus.length > 1) return comZap();
  return comprar(c, skus[0]!.sku, { classe }, rotulo) || comZap();
}

function preco(c: ContextoDaPagina, p: Cartao, extra: ItemDeLista): string {
  const pecas = pecasDe(textoCru(extra, "pecas"));
  const unidade = texto(c.conteudo, "unidade");
  const cheio = p.precoCheio ? `<s>${reais(p.precoCheio)}</s> ` : "";
  const apartir = p.aPartirDe ? "a partir de " : "";
  if (!pecas) return `<p class="vend-preco">${apartir}<b>${cheio}${reais(p.preco)}</b></p>`;
  const total = texto(c.conteudo, "total_rotulo");
  return `<p class="vend-preco"><b>${reais(p.preco / pecas)}</b> ${apartir}${unidade}</p>` +
    `<p class="vend-total">${total} <b>${cheio}${reais(p.preco)}</b></p>`;
}

function cartaoVendido(c: ContextoDaPagina, p: Cartao): string {
  const extra = extraDe(c, p);
  const nome = escapeHtml(p.nome);
  const skus = [p.sku, ...p.skus];
  const foto = fotoDoCartao(c, { skus, fotos: p.fotos }, { carregamento: "lazy", largura: 480, altura: 853, sizes: "(min-width:860px) 353px, 42vw" });
  const comLink = linkDoCartao(c, p.slug, { classe: "vend-foto" }, foto);
  // A foto repete o link do nome: fica fora do teclado e do leitor.
  const capa = comLink ? comLink.replace("<a", '<a tabindex="-1" aria-hidden="true"') : `<div class="vend-foto">${foto}</div>`;
  const doSelo = textoDaLinha(c, skus, "selo") || p.vitrine.selo;
  const selo = doSelo ? `<p class="vend-selo${ligado(extra, "destaque") ? " top" : ""}">${escapeHtml(doSelo)}</p>` : "";
  const sobre = [texto(extra, "quantidade"), escapeHtml(p.vitrine.idades ?? "")].filter(Boolean).join(" · ");
  const titulo = linkDoCartao(c, p.slug, {}, nome) || nome;
  return `<li class="vend rv">${capa}<div class="vend-tag">${selo}<h4>${titulo}</h4>${sobre ? `<p class="vend-q">${sobre}</p>` : ""}` +
    `${preco(c, p, extra)}</div>${botaoDoProduto(c, p, skusDe(c, p))}</li>`;
}

type Atalho = { nome: string; produtos: number; caminho: string };

/** As prateleiras da Loja no ar que têm o que vender, cada uma com o link para a altura dela. */
function prateleiras(c: ContextoDaPagina): Atalho[] {
  const caminho = c.loja && c.noAr(c.loja.caminho);
  if (!c.loja || !caminho) return [];
  const escondidas = escondidasDoModelo(modeloLoja, c.loja.escondidas);
  return prateleirasDaLoja(conteudoSeguro(modeloLoja, c.loja.conteudo), escondidas).flatMap((p) => {
    const produtos = agruparPorProduto(c.produtos.filter((x) => p.skus.includes(x.sku))).filter((x) => x.temEstoque).length;
    return produtos ? [{ nome: trocarLoja(p.nome, c.marca), produtos, caminho: `${c.endereco(caminho)}#${p.id}` }] : [];
  });
}

function categoriasDoCatalogo(c: ContextoDaPagina, cartoes: readonly Cartao[]): Atalho[] {
  const geral = c.noAr("/catalogo");
  if (!geral || geral === "/") return [];
  return porCategoria(cartoes.filter((p) => p.temEstoque))
    .slice(0, CATEGORIAS_MAX)
    .map((g) => ({ nome: g.nome, produtos: g.cartoes.length, caminho: c.endereco(`${geral}/${g.slug || slugDaCategoria(g.nome)}`) }));
}

/** O bloco repete a página de compra: as prateleiras dela, se forem ao menos duas; senão, as categorias. */
function categorias(c: ContextoDaPagina, cartoes: readonly Cartao[]): string {
  const daLoja = prateleiras(c);
  const links = (daLoja.length > 1 ? daLoja : categoriasDoCatalogo(c, cartoes))
    .map((a) => {
      const rotulo = textoCru(c.conteudo, a.produtos === 1 ? "item_um" : "item_muitos") || (a.produtos === 1 ? "produto" : "produtos");
      const href = c.modo === "previa" ? "" : ` href="${escapeHtml(a.caminho)}"`;
      return `<a${href}><b>${escapeHtml(a.nome)}</b><small>${a.produtos} ${escapeHtml(rotulo)}</small></a>`;
    })
    .join("");
  return links ? `<nav class="cats" aria-label="Categorias">${links}</nav>` : "";
}

/** `aria-labelledby` só quando o título foi escrito. */
const rotular = (html: string, id: string) =>
  html.includes(` id="${id}"`) ? html.replace("<section", () => `<section aria-labelledby="${id}"`) : html;

/* Seções */

type Trecho = { fundo: "papel" | "branco" | "escuro"; html: (fundo: string) => string };

function chamada(c: ContextoDaPagina, trocas: Trocas, cartoes: readonly Cartao[], temProdutos: boolean): string {
  const selo = frase(c, "selo", trocas);
  const destaque = frase(c, "titulo_destaque", trocas);
  const fim = frase(c, "titulo_fim", trocas);
  const forte = frase(c, "destaque", trocas);
  const corpo = frase(c, "texto", trocas);
  const rotulo = texto(c.conteudo, "botao");
  const escolhido = linkDe(c, "botao_destino");
  const comprarAqui = !rotulo ? "" : escolhido
    ? ancora(c, escolhido, { classe: "btn-compra" }, `${rotulo} ${SETA}`)
    : temProdutos
      ? `<a class="btn-compra"${c.modo === "previa" ? "" : ' href="#destaque"'}>${rotulo} ${SETA}</a>`
      : ancora(c, { tipo: "pagina", caminho: "/catalogo" }, { classe: "btn-compra" }, `${rotulo} ${SETA}`);
  const falar = textoCru(c.conteudo, "botao2") ? botao(c, { classe: "btn-2" }, `${ZAP}<span>${texto(c.conteudo, "botao2")}</span>`) : "";
  const fatos = itens(c, "fatos")
    .map((f) => {
      const valor = rico(c, textoCru(f, "valor"), trocas);
      return valor ? `<span>${texto(f, "rotulo")}<b>${valor}</b></span>` : "";
    })
    .join("");
  const nota = frase(c, "nota_preco", trocas);
  const img = fotoDe(c, "foto_capa", { sizes: "(min-width:900px) 46vw, 100vw", carregamento: "prioridade", largura: 1600, altura: 1000 });
  const legenda = frase(c, "legenda", trocas);
  return parte(c, "chamada", { tag: "header", classe: "h-hero escuro fundo-escuro" },
    `<div class="in"><div>${selo ? `<span class="eyebrow">${selo}</span>` : ""}` +
    `<h1>${frase(c, "titulo", trocas)}${destaque ? ` <em>${destaque}</em>` : ""}${fim ? ` ${fim}` : ""}</h1>` +
    (forte || corpo ? `<p class="lead">${forte ? `<b>${forte}</b> ` : ""}${corpo}</p>` : "") +
    (comprarAqui || falar ? `<div class="ctas">${comprarAqui}${falar}</div>` : "") +
    (fatos ? `<div class="fatos">${fatos}</div>` : "") +
    (nota ? `<p class="nota-preco">${nota}</p>` : "") +
    "</div>" +
    (img ? `<div class="foto"><div class="moldura">${img}</div>${legenda ? `<span class="legenda">${legenda}</span>` : ""}</div>` : "") +
    "</div>" + esteira(c, cartoes));
}

function produtos(c: ContextoDaPagina, trocas: Trocas, cartoes: readonly Cartao[], vendidos: readonly Cartao[]): string {
  const comCategorias = c.escondidas.includes("categorias") ? "" : categorias(c, cartoes);
  const cats = comCategorias
    ? parte(c, "categorias", { tag: "div" }, `${cabeca(c, "categorias", trocas, "destaque-t")}${comCategorias}`)
    : "";
  let lista = "";
  if (vendidos.length) {
    const h = cats ? "h3" : "h2";
    const todos = texto(c.conteudo, "ver_todos");
    const destino = linkDe(c, "ver_todos_destino") ?? { tipo: "pagina" as const, caminho: "/catalogo" };
    lista = parte(c, "vendidos", { tag: "div" },
      `${tag(h, ` class="vend-t"${cats ? "" : ' id="destaque-t"'}`, frase(c, "vendidos_titulo", trocas))}` +
      `<ul class="vendidos">${vendidos.map((p) => cartaoVendido(c, p)).join("")}</ul>` +
      (todos ? ancora(c, destino, { classe: "link-mais" }, `${todos} ${SETA}`) : ""));
  }
  return cats + lista;
}

function videos(c: ContextoDaPagina, trocas: Trocas): string {
  const cartoes = itens(c, "videos")
    .map((item, i) => {
      const titulo = textoCru(item, "titulo");
      const capa = c.foto(`videos.${i}.capa`);
      const dados = dadosDoVideo(c, textoCru(item, "video"), titulo, capa?.src ?? "");
      // Sem vídeo não há o que tocar; na prévia a capa fica, para a loja ver onde põe o link.
      if (!dados && c.modo !== "previa") return "";
      const sku = valorDe(item, "produto");
      const p = Array.isArray(sku) ? c.produtos.find((x) => x.sku === sku[0]) : undefined;
      const nome = texto(item, "titulo");
      const destino = valorDe(item, "destino") as ValorDeLink | null;
      const rotulo = `${nome} ${SETA}`;
      const link = destino ? ancora(c, destino, {}, rotulo) : p ? linkDoCartao(c, p.slug, {}, rotulo) : "";
      const sobre = rico(c, textoCru(item, "legenda"), { preco: p ? reais(precoDeVenda(p)) : "" });
      return `<figure class="rv"><div class="phone">${imagemDaFoto(capa && { ...capa, alt: "" }, { classe: "capa", sizes: "360px", carregamento: "lazy", largura: 480, altura: 853 })}` +
        `<button type="button" class="play"${dados}><i aria-hidden="true">▶</i><b>${nome}</b><small>${texto(c.conteudo, "video_dica")}</small></button></div>` +
        `<figcaption>${link || `<b>${nome}</b>`}${sobre}</figcaption></figure>`;
    })
    .join("");
  if (!cartoes) return "";
  return `<div class="in">${cabeca(c, "videos", trocas, "videos-t")}<div class="videos">${cartoes}</div></div>`;
}

function prova(c: ContextoDaPagina, trocas: Trocas): string {
  const mensagens = itens(c, "mensagens")
    .map((item, i) => {
      const img = fotoDe(c, `mensagens.${i}.foto`, { sizes: "(min-width:960px) 340px, (min-width:600px) 50vw, 100vw", carregamento: "lazy" });
      const nome = texto(item, "nome");
      return img ? `<figure class="prova rv">${img}${nome ? `<figcaption>${nome}</figcaption>` : ""}</figure>` : "";
    })
    .join("");
  if (!mensagens) return "";
  return `<div class="in">${cabeca(c, "prova", trocas, "prova-t")}<div class="provas">${mensagens}</div></div>`;
}

/** O que dá para conferir antes de pagar: o recebedor é o que a loja escreveu; o CNPJ sai dos Dados da loja. */
function confere(c: ContextoDaPagina, trocas: Trocas): string {
  // O banco mostra a razão social, nunca o nome fantasia: sem ela escrita, a linha não sai.
  const recebedor = textoCru(c.conteudo, "recebedor") || textoCru(c.conteudo, "razao_social");
  if (!recebedor && !c.marca.cnpj) return "";
  const linha = (rotulo: string, valor: string, classe = "") =>
    valor ? `<dt>${texto(c.conteudo, rotulo)}</dt><dd${classe}>${escapeHtml(valor)}</dd>` : "";
  const dados =
    linha("rotulo_recebedor", recebedor, ' class="ok"') +
    linha("rotulo_cnpj", c.marca.cnpj ? cnpjFormatado(c.marca.cnpj) : "", ' class="ok"') +
    linha("rotulo_endereco", enderecoEmUmaLinha(c.marca)) +
    linha("rotulo_instagram", c.marca.instagram ? `@${c.marca.instagram}` : "");
  const aviso = frase(c, "aviso", trocas);
  const forte = frase(c, "aviso_forte", trocas);
  const depois = frase(c, "aviso_depois", trocas);
  const titulo = texto(c.conteudo, "recibo_titulo");
  return `<div class="in">${cabeca(c, "confere", trocas, "confere-t")}<div class="confere recibo rv">` +
    `${titulo ? `<div class="recibo-topo">${titulo}</div>` : ""}<dl>${dados}</dl>` +
    (aviso || forte || depois ? `<p class="av">${[aviso, forte && `<b>${forte}</b>`, depois].filter(Boolean).join(" ")}</p>` : "") +
    "</div></div>";
}

function atendimento(c: ContextoDaPagina, trocas: Trocas): string {
  const chat = chatDaPagina(c);
  const falar = botao(c, { classe: `btn-l btn-wa${chat && !chatNoBotao(c) ? " reserva" : ""}` },
    `${ZAP_NO_CIRCULO}<span>${texto(c.conteudo, "botao_atende") || "Conversar"}</span>`);
  if (!falar && !chat) return "";
  const selos = itens(c, "selos")
    .map((s, i) => tag("li", "", ((t) => (t ? `${ico(i % 2 ? "i-cadeado" : "i-relogio")}${t}` : ""))(texto(s, "texto"))))
    .join("");
  return `<div class="atende-in">${tag("h2", ' id="atende-t"', frase(c, "atende_titulo", trocas))}${tag("p", ' class="lead"', frase(c, "atende_texto", trocas))}` +
    `${blocoDoChat(c)}${falar}${selos ? `<ul class="selos">${selos}</ul>` : ""}</div>`;
}

/** Sem link escrito, a busca do endereço. */
const linkDoMapa = (c: ContextoDaPagina): ValorDeLink => linkDe(c, "mapa") ??
  { tipo: "url", url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(enderecoEmUmaLinha(c.marca).toWellFormed())}` };

/** O mapa é um link: nenhum mapa de terceiro é carregado na página. */
function mapa(c: ContextoDaPagina): string {
  const img = fotoDe(c, "mapa_foto", { sizes: "(min-width:900px) 60vw, 100vw", carregamento: "lazy", largura: 1200, altura: 640 });
  const credito = texto(c.conteudo, "mapa_credito");
  const abrir = `<span class="abrir">${texto(c.conteudo, "mapa_botao") || "Abrir o mapa"} ↗</span>`;
  const a = ancora(c, linkDoMapa(c), { classe: `mapa rv${img ? "" : " sem-foto"}` }, `${img}${abrir}${credito ? `<span class="credito">${credito}</span>` : ""}`);
  return c.modo === "previa" ? a : a.replace("<a", '<a target="_blank"');
}

function onde(c: ContextoDaPagina, trocas: Trocas): string {
  const [rua, ...resto] = linhasDoEndereco(c.marca);
  if (!rua) return "";
  const capa = c.foto("onde_capa");
  const titulo = textoCru(c.conteudo, "onde_video_titulo");
  const dados = dadosDoVideo(c, textoCru(c.conteudo, "onde_video"), titulo, capa?.src ?? "");
  const video = dados || (c.modo === "previa" && textoCru(c.conteudo, "onde_video"))
    ? `<div class="phone">${imagemDaFoto(capa && { ...capa, alt: "" }, { classe: "capa", sizes: "360px", carregamento: "lazy", largura: 480, altura: 853 })}` +
      `<button type="button" class="play"${dados}><i aria-hidden="true">▶</i><b>${texto(c.conteudo, "onde_video_titulo")}</b><small>${texto(c.conteudo, "onde_video_dica")}</small></button></div>`
    : "";
  const bloco = (rotulo: string, destaque: string, sobre: string) =>
    destaque ? `<div>${rotulo ? `<small>${rotulo}</small>` : ""}<b>${destaque}</b>${sobre ? `<p>${sobre}</p>` : ""}</div>` : "";
  const complemento = [resto.join(", "), textoCru(c.conteudo, "endereco_complemento")].filter(Boolean).map(escapeHtml).join(" · ");
  const outros = itens(c, "onde_itens")
    .map((i) => bloco(texto(i, "rotulo"), texto(i, "destaque"), rico(c, textoCru(i, "texto"), trocas)))
    .join("");
  const arroba = c.marca.instagram
    ? ancora(c, { tipo: "url", url: `https://www.instagram.com/${c.marca.instagram}/` }, { classe: "inteiro" }, `@${escapeHtml(c.marca.instagram)}`)
    : "";
  const falar = textoCru(c.conteudo, "botao_onde") ? botao(c, { classe: "btn-zap" }, `${ZAP}<span>${texto(c.conteudo, "botao_onde")}</span>`) : "";
  return `<div class="in">${cabeca(c, "onde", trocas, "onde-t")}<div class="onde${video ? "" : " sem-video"}">${video}${mapa(c)}` +
    `<div class="endereco rv"><div class="dados">${bloco(texto(c.conteudo, "rotulo_onde_endereco"), escapeHtml(rua), complemento)}${outros}` +
    `${bloco(texto(c.conteudo, "instagram_rotulo"), arroba.replace("<a", '<a target="_blank"'), texto(c.conteudo, "instagram_texto"))}</div>${falar}</div></div></div>`;
}

const perguntasDe = (c: ContextoDaPagina, trocas: Trocas) =>
  itens(c, "perguntas")
    .map((p) => ({ pergunta: trocar(textoCru(p, "pergunta"), trocas), resposta: trocar(textoCru(p, "resposta"), trocas), cru: textoCru(p, "resposta") }))
    .filter((p) => p.pergunta && p.resposta);

function perguntas(c: ContextoDaPagina, trocas: Trocas): string {
  const lista = perguntasDe(c, trocas)
    .map((p, i) => `<details class="rv"${i ? "" : " open"}><summary>${escapeHtml(textoPuro(p.pergunta))}</summary><p>${rico(c, p.cru, trocas)}</p></details>`)
    .join("");
  return lista ? `<div class="in">${cabeca(c, "perguntas", trocas, "perguntas-t")}<div class="faq">${lista}</div></div>` : "";
}

function blog(c: ContextoDaPagina, trocas: Trocas): string {
  const ler = textoCru(c.conteudo, "blog_ler") || "Ler";
  const cartoes = artigosDoBloco(c.artigos, c.conteudo, c.noAr, c.caminho).map((a) => cartaoDoArtigo(c, a, { botao: ler, curto: true })).join("");
  if (!cartoes) return "";
  const todos = texto(c.conteudo, "blog_todos");
  return `<div class="in">${cabeca(c, "blog", trocas, "blog-t")}<div class="blog-cards">${cartoes}</div>` +
    `${todos ? ancora(c, { tipo: "pagina", caminho: "/blog" }, { classe: "link-mais" }, `${todos} ${SETA}`) : ""}</div>`;
}

function fim(c: ContextoDaPagina, classe: string): string {
  const principal = textoCru(c.conteudo, "fecho_botao") ? botao(c, { classe: "btn-zap" }, `${ZAP}<span>${texto(c.conteudo, "fecho_botao")}</span>`) : "";
  const destino = linkDe(c, "fecho_destino2") ?? { tipo: "pagina" as const, caminho: "/catalogo" };
  const segundo = textoCru(c.conteudo, "fecho_botao2") ? ancora(c, destino, { classe: "btn-2" }, texto(c.conteudo, "fecho_botao2")) : "";
  return fecho(c, { classe, principal, segundo });
}

/** As seções na ordem, com o fundo que cada uma prefere; a repetida troca de fundo, a escura encostada em escura clareia. */
function montar(trechos: readonly Trecho[]): { html: string; ultimo: string } {
  let anterior = "escuro";
  let html = "";
  for (const t of trechos) {
    if (!t.html("x")) continue;
    const fundo: string = t.fundo === "escuro"
      ? (anterior === "escuro" ? "papel" : "escuro")
      : t.fundo === anterior ? (t.fundo === "papel" ? "branco" : "papel") : t.fundo;
    html += t.html(fundo);
    anterior = fundo;
  }
  return { html, ultimo: anterior };
}

/** A barra some com a parte; fora da tela, `inert` tira do teclado. */
function barra(c: ContextoDaPagina): string {
  const rotulo = texto(c.conteudo, "barra_botao");
  const b = rotulo ? botao(c, { classe: "btn-zap" }, `${ZAP}<span>${rotulo}</span>`) : "";
  if (!b) return "";
  return barraFixa(c, { botao: b, titulo: escapeHtml(c.marca.nome) }).replace("<div ", "<div inert ");
}

/* Campos */

const lista = (id: string, nome: string, max: number, item: readonly Campo[]): Campo => ({ id, nome, tipo: "lista", min: 0, max, opcional: true, item });
const link = (id: string, nome: string): Campo => ({ id, nome, tipo: "link", opcional: true });
const video = (id: string, nome: string): Campo => ({ id, nome, tipo: "video", opcional: true });
const cabecalho = (prefixo: string): Campo[] => [
  campo(`${prefixo}_olho`, "Linha de cima", 60), campo(`${prefixo}_titulo`, "Título", 90), campo(`${prefixo}_texto`, "Texto", 300, { opcional: true, linhas: 3 }),
];
const AJUDA_DAS_CONTAS = "{menor}, {menor_nome}, {menor_total}, {menor_quantidade} e {menor_outros} são calculados pelo catálogo; {mes} é o mês de hoje.";

export const modeloInicio: Modelo = {
  id: "inicio",
  mostraBrinde: true,
  mostraFrete: true,
  versao: 1,
  nome: "Início da loja",
  descricao: "A página de entrada: o que a loja vende, vídeos, confiança, onde fica e contato",
  funil: "catalogo",
  blog: "bloco",
  prateleirasDaLoja: true,
  catalogoInteiro: true,
  textoComMarcas: true,
  partes: [
    { id: "avisos", nome: "Faixa de avisos", podeEsconder: true, campos: [lista("avisos", "Avisos", 8, [campo("texto", "Aviso", 70, PROMESSA)])] },
    {
      id: "topo", nome: "Cabeçalho",
      campos: [
        {
          ...lista("menu", "Menu", 6, [
            campo("texto", "Nome", 30, {}),
            CAMPO_TEXTO_GAVETA,
            {
              id: "destino", nome: "Leva para", tipo: "escolha",
              opcoes: [
                { valor: "topo", nome: "O começo da página" }, { valor: "produtos", nome: "Os produtos" },
                { valor: "loja", nome: "Onde fica" }, { valor: "duvidas", nome: "As perguntas" }, { valor: "link", nome: "Outro lugar" },
              ],
            },
            link("link", "Outro lugar"),
          ]),
          ajuda: "O primeiro fica em destaque. Item que leva a uma parte escondida some.",
        },
        campo("botao_topo", "Botão do WhatsApp no topo", 24),
        campo("botao_menu", "Botão do WhatsApp no menu", 40),
        campo("mensagem_geral", "Mensagem desses botões", 200),
      ],
    },
    {
      id: "chamada", nome: "Chamada",
      campos: [
        foto("foto_capa", "Foto principal", [16, 10], [900, 563]),
        campo("legenda", "Legenda da foto", 60),
        campo("selo", "Linha de cima", 80),
        campo("titulo", "Título", 70, {}),
        campo("titulo_destaque", "Destaque do título", 60),
        campo("titulo_fim", "Resto do título", 40),
        campo("destaque", "Frase em negrito", 200, PROMESSA),
        { ...campo("texto", "Texto", 320, { opcional: true, promessa: true, linhas: 3 }), ajuda: AJUDA_DAS_CONTAS },
        campo("botao", "Botão principal", 40),
        link("botao_destino", "Para onde o botão principal leva"),
        campo("botao2", "Botão do WhatsApp", 40),
        lista("fatos", "Destaques em números", 4, [campo("rotulo", "Nome", 40, {}), campo("valor", "Valor", 40, PROMESSA)]),
        campo("nota_preco", "Observação sobre preços", 300, { opcional: true, linhas: 2 }),
        { id: "esteira", nome: "Fotos que passam", ajuda: "Sem escolher, passam os primeiros produtos com foto.", tipo: "produtos", min: 0, max: 24, opcional: true },
      ],
    },
    {
      id: "categorias", nome: "Categorias", podeEsconder: true,
      campos: [...cabecalho("categorias"), campo("item_um", "Como chamar um produto", 16), campo("item_muitos", "Como chamar vários", 16)],
    },
    {
      id: "vendidos", nome: "Produtos escolhidos", podeEsconder: true,
      campos: [
        campo("vendidos_titulo", "Título", 60),
        { id: "vendidos_produtos", nome: "Produtos", tipo: "produtos", min: 0, max: VENDIDOS_MAX, opcional: true, papel: "compra", porProduto: true },
        campo("botao_comprar", "Botão de compra", 24, {}),
        {
          id: "botao_comprar_abre", nome: "O que o botão de compra faz", tipo: "escolha", opcional: true, padrao: true,
          opcoes: [{ valor: "carrinho", nome: "Pôr no carrinho" }, { valor: "produto", nome: "Abrir a página do produto" }],
          ajuda: "Sem página de produto no ar, o botão continua pondo no carrinho.",
        },
        campo("botao_zap", "Botão sem pagamento (WhatsApp)", 30),
        { ...campo("mensagem_compra", "Mensagem sem pagamento", 200), ajuda: "{produto} e {codigo} são trocados pelos do produto." },
        campo("esgotado", "Aviso de esgotado", 24),
        campo("unidade", "Depois do preço de cada peça", 40),
        campo("total_rotulo", "Antes do preço total", 30),
        {
          ...lista("extras", "Detalhes por produto", 200, [
            { id: "produto", nome: "Produto", tipo: "produtos", min: 1, max: 1, papel: "dados" },
            campo("pecas", "Quantas peças vêm", 6),
            campo("quantidade", "Frase da quantidade", 60),
            { ...foto("foto", "Foto do cartão nesta página", [4, 5], [480, 600]), ajuda: "Vazio: a primeira foto do produto." },
            { ...campo("selo", "Selo nesta página", 40), ajuda: "No cartão daqui, no lugar do selo do produto." },
            { id: "destaque", nome: "Selo em destaque", tipo: "liga" },
          ]),
          ajuda: "Com o número de peças, aparece o preço de cada uma.",
        },
        campo("ver_todos", "Texto do link para todos", 60),
        link("ver_todos_destino", "Para onde esse link leva"),
      ],
    },
    {
      id: "videos", nome: "Vídeos", podeEsconder: true,
      campos: [
        ...cabecalho("videos"),
        campo("video_dica", "Frase no botão do vídeo", 40),
        lista("videos", "Vídeos", 6, [
          video("video", "Link do vídeo"),
          { id: "capa", nome: "Capa", tipo: "foto", proporcao: [9, 16], minimo: [480, 853], opcional: true },
          campo("titulo", "Título", 60, {}),
          { id: "produto", nome: "Produto do vídeo", tipo: "produtos", min: 0, max: 1, opcional: true },
          { ...campo("legenda", "Legenda", 120), ajuda: "{preco} é o preço do produto escolhido." },
          link("destino", "O nome leva para (sem isto, a página do produto)"),
        ]),
      ],
    },
    {
      id: "prova", nome: "Recados de clientes", podeEsconder: true,
      campos: [
        ...cabecalho("prova"),
        lista("mensagens", "Prints das mensagens", 12, [
          { id: "foto", nome: "Print", ajuda: "Na descrição, escreva o que a mensagem diz.", tipo: "foto", proporcao: [4, 3], minimo: [480, 80], semCorte: true },
          campo("nome", "Quem escreveu", 30),
        ]),
      ],
    },
    {
      id: "confere", nome: "Confiança no Pix", podeEsconder: true,
      campos: [
        campo("confere_olho", "Linha de cima", 60),
        campo("confere_titulo", "Título", 90),
        campo("confere_texto", "Texto", 300, { opcional: true, promessa: true, linhas: 3 }),
        campo("recebedor", "Quem aparece como recebedor no Pix", 80, PROMESSA),
        campo("recibo_titulo", "Título do quadro", 40),
        campo("rotulo_recebedor", "Nome da linha do recebedor", 30),
        campo("rotulo_cnpj", "Nome da linha do CNPJ", 30),
        campo("rotulo_endereco", "Nome da linha do endereço", 30),
        campo("rotulo_instagram", "Nome da linha do Instagram", 30),
        campo("aviso", "Aviso antes de pagar", 300, { opcional: true, promessa: true, linhas: 3 }),
        campo("aviso_forte", "Parte em destaque do aviso", 160, PROMESSA),
        campo("aviso_depois", "Depois do destaque", 160, PROMESSA),
      ],
    },
    {
      id: "atendimento", nome: "Atendimento", podeEsconder: true,
      campos: [
        campo("atende_titulo", "Título", 60),
        campo("atende_texto", "Texto", 200, { opcional: true, linhas: 3 }),
        campo("botao_atende", "Texto do botão", 40),
        { id: "chat", nome: "Chat da loja", ajuda: "Sem chat, os botões abrem o WhatsApp.", tipo: "chat", opcional: true },
        COMO_O_CHAT_ABRE,
        campo("mensagem", "Mensagem que vai pronta no WhatsApp", 200),
        lista("selos", "Selos", 2, [campo("texto", "Selo", 60, PROMESSA)]),
      ],
    },
    {
      id: "onde", nome: "Onde fica", podeEsconder: true,
      campos: [
        ...cabecalho("onde"),
        video("onde_video", "Vídeo do caminho"),
        { id: "onde_capa", nome: "Capa do vídeo", tipo: "foto", proporcao: [9, 16], minimo: [480, 853], opcional: true },
        campo("onde_video_titulo", "Nome do vídeo", 60),
        campo("onde_video_dica", "Frase no botão do vídeo", 60),
        foto("mapa_foto", "Imagem do mapa", [15, 8], [900, 480]),
        link("mapa", "Link do mapa"),
        campo("mapa_botao", "Botão do mapa", 40),
        campo("mapa_credito", "Crédito da imagem do mapa", 60),
        campo("rotulo_onde_endereco", "Nome da linha do endereço", 30),
        campo("endereco_complemento", "Depois do bairro (CEP, por exemplo)", 80),
        lista("onde_itens", "Outras informações", 4, [campo("rotulo", "Nome", 30), campo("destaque", "Em destaque", 80, {}), campo("texto", "Explicação", 200, PROMESSA)]),
        campo("instagram_rotulo", "Nome da linha do Instagram na loja", 30),
        campo("instagram_texto", "Frase do Instagram", 120),
        campo("botao_onde", "Botão do WhatsApp", 40),
      ],
    },
    {
      id: "perguntas", nome: "Perguntas", podeEsconder: true,
      campos: [
        ...cabecalho("perguntas"),
        lista("perguntas", "Perguntas", PERGUNTAS_MAX, [
          campo("pergunta", "Pergunta", 100, {}),
          { ...campo("resposta", "Resposta", 500, { promessa: true, linhas: 3 }), ajuda: "[texto](/pagina) vira link; {menor} e as outras contas valem aqui." },
        ]),
      ],
    },
    {
      id: "blog", nome: "Do blog", podeEsconder: true,
      campos: [
        ...cabecalho("blog"),
        {
          ...lista("artigos", "Artigos que aparecem", 3, [{ id: "artigo", nome: "Artigo", tipo: "link", so: "artigo", opcional: true }]),
          ajuda: "Aparecem nesta ordem. O que faltar para três entra sozinho: o artigo mais novo de cada assunto.",
        },
        campo("blog_ler", "Convite em cada artigo", 30), campo("blog_todos", "Link para o blog", 60),
      ],
    },
    {
      id: "fecho", nome: "Fecho", podeEsconder: true,
      campos: [
        campo("fecho_selo", "Linha de cima", 40),
        campo("fecho_titulo", "Título", 90),
        campo("fecho_texto", "Texto", 240, { opcional: true, linhas: 3 }),
        campo("fecho_botao", "Botão do WhatsApp", 40),
        campo("fecho_botao2", "Segundo botão", 40),
        link("fecho_destino2", "Para onde o segundo botão leva"),
        lista("fecho_links", "Links", 4, [campo("nome", "Nome", 60, {}), link("destino", "Leva para")]),
        lista("fecho_fotos", "Fotos", 2, [{ id: "foto", nome: "Foto", tipo: "foto", proporcao: [4, 5], minimo: [480, 600] }]),
      ],
    },
    {
      id: "rodape", nome: "Rodapé",
      campos: [campo("razao_social", "Razão social", 120), campo("rodape_blog", "Link do blog", 30), campo("rodape_credito", "Crédito no fim", 80)],
    },
    {
      id: "barra", nome: "Barra do celular", podeEsconder: true,
      campos: [campo("barra_titulo", "Destaque", 40), campo("barra_texto", "Texto", 60), campo("barra_botao", "Texto do botão", 30)],
    },
    PARTE_DA_GAVETA,
  ],
  exemplo: EXEMPLO,
  css: CSS,
  script: `${SCRIPT_DA_SACOLA};${SCRIPT_DA_GAVETA};${SCRIPT}`,
  dadosDaBusca(c, descricao = "") {
    const redes = instagramDaLoja(c);
    const capa = imagemDaBusca(c, valorDe(c.conteudo, "foto_capa") as ValorDeFoto | null);
    const logo = logoDaBusca(c);
    const razao = textoCru(c.conteudo, "razao_social");
    const endereco = enderecoPostal(c.marca, textoCru(c.conteudo, "endereco_complemento"));
    const mapa = linkDoMapa(c);
    const noMapa = endereco && mapa.tipo === "url" ? destinoDoLink(c, mapa) : null;
    const loja = {
      "@context": ESQUEMA,
      "@type": /\batacad/i.test(`${c.marca.nome} ${descricao}`) ? "WholesaleStore" : "Store",
      ...(c.url ? { "@id": idDaLoja(c.url), url: c.url } : {}),
      name: c.marca.nome,
      ...(razao ? { legalName: razao } : {}),
      ...(descricao ? { description: descricao } : {}),
      ...(logo ? { logo } : {}),
      ...(capa ? { image: capa } : {}),
      ...(c.marca.whatsapp ? { telephone: `+${c.marca.whatsapp}` } : {}),
      ...(c.marca.cnpj ? { taxID: cnpjFormatado(c.marca.cnpj) } : {}),
      ...(endereco ? { address: endereco } : {}),
      ...(noMapa ? { hasMap: noMapa } : {}),
      ...(redes.length ? { sameAs: redes } : {}),
    };
    // É daqui que o buscador tira o nome do site escrito em cima do resultado.
    const site = c.url && c.marca.nome
      ? [{ "@context": ESQUEMA, "@type": "WebSite", url: c.url, name: c.marca.nome, inLanguage: "pt-BR", publisher: { "@id": idDaLoja(c.url) } }]
      : [];
    const trocas = marcas(c, new Set(produtosDoCampo(c, "vendidos_produtos").map((p) => p.sku)));
    return [loja, ...site, ...(c.escondidas.includes("perguntas") ? [] : perguntasFrequentes(perguntasDe(c, trocas)))];
  },
  corpo(c) {
    const cartoes = agruparPorProduto(c.produtos);
    const escolhidos = produtosDoCampo(c, "vendidos_produtos");
    const vendidos = c.escondidas.includes("vendidos") ? [] : agruparPorProduto(escolhidos).slice(0, VENDIDOS_MAX);
    const trocas = marcas(c, new Set(escolhidos.map((p) => p.sku)));
    const miolo = produtos(c, trocas, cartoes, vendidos);
    // Sem nenhum link de pagamento entre os escolhidos, não há o que pôr na sacola.
    const vende = c.modo === "previa" || vendidos.some((p) => p.skus.some((s) => comprar(c, s, {}, "x")));

    const trechos: Trecho[] = [
      {
        fundo: "papel",
        html: (f) => (miolo ? rotular(`<section id="destaque" class="fundo-${f}"><div class="in">${miolo}</div></section>`, "destaque-t") : ""),
      },
      { fundo: "branco", html: (f) => secao(c, "videos", `videos-s fundo-${f}`, "videos", "videos-t", videos(c, trocas)) },
      { fundo: "papel", html: (f) => secao(c, "prova", `fundo-${f}`, "clientes", "prova-t", prova(c, trocas)) },
      { fundo: "branco", html: (f) => secao(c, "confere", `fundo-${f}`, "confere", "confere-t", confere(c, trocas)) },
      { fundo: "escuro", html: (f) => secao(c, "atendimento", `at-atende fundo-${f}`, "atendimento", "atende-t", atendimento(c, trocas)) },
      { fundo: "branco", html: (f) => secao(c, "onde", `fundo-${f}`, "loja", "onde-t", onde(c, trocas)) },
      { fundo: "papel", html: (f) => secao(c, "perguntas", `fundo-${f}`, "duvidas", "perguntas-t", perguntas(c, trocas)) },
      { fundo: "branco", html: (f) => secao(c, "blog", `fundo-${f}`, "blog", "blog-t", blog(c, trocas)) },
      { fundo: "escuro", html: (f) => fim(c, `fecho${f === "escuro" ? " escuro" : ""} fundo-${f}`) },
    ];
    const secoes = montar(trechos);

    const ancoras: Ancoras = {
      produtos: Boolean(miolo), loja: secoes.html.includes(' id="loja"'), duvidas: secoes.html.includes(' id="duvidas"'), vende, prateleiras: [], atalhos: atalhosDaLoja(c),
    };
    const fundoDoRodape = secoes.ultimo === "branco" ? "papel" : "branco";
    const credito = texto(c.conteudo, "rodape_credito");
    const pe = rodape(c, { extra: credito ? `<p class="mapa-credito">${credito}</p>` : "" })
      .replace("<footer", `<footer class="fundo-${fundoDoRodape}"`);
    const gaveta = vende ? gavetaCompleta(c) : "";
    const pagina =
      ICONES + avisos(c) + cabecalhoDaPagina(c, ancoras) + '<main id="topo">' + chamada(c, trocas, cartoes, Boolean(miolo)) + secoes.html + "</main>" +
      pe + barra(c) + gaveta;
    const cores = [c.marca.cores.principal && "cor-p", c.marca.cores.destaque && "cor-d", (c.marca.cores.fundo || c.marca.cores.texto) && "cor-f"].filter(Boolean).join(" ");
    return cores ? `<div class="pg ${cores}">${pagina}</div>` : pagina;
  },
};

/** O cabeçalho da Loja, com os botões de conversa abrindo o chat como os outros da página. */
function cabecalhoDaPagina(c: ContextoDaPagina, ancoras: Ancoras): string {
  const mensagem = textoCru(c.conteudo, "mensagem_geral");
  return topo(c, ancoras, (classe, html) => botao(c, { classe, mensagem }, html), chatDaPagina(c) ? "Conversar com a loja" : undefined);
}

/** Uma seção opcional com título próprio; "" se a parte está escondida ou não tem o que mostrar. */
function secao(c: ContextoDaPagina, id: string, classe: string, ancoraDaSecao: string, rotuladaPor: string, html: string): string {
  if (!html) return "";
  const secaoHtml = parte(c, id, { tag: "section", classe, id: ancoraDaSecao }, html);
  return rotular(secaoHtml, rotuladaPor);
}
