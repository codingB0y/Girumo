/**
 * Oferta com checkout: de dois a quatro produtos em fichas lado a lado, cada um indo direto ao pagamento, e o que
 * costuma travar a compra respondido na mesma página (a loja física, o que já saiu dela, o Pix e as perguntas).
 *
 * Preço, promoção, estoque e link vêm do catálogo na montagem. A loja escreve quantas peças vêm em cada produto; o preço
 * por peça, o menor deles e a economia são contas sobre o preço da tabela.
 */
import { lerVideo } from "@/lib/bio/video";
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { valorDe } from "../campos";
import { agruparPorProduto, pecasDe, reais } from "../catalogo/produtos";
import { enderecoEmUmaLinha, logoSobre } from "../marca";
import { ancora, destinoDoLink, imagemDaFoto, imagemDoProduto, itens, ligado, linkDoCartao, logoDoInicio, parte, texto, textoCru, videoDoCampo } from "../partes";
import { precoDeVenda } from "../sacola/conferir";
import { botaoDaSacola, comprar, gavetaDaSacola, freteDasOpcoes } from "../sacola/marcacao";
import { SCRIPT_DA_SACOLA } from "../sacola/script.gerado";
import type { Campo, ContextoDaPagina, ItemDeLista, Modelo, ProdutoNaPagina, ValorDeLink } from "../tipos";
import { CSS } from "./css";
import { EXEMPLO } from "./exemplo";
import { CADEADO, CERTO, ICONES_DAS_DUVIDAS, SIMBOLOS } from "./icones";
import { SCRIPT } from "./script";

/** Uma ficha pronta para desenhar. `produtos` vazio só existe na prévia. */
type Oferta = {
  n: number;
  item: ItemDeLista;
  nome: string;
  produtos: ProdutoNaPagina[];
  /** Quantas peças vêm; 0 = a loja não disse. */
  pecas: number;
  total: number;
  cheio: number | null;
  estado: "comprar" | "acabou" | "whatsapp";
  /** Um por host de pagamento. Vazio com um SKU só: o botão sai de `comprar`. */
  pagamentos: { url: string; skus: string[]; total: number }[];
};

const centavos = (v: number) => Math.round(v * 100);
const soma = (valores: number[]) => valores.reduce((a, b) => a + centavos(b), 0) / 100;

function estadoDoConjunto(c: ContextoDaPagina, produtos: ProdutoNaPagina[]): Pick<Oferta, "estado" | "pagamentos"> {
  if (produtos.some((p) => !p.temEstoque)) return { estado: "acabou", pagamentos: [] };
  if (c.modo === "previa") return { estado: "comprar", pagamentos: [] };
  if (produtos.length === 1) {
    return { estado: c.venda && Object.hasOwn(c.venda.links, produtos[0].sku) ? "comprar" : "whatsapp", pagamentos: [] };
  }
  const r = c.venda?.conjunto?.(produtos.map((p) => ({ sku: p.sku, quantidade: 1 })));
  if (r?.itens.some((i) => i.situacao === "acabou")) return { estado: "acabou", pagamentos: [] };
  const inteiro = r && r.itens.every((i) => i.situacao === "ok");
  return inteiro ? { estado: "comprar", pagamentos: r.pagamentos } : { estado: "whatsapp", pagamentos: [] };
}

/** Ficha com um produto que saiu do catálogo (ou foi escondido) some inteira; a prévia mostra todas. */
function ofertas(c: ContextoDaPagina): Oferta[] {
  return itens(c, "kits").flatMap((item, i): Oferta[] => {
    const skus = (valorDe(item, "produtos") as string[] | null) ?? [];
    const produtos = skus.flatMap((sku) => c.produtos.find((p) => p.sku === sku) ?? []);
    const completo = skus.length > 0 && produtos.length === skus.length;
    if (!completo && c.modo !== "previa") return [];
    const total = soma(produtos.map(precoDeVenda));
    const semPromocao = soma(produtos.map((p) => p.preco));
    const titulo = produtos.length ? agruparPorProduto(produtos)[0].nome : "Produto";
    return [{
      n: i + 1,
      item,
      nome: textoCru(item, "nome") || titulo,
      produtos,
      pecas: pecasDe(textoCru(item, "pecas")),
      total,
      cheio: semPromocao > total ? semPromocao : null,
      ...(completo ? estadoDoConjunto(c, produtos) : { estado: "comprar" as const, pagamentos: [] }),
    }];
  });
}

const porPeca = (o: Oferta) => (o.pecas && o.total ? o.total / o.pecas : null);
/** k1 claro, k2 escuro, k3 com a cor de apoio; a quarta volta à primeira. */
const roupa = (i: number) => `k${(i % 3) + 1}`;

type Trocas = Record<string, string>;

/**
 * O texto da loja, já escapado, com as três marcas que ele aceita: `[trecho]` vira link do WhatsApp, `**trecho**` fica em
 * negrito e `{nome}` recebe o que a página calcula (os valores de `trocas` são HTML pronto).
 */
function rico(c: ContextoDaPagina, cru: string, trocas: Trocas = {}): string {
  const html = escapeHtml(cru)
    .replace(/\*\*([^*<>]+)\*\*/g, "<b>$1</b>")
    .replace(/\[([^\][<>]+)\]/g, (_t, trecho: string) => zap(c, "fala", trecho) || trecho);
  // A linha que cita um dado que falta some inteira: "o recebedor é ." é pior que nada.
  let falta = false;
  const pronto = html.replace(/\{([a-z]+)\}/g, (t, nome: string) => {
    if (!Object.hasOwn(trocas, nome)) return t;
    falta ||= !trocas[nome];
    return trocas[nome];
  });
  return falta ? "" : pronto;
}
const frase = (c: ContextoDaPagina, campo: string, trocas?: Trocas, de: ItemDeLista = c.conteudo) => rico(c, textoCru(de, campo), trocas);

/** `[trecho]` e o botão geral: o WhatsApp da marca com a mensagem da página. Some sem número. */
function zap(c: ContextoDaPagina, classe: string, html: string, mensagem = textoCru(c.conteudo, "mensagem")): string {
  return ancora(c, { tipo: "whatsapp", mensagem }, { classe }, html);
}

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

/** O que os textos podem citar sem digitar. */
function trocasDaPagina(c: ContextoDaPagina, lista: readonly Oferta[]): Trocas {
  const links = lista.flatMap((o) => (o.pagamentos.length ? o.pagamentos.map((p) => p.url) : o.produtos.map((p) => c.venda?.links[p.sku] ?? "")));
  const aVenda = lista.filter((o) => o.estado === "comprar");
  const unidades = aVenda.map(porPeca).filter((v): v is number => v !== null);
  const cnpj = c.marca.cnpj?.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5");
  return {
    pix: texto(c.conteudo, "recebedor"),
    pagamento: escapeHtml([...new Set(links.map(host).filter(Boolean))].join(" e ") || "o checkout da loja"),
    cnpj: escapeHtml(cnpj ?? ""),
    endereco: escapeHtml(enderecoEmUmaLinha(c.marca)),
    preco: aVenda.length ? reais(Math.min(...(unidades.length ? unidades : aVenda.map((o) => o.total)))) : "",
    kits: lista.map((o) => `<b>${escapeHtml(o.nome)}</b>: ${frase(c, "para", {}, o.item)}`).join("\n"),
  };
}

const video = (item: ItemDeLista, campo: string) => lerVideo(textoCru(item, campo));

/** A foto da ficha; sem uma, a do produto. */
function fotoDaOferta(c: ContextoDaPagina, o: Oferta, lazy: boolean): string {
  const carregamento = lazy ? "lazy" : "normal";
  const sua = imagemDaFoto(c.foto(`kits.${o.n - 1}.foto`), { sizes: "(min-width:860px) 320px, 40vw", carregamento, largura: 540, altura: 960 });
  if (sua) return sua.replace(/ alt="[^"]*"/, ' alt=""');
  const doProduto = o.produtos.find((p) => p.fotos[0])?.fotos[0];
  return doProduto ? imagemDoProduto({ url: doProduto.url, alt: "" }, { carregamento, largura: 540, altura: 960, sizes: "(min-width:860px) 320px, 40vw" }) : "";
}

/** A página do produto, na opção de um produto só; "" = não há para onde ir. */
const paraOProduto = (c: ContextoDaPagina, o: Oferta, html: string): string =>
  o.produtos.length === 1 ? linkDoCartao(c, o.produtos[0].slug, {}, html) : "";

/** A foto que leva à página do produto. O nome, ao lado, é o link que o teclado e o leitor de tela usam. */
const fotoComLink = (c: ContextoDaPagina, o: Oferta, foto: string): string =>
  (foto && paraOProduto(c, o, foto).replace("<a", () => '<a tabindex="-1" aria-hidden="true"')) || foto;

/** A miniatura: botão que abre o vídeo, ou só a foto. */
function miniatura(c: ContextoDaPagina, o: Oferta, classe: string, rotulo: string, lazy: boolean, comLink = false): string {
  const foto = fotoDaOferta(c, o, lazy);
  if (!video(o.item, "video")) return `<div class="thumb foto${classe}">${comLink ? fotoComLink(c, o, foto) : foto}</div>`;
  return (
    `<button class="thumb${classe}" type="button" popovertarget="v-${o.n}" aria-label="Ver o vídeo: ${escapeHtml(o.nome)}">${foto}` +
    `<span class="play"><i>▶</i>${rotulo ? `<span>${rotulo}</span>` : ""}</span></button>`
  );
}

const selo = (o: Oferta) => (textoCru(o.item, "selo") ? `<span class="selo">${texto(o.item, "selo")}</span>` : "");

/**
 * O botão de comprar da ficha, do topo, do player e do fecho. `direto`: o link com um SKU sai de `comprar`; o conjunto de
 * vários usa os pagamentos que o servidor montou.
 */
function botao(c: ContextoDaPagina, o: Oferta, classe: string, html: string, comIcone = true): string {
  if (o.estado === "acabou") return `<span class="acabou">${texto(c.conteudo, "acabou") || "Acabou"}</span>`;
  if (o.estado === "whatsapp") {
    const mensagem = textoCru(c.conteudo, "mensagem_kit").replaceAll("{kit}", () => o.nome);
    return zap(c, classe, texto(c.conteudo, "botao_zap") || "Pedir pelo WhatsApp", mensagem || textoCru(c.conteudo, "mensagem")) || '<span class="acabou">Indisponível</span>';
  }
  const icone = comIcone ? CADEADO : "";
  if (o.produtos.length === 1) return comprar(c, o.produtos[0].sku, { classe, direto: true }, icone + html);
  if (c.modo === "previa") return `<a class="${classe}">${icone}${html}</a>`;
  const link = (p: Oferta["pagamentos"][number], conteudo: string) =>
    `<a class="${classe}" href="${escapeHtml(p.url)}" data-girumo-produto="${escapeHtml(p.skus[0])}">${icone}${conteudo}</a>`;
  if (o.pagamentos.length === 1) return link(o.pagamentos[0], html);
  // Num bloco só (no topo cada botão cairia no mesmo lugar da grade), e dizendo de que opção é cada um.
  const n = o.pagamentos.length;
  const nome = escapeHtml(o.nome);
  return (
    `<div class="varios"><p class="pagamentos">${nome}: ${n} pagamentos separados.</p>` +
    o.pagamentos.map((p, i) => link(p, `<span><span class="sr">${nome}: </span>Pagar ${i + 1} de ${n}: ${reais(p.total)}</span>`)).join("") +
    "</div>"
  );
}

/** Com o campo de quantidade ligado, o script reescreve este valor junto com o link. */
function precoDoBotao(c: ContextoDaPagina, o: Oferta): string {
  if (!o.total) return "";
  return ligado(c.conteudo, "quantidade") && o.produtos.length === 1
    ? `<span data-total="${centavos(o.total)}">${reais(o.total)}</span>`
    : reais(o.total);
}

const textoDoBotao = (c: ContextoDaPagina, o: Oferta) =>
  `<span>${frase(c, "botao", { preco: precoDoBotao(c, o) }) || "Comprar"}</span>`;

function itemDoTopo(c: ContextoDaPagina, o: Oferta, i: number): string {
  const unidade = porPeca(o);
  const linha = unidade === null
    ? (o.total ? `<span class="hc-p">${reais(o.total)}</span>` : "")
    : `${o.pecas} ${texto(c.conteudo, "pecas_curto")} · <span class="hc-p">${reais(unidade)}</span> ${texto(c.conteudo, "peca_nome")}`;
  return (
    `<li class="hc-kit ${roupa(i)}">${selo(o)}${miniatura(c, o, " hc-foto", "", false)}` +
    `<div class="hc-info"><b>${escapeHtml(o.nome)}</b><span class="hc-q">${linha}</span></div>` +
    `${botao(c, o, "btn hc-buy", textoDoBotao(c, o), false)}</li>`
  );
}

function ficha(c: ContextoDaPagina, o: Oferta, i: number, base: Oferta | undefined): string {
  const unidade = porPeca(o);
  const baseUnidade = base ? porPeca(base) : null;
  // Quanto sairia pelo preço por peça da primeira ficha.
  const economia = o !== base && baseUnidade !== null && o.pecas ? (centavos(baseUnidade * o.pecas) - centavos(o.total)) / 100 : 0;
  const idades = texto(c.conteudo, "idades");
  const eco = economia > 0 && textoCru(c.conteudo, "economia")
    ? `<span class="eco">${frase(c, "economia", { valor: reais(economia) })}\n<small>${frase(c, "economia_nota", { pecas: String(base!.pecas) })}</small></span>`
    : "";
  const cheio = o.cheio === null ? "" : `<s>${reais(o.cheio)}</s>`;
  const preco = !o.total ? "" : unidade === null
    ? `<p class="preco">${cheio}<span class="p">${reais(o.total)}</span></p>`
    : `<p class="preco"><span class="p">${reais(unidade)}</span><span class="u">${texto(c.conteudo, "peca_nome")}</span></p>` +
      `<p class="total">${cheio}<b>${reais(o.total)}</b> ${texto(c.conteudo, "total_nome")}</p>`;
  const quantidade = ligado(c.conteudo, "quantidade") && o.estado === "comprar" && o.produtos.length === 1
    ? '<label class="qtd-campo">Quantidade <input type="number" min="1" max="99" value="1" inputmode="numeric" data-sacola-quantidade></label>'
    : "";
  const sacola = ligado(c.conteudo, "sacola") && o.estado === "comprar" && o.produtos.length === 1
    ? comprar(c, o.produtos[0].sku, { classe: "por-sacola" }, texto(c.conteudo, "botao_sacola") || "Pôr na sacola")
    : "";
  const tag = textoCru(o.item, "chamada") ? `<span class="tag">${texto(o.item, "chamada")}</span>` : "";
  const para = textoCru(o.item, "para") ? `<p class="para">${frase(c, "para", {}, o.item)}</p>` : "";
  const qtd = o.pecas
    ? `<p class="qtd"><b>${o.pecas} ${texto(c.conteudo, "pecas_nome")}</b>${idades ? ` · <span>${idades}</span>` : ""}</p>`
    : "";
  return (
    `<article class="ficha ${roupa(i)} rv" id="k${o.n}" data-sacola-ficha>${selo(o)}` +
    `<div class="top">${miniatura(c, o, "", texto(c.conteudo, "video_rotulo"), true, true)}\n` +
    `<div>${tag}<h3>${paraOProduto(c, o, escapeHtml(o.nome)) || escapeHtml(o.nome)}</h3>${para}${qtd}${preco}${eco}</div></div>` +
    `<div class="buy">${quantidade}${botao(c, o, "btn", textoDoBotao(c, o))}${sacola}</div></article>`
  );
}

function player(id: string, titulo: string, sub: string, midia: string, pe: string): string {
  return (
    `<div class="player" id="${id}" popover role="dialog" aria-labelledby="${id}-t"><div class="box">` +
    `<div class="cab"><div><b class="nome" id="${id}-t">${titulo}</b><span class="pr">${sub}</span></div>` +
    `<button class="fechar" type="button" popovertarget="${id}" popovertargetaction="hide" aria-label="Fechar o vídeo">✕</button></div>` +
    `${midia}${pe}</div></div>`
  );
}

function playerDaOferta(c: ContextoDaPagina, o: Oferta): string {
  if (!video(o.item, "video")) return "";
  const unidade = porPeca(o);
  const sub = unidade !== null ? `${reais(unidade)} ${texto(c.conteudo, "peca_nome")}` : o.total ? reais(o.total) : "";
  const rotulo = frase(c, "video_botao", { preco: precoDoBotao(c, o) });
  return player(`v-${o.n}`, escapeHtml(o.nome), sub, videoDoCampo(c, "video", { titulo: o.nome }, o.item), botao(c, o, "btn", rotulo ? `<span>${rotulo}</span>` : textoDoBotao(c, o)));
}

/** O vídeo da loja; o botão dele fecha a janela e leva às opções. */
function playerDaLoja(c: ContextoDaPagina, temOpcoes: boolean): string {
  if (c.escondidas.includes("loja") || !video(c.conteudo, "loja_video")) return "";
  const titulo = textoCru(c.conteudo, "loja_video_titulo") || "Como chegar na loja";
  const ir = temOpcoes ? texto(c.conteudo, "loja_video_botao") : "";
  return player("v-loja", escapeHtml(titulo), texto(c.conteudo, "loja_video_texto"), videoDoCampo(c, "loja_video", { titulo }),
    ir && `<button class="btn" type="button" popovertarget="v-loja" popovertargetaction="hide" data-rolar="kits">${ir}</button>`);
}

function faixa(c: ContextoDaPagina, trocas: Trocas): string {
  const avisos = itens(c, "avisos").map((a) => frase(c, "texto", trocas, a)).filter(Boolean);
  if (!avisos.length) return "";
  return parte(c, "faixa", { tag: "div", classe: "faixa" },
    `<div class="in">${avisos.map((a) => `<span><i></i>${a}</span>`).join("")}</div>`);
}

function provaDoTopo(c: ContextoDaPagina, trocas: Trocas): string {
  const fotos = itens(c, "mini_fotos")
    .map((_f, i) => imagemDaFoto(c.foto(`mini_fotos.${i}.foto`), { sizes: "85px", carregamento: "normal", largura: 200, altura: 200 }))
    .filter(Boolean)
    .join("\n");
  const capa = imagemDaFoto(c.foto("cliente_capa_mini"), { sizes: "85px", carregamento: "normal", largura: 200, altura: 200 });
  const tocar = video(c.conteudo, "cliente_video") && !c.escondidas.includes("prova") && capa
    ? `<a class="mp-play" href="#video" data-ver-video aria-label="Ver o vídeo de um cliente">${capa}<i aria-hidden="true">▶</i></a>`
    : "";
  const legenda = frase(c, "mini_texto", trocas);
  if (!fotos && !tocar && !legenda) return "";
  return `<div class="mini-prova">${fotos || tocar ? `<div class="mp-fotos">${fotos}\n${tocar}</div>` : ""}${legenda ? `<p>${legenda}</p>` : ""}</div>`;
}

function quem(c: ContextoDaPagina, trocas: Trocas): string {
  const foto = imagemDaFoto(c.foto("quem_foto"), { sizes: "52px", carregamento: "normal", largura: 480, altura: 480 });
  const nome = texto(c.conteudo, "quem_nome");
  const fala = frase(c, "quem_texto", trocas);
  return nome || fala ? `<div class="quem confia">${foto}<div>${nome ? `<b>${nome}</b>` : ""}<span>${fala}</span></div></div>` : "";
}

/** O frete antes de pagar (M9b), com o conjunto de cada opção à venda. */
const frete = (c: ContextoDaPagina, lista: readonly Oferta[]) =>
  freteDasOpcoes(
    c,
    lista.filter((o) => o.estado === "comprar").map((o) => ({ nome: o.nome, skus: o.produtos.map((p) => p.sku) })),
    "Quanto fica o frete?",
    "Seu CEP",
  );

function topo(c: ContextoDaPagina, lista: readonly Oferta[], trocas: Trocas): string {
  const idDoLogo = logoSobre(c.marca, "claro");
  const logo = idDoLogo
    ? imagemDaFoto({ src: `/_next/image?url=${encodeURIComponent(`/api/p/media/${idDoLogo}`)}&w=384&q=75`, alt: c.marca.nome, foco: "" }, { sizes: "96px", carregamento: "normal" })
    : "";
  const marca = logo || (c.marca.nome ? `<b>${escapeHtml(c.marca.nome)}</b>` : "");
  const inicio = marca ? logoDoInicio(c, "logo", marca) : "";
  const sacola = ligado(c.conteudo, "sacola") ? botaoDaSacola(c, { classe: "abre-sacola" }, "Sacola") : "";
  const titulo = texto(c.conteudo, "titulo");
  const destaque = texto(c.conteudo, "titulo_destaque");
  const temVideo = lista.some((o) => video(o.item, "video"));
  const sob = [frase(c, "sob", trocas), temVideo && texto(c.conteudo, "sob_video") ? `<span>${frase(c, "sob_video", trocas)}</span>` : ""].filter(Boolean).join(" ");
  const mini = lista.length ? `<ol class="hc-kits" aria-label="Opções">${lista.map((o, i) => itemDoTopo(c, o, i)).join("")}</ol>` : "";
  return parte(c, "chamada", { tag: "header", classe: "hero hero-c" },
    `<div class="in"><div class="hc-texto">${sacola}${inicio}<h1>${titulo}${destaque ? `<br><b>${destaque}</b>` : ""}</h1></div>` +
    `<div class="hc-lista" data-some-barra>${mini}${sob ? `<p class="hc-sob">${sob}</p>` : ""}${frete(c, lista)}</div>` +
    `${quem(c, trocas)}${provaDoTopo(c, trocas)}</div>`);
}

const cabecalho = (c: ContextoDaPagina, prefixo: string, idDoTitulo: string, trocas: Trocas) => {
  const olho = texto(c.conteudo, `${prefixo}_selo`);
  const titulo = frase(c, `${prefixo}_titulo`, trocas);
  const lead = frase(c, `${prefixo}_texto`, trocas);
  return (
    (olho ? `<span class="eyebrow">${olho}</span>` : "") +
    (titulo ? `<h2 id="${idDoTitulo}">${titulo}</h2>` : "") +
    (lead ? `<p class="lead">${lead}</p>` : "")
  );
};

function fichas(c: ContextoDaPagina, lista: readonly Oferta[], trocas: Trocas): string {
  if (!lista.length || lista.every((o) => o.estado === "acabou")) {
    const aviso = frase(c, "vazio", trocas);
    const botaoGeral = zap(c, "btn", texto(c.conteudo, "botao_zap") || "Falar no WhatsApp");
    const vazias = lista.length ? `<div class="fichas n${lista.length}">${lista.map((o, i) => ficha(c, o, i, lista[0])).join("")}</div>` : "";
    return parte(c, "kits", { tag: "section", id: "kits" },
      `<div class="in"><div class="sem-kits">${aviso ? `<p class="lead">${aviso}</p>` : ""}${botaoGeral}</div>${vazias}</div>`);
  }
  const nota = frase(c, "nota", trocas);
  return parte(c, "kits", { tag: "section", id: "kits" },
    `<div class="in">${cabecalho(c, "kits", "kits-t", trocas)}<div class="fichas n${lista.length}">${lista.map((o, i) => ficha(c, o, i, lista[0])).join("")}</div>` +
    `${nota ? `<p class="fichas-sob">${nota}</p>` : ""}</div>`);
}

function loja(c: ContextoDaPagina, trocas: Trocas): string {
  const capa = c.foto("loja_capa");
  const tem = video(c.conteudo, "loja_video");
  const foto = imagemDaFoto(capa, { sizes: "(min-width:760px) 240px, 40vw", carregamento: "lazy", largura: 576, altura: 1024 });
  const duracao = texto(c.conteudo, "loja_duracao");
  const midia = !foto ? "" : tem
    ? `<button class="loja-play" type="button" popovertarget="v-loja" aria-label="Ver o vídeo da loja">${foto}<span class="play"><i>▶</i></span>${duracao ? `<span class="dur">${duracao}</span>` : ""}</button>`
    : `<div class="loja-play">${foto}</div>`;
  const nome = texto(c.conteudo, "loja_nome");
  const linhas = textoCru(c.conteudo, "loja_endereco").split("\n").filter(Boolean).map((l) => rico(c, l, trocas)).filter(Boolean).map((l) => `<p>${l}</p>`).join("");
  const link = valorDe(c.conteudo, "loja_mapa") as ValorDeLink | null;
  const mapa = link && texto(c.conteudo, "loja_mapa_texto") ? ancora(c, link, { classe: "mapa" }, texto(c.conteudo, "loja_mapa_texto")) : "";
  const etiqueta = texto(c.conteudo, "loja_etiqueta");
  const dados = nome || linhas ? `<div class="loja-dados">${etiqueta ? `<span class="tag">${etiqueta}</span>` : ""}${nome ? `<h3>${nome}</h3>` : ""}${linhas}${mapa}</div>` : "";
  const fatos = itens(c, "loja_fatos").map((f) => frase(c, "texto", trocas, f)).filter(Boolean).map((f) => `<li>${CERTO}<span>${f}</span></li>`).join("");
  if (!midia && !dados && !fatos) return "";
  return parte(c, "loja", { tag: "section", classe: "loja", id: "loja" },
    `<div class="in rv">${cabecalho(c, "loja", "loja-t", trocas)}${midia || dados ? `<div class="loja-card">${midia}${dados}</div>` : ""}${fatos ? `<ul class="loja-fatos">${fatos}</ul>` : ""}</div>`);
}

function prova(c: ContextoDaPagina, trocas: Trocas): string {
  const fardos = itens(c, "fardos")
    .map((f, i) => {
      const img = imagemDaFoto(c.foto(`fardos.${i}.foto`), { sizes: "(min-width:760px) 260px, 50vw", carregamento: "lazy", largura: 720, altura: 900 });
      const legenda = texto(f, "legenda");
      return img ? `<figure>${img}${legenda ? `<figcaption>${legenda}</figcaption>` : ""}</figure>` : "";
    })
    .join("");
  const tem = video(c.conteudo, "cliente_video");
  const capa = c.foto("cliente_capa")?.src ?? null;
  const chamada = texto(c.conteudo, "cliente_botao") || "Ver o vídeo";
  // Sem JavaScript o botão fica escondido e vale o controle do próprio vídeo.
  const sobre = tem?.video.tipo === "arquivo" ? `<button type="button" data-tocar hidden><span><i>▶</i>${chamada}</span></button>` : "";
  // O arquivo começa com a capa escolhida; YouTube e Vimeo trazem a deles.
  const player = videoDoCampo(c, "cliente_video", { titulo: "Vídeo de um cliente" }).replace("<video", () => (capa ? `<video poster="${escapeHtml(capa)}"` : "<video"));
  const filme = tem ? `<div class="video" id="video">${player}${sobre}</div>` : "";
  const prints = itens(c, "prints")
    .map((_p, i) => imagemDaFoto(c.foto(`prints.${i}.foto`), { sizes: "(min-width:760px) 220px, 32vw", carregamento: "lazy", largura: 540, altura: 675 }))
    .filter(Boolean)
    .join("\n");
  const nota = frase(c, "prova_nota", trocas);
  if (!fardos && !filme && !prints) return "";
  const recebeu = filme || prints
    ? `<div class="recebeu">${filme}<div>${prints ? `<div class="prints">${prints}</div>` : ""}${nota ? `<p class="nota">${nota}</p>` : ""}</div></div>`
    : "";
  return parte(c, "prova", { tag: "section", classe: "prova" },
    `<div class="in rv">${cabecalho(c, "prova", "prova-t", trocas)}${fardos ? `<div class="fardos">${fardos}</div>` : ""}${recebeu}</div>`);
}

function duvidas(c: ContextoDaPagina, trocas: Trocas): string {
  const cartoes = itens(c, "duvidas")
    .map((d, i) => `<article><h3>${ICONES_DAS_DUVIDAS[i % ICONES_DAS_DUVIDAS.length]}${texto(d, "titulo")}</h3><p>${frase(c, "texto", trocas, d)}</p></article>`)
    .join("");
  if (!cartoes) return "";
  const pecas = itens(c, "pecas")
    .map((_p, i) => imagemDaFoto(c.foto(`pecas.${i}.foto`), { sizes: "(min-width:760px) 180px, 100vw", carregamento: "lazy", largura: 640, altura: 640 }))
    .filter(Boolean)
    .join("\n");
  const nota = frase(c, "pecas_nota", trocas);
  return parte(c, "duvidas", { tag: "section", classe: "vem" },
    `<div class="in rv">${cabecalho(c, "duvidas", "vem-t", trocas)}<div class="tres">${cartoes}</div></div>` +
    (pecas ? `<div class="pecas">${pecas}</div>${nota ? `<div class="in"><p class="nota">${nota}</p></div>` : ""}` : ""));
}

function como(c: ContextoDaPagina, trocas: Trocas): string {
  const passos = itens(c, "passos").map((p) => {
    const corpo = frase(c, "texto", trocas, p);
    return `<li><b>${frase(c, "titulo", trocas, p)}</b>${corpo ? `<p>${corpo}</p>` : ""}</li>`;
  }).join("");
  if (!passos) return "";
  return parte(c, "como", { tag: "section" }, `<div class="in rv">${cabecalho(c, "como", "como-t", trocas)}<ol class="passos">${passos}</ol></div>`);
}

function pix(c: ContextoDaPagina, trocas: Trocas): string {
  const linha = (rotulo: string, valor: string, ok = false) => (valor ? `<dt>${rotulo}</dt><dd${ok ? ' class="ok"' : ""}>${valor}</dd>` : "");
  const dados =
    linha(texto(c.conteudo, "nome_rotulo") || "Recebedor", trocas.pix, true) +
    itens(c, "pix_dados").map((d) => linha(texto(d, "rotulo"), frase(c, "valor", trocas, d))).join("");
  if (!trocas.pix && !itens(c, "pix_dados").length) return "";
  const aviso = frase(c, "pix_aviso", trocas);
  const titulo = texto(c.conteudo, "recibo_titulo");
  const fotos = itens(c, "pix_fotos")
    .map((_f, i) => imagemDaFoto(c.foto(`pix_fotos.${i}.foto`), { sizes: "(min-width:860px) 260px, 50vw", carregamento: "lazy", largura: 720, altura: 900 }))
    .filter(Boolean)
    .join("\n");
  const olho = texto(c.conteudo, "pix_selo");
  const h2 = frase(c, "pix_titulo", trocas);
  const lead = frase(c, "pix_texto", trocas);
  return parte(c, "pix", { tag: "section", classe: "confere" },
    `<div class="in"><div class="rv">${olho ? `<span class="eyebrow">${olho}</span>` : ""}${h2 ? `<h2>${h2}</h2>` : ""}${lead ? `<p class="lead">${lead}</p>` : ""}` +
    `<div class="recibo">${titulo ? `<div class="cab">${titulo}</div>` : ""}<dl>${dados}</dl>${aviso ? `<div class="av">${aviso}</div>` : ""}</div></div>` +
    `${fotos ? `<div class="lojafotos rv">${fotos}</div>` : ""}</div>`);
}

function perguntas(c: ContextoDaPagina, trocas: Trocas): string {
  const lista = itens(c, "perguntas")
    .map((p) => {
      const resposta = frase(c, "resposta", trocas, p);
      return resposta ? `<details><summary>${frase(c, "pergunta", trocas, p)}</summary><p>${resposta}</p></details>` : "";
    })
    .join("");
  if (!lista) return "";
  const olho = texto(c.conteudo, "perguntas_selo");
  const titulo = texto(c.conteudo, "perguntas_titulo");
  return parte(c, "perguntas", { tag: "section", classe: "faq" },
    `<div class="in">${olho ? `<span class="eyebrow">${olho}</span>` : ""}${titulo ? `<h2>${titulo}</h2>` : ""}${lista}</div>`);
}

function fecho(c: ContextoDaPagina, lista: readonly Oferta[], trocas: Trocas): string {
  const titulo = frase(c, "fecho_titulo", trocas);
  const lead = frase(c, "fecho_texto", trocas);
  if (!titulo && !lead) return "";
  const botoes = lista
    .filter((o) => o.estado === "comprar")
    .map((o) => botao(c, o, "btn", `<span>${escapeHtml(o.nome)}${o.total ? ` <small>· ${precoDoBotao(c, o)}</small>` : ""}</span>`))
    .join("");
  return parte(c, "fecho", { tag: "section", classe: "fecho" },
    `<div class="in">${titulo ? `<h2>${titulo}</h2>` : ""}${lead ? `<p class="lead">${lead}</p>` : ""}` +
    `${botoes ? `<div class="escolha">${botoes}</div>` : zap(c, "btn btn-zap", texto(c.conteudo, "botao_zap") || "Falar no WhatsApp")}</div>`);
}

function rodape(c: ContextoDaPagina, trocas: Trocas): string {
  const razao = textoCru(c.conteudo, "razao_social") || c.marca.nome;
  const politicas = c.marca.politicas
    .map((p) => {
      const href = p.url.startsWith("/") ? destinoDoLink(c, { tipo: "pagina", caminho: p.url }) : p.url;
      return c.modo === "previa" || !href ? `<a>${escapeHtml(p.nome)}</a>` : `<a href="${escapeHtml(href)}">${escapeHtml(p.nome)}</a>`;
    })
    .join(" · ");
  const linhas = [[razao ? `<b>${escapeHtml(razao)}</b>` : "", trocas.cnpj ? `CNPJ ${trocas.cnpj}` : ""].filter(Boolean).join(" · "), trocas.endereco, politicas];
  return parte(c, "rodape", { tag: "footer" }, `<div class="in">${linhas.filter(Boolean).map((l) => `<p>${l}</p>`).join("")}</div>`);
}

function barra(c: ContextoDaPagina, lista: readonly Oferta[], trocas: Trocas): string {
  const acao = texto(c.conteudo, "barra_botao");
  if (!acao || !lista.some((o) => o.estado === "comprar") || c.escondidas.includes("kits")) return "";
  const titulo = trocas.preco ? frase(c, "barra_titulo", trocas) : "";
  return (
    `<div class="barra"><div class="in"><div class="pr">${titulo ? `<b>${titulo}</b>` : ""}<small>${frase(c, "barra_texto", trocas)}</small></div>` +
    `<a class="btn" href="#kits">${acao}</a></div></div>`
  );
}

const linha = (id: string, nome: string, max: number, o: { linhas?: number; promessa?: true; opcional?: false } = {}): Campo => ({
  id, nome, tipo: "texto", max,
  ...(o.linhas ? { linhas: o.linhas } : {}),
  ...(o.promessa ? { promessa: true } : {}),
  ...(o.opcional === false ? {} : { opcional: true }),
});
const foto = (id: string, nome: string, proporcao: readonly [number, number], minimo: readonly [number, number]): Campo => ({
  id, nome, tipo: "foto", proporcao, minimo, opcional: true,
});
const lista = (id: string, nome: string, max: number, item: readonly Campo[]): Campo => ({ id, nome, tipo: "lista", min: 0, max, item, opcional: true });
const cabecalhoDe = (prefixo: string): Campo[] => [
  linha(`${prefixo}_selo`, "Linha de cima", 40),
  linha(`${prefixo}_titulo`, "Título", 100),
  linha(`${prefixo}_texto`, "Texto", 300, { linhas: 3, promessa: true }),
];

export const modeloOferta: Modelo = {
  id: "oferta",
  mostraFrete: true,
  versao: 1,
  nome: "Oferta com checkout",
  descricao: "De dois a quatro produtos lado a lado, cada um indo direto ao pagamento",
  funil: "loja",
  partes: [
    { id: "faixa", nome: "Faixa do topo", podeEsconder: true, campos: [lista("avisos", "Avisos", 5, [linha("texto", "Aviso", 80, { promessa: true, opcional: false })])] },
    {
      id: "chamada", nome: "Chamada",
      campos: [
        linha("titulo", "Título", 90, { opcional: false }),
        linha("titulo_destaque", "Frase de destaque", 90),
        linha("sob", "Embaixo das opções", 160, { promessa: true }),
        linha("sob_video", "Sobre os vídeos", 100),
        linha("mensagem", "Mensagem do WhatsApp", 200),
        foto("quem_foto", "Foto de quem atende", [1, 1], [160, 160]),
        linha("quem_nome", "Nome de quem atende", 60),
        linha("quem_texto", "Sobre quem atende", 240, { linhas: 2, promessa: true }),
        lista("mini_fotos", "Fotos pequenas", 3, [foto("foto", "Foto", [1, 1], [200, 200])]),
        foto("cliente_capa_mini", "Capa pequena do vídeo do cliente", [1, 1], [200, 200]),
        linha("mini_texto", "Texto das fotos pequenas", 220, { linhas: 2, promessa: true }),
      ],
    },
    {
      id: "kits", nome: "Produtos",
      campos: [
        ...cabecalhoDe("kits"),
        {
          id: "kits", nome: "Opções", ajuda: "Com mais de um produto na mesma opção, o preço é a soma e o botão paga todos.", tipo: "lista", min: 2, max: 4,
          item: [
            { id: "produtos", nome: "Produtos", tipo: "produtos", min: 1, max: 6, papel: "compra_junta" },
            linha("nome", "Nome", 40),
            linha("chamada", "Linha de cima", 40),
            linha("para", "Para quem é", 120, { linhas: 2 }),
            linha("pecas", "Quantas peças vêm", 6),
            linha("selo", "Selo", 20),
            foto("foto", "Foto", [9, 16], [360, 640]),
            { id: "video", nome: "Vídeo", tipo: "video", opcional: true },
          ],
        },
        linha("peca_nome", "Depois do preço por peça", 30),
        linha("pecas_nome", "Como chamar as peças", 30),
        linha("pecas_curto", "Peças, em uma palavra", 16),
        linha("idades", "Tamanhos ou idades", 30),
        linha("total_nome", "Depois do preço total", 20),
        linha("economia", "Economia", 40),
        linha("economia_nota", "Depois da economia", 60),
        linha("video_rotulo", "Sobre a foto com vídeo", 40),
        { ...linha("video_botao", "Botão embaixo do vídeo", 40), ajuda: "Em branco, o mesmo do botão de comprar." },
        linha("botao", "Botão de comprar", 40, { opcional: false }),
        linha("acabou", "Aviso de esgotado", 24),
        linha("botao_zap", "Botão do WhatsApp", 40),
        linha("mensagem_kit", "Mensagem quando não há pagamento na página", 200),
        { id: "quantidade", nome: "Deixar escolher a quantidade", tipo: "liga", opcional: true },
        { id: "sacola", nome: "Também pôr na sacola", tipo: "liga", opcional: true },
        linha("botao_sacola", "Botão da sacola", 30),
        linha("nota", "Embaixo das opções", 240, { linhas: 2, promessa: true }),
        linha("vazio", "Quando não há o que vender", 200, { linhas: 2 }),
      ],
    },
    {
      id: "loja", nome: "Onde a loja fica", podeEsconder: true,
      campos: [
        ...cabecalhoDe("loja"),
        { id: "loja_video", nome: "Vídeo do caminho", tipo: "video", opcional: true },
        foto("loja_capa", "Foto da loja", [9, 16], [360, 640]),
        linha("loja_duracao", "Duração do vídeo", 8),
        { ...linha("loja_video_titulo", "Título do vídeo", 60), ajuda: "Em branco: Como chegar na loja." },
        linha("loja_video_texto", "Embaixo do título do vídeo", 80),
        { ...linha("loja_video_botao", "Botão embaixo do vídeo da loja", 30), ajuda: "Fecha o vídeo e leva às opções." },
        linha("loja_etiqueta", "Etiqueta", 24),
        linha("loja_nome", "Nome do lugar", 60),
        linha("loja_endereco", "Endereço", 200, { linhas: 3, promessa: true }),
        linha("loja_mapa_texto", "Texto do botão do mapa", 30),
        { id: "loja_mapa", nome: "Link do mapa", tipo: "link", opcional: true },
        lista("loja_fatos", "Fatos da loja", 3, [linha("texto", "Fato", 140, { promessa: true, opcional: false })]),
      ],
    },
    {
      id: "prova", nome: "Prova da semana", podeEsconder: true,
      campos: [
        ...cabecalhoDe("prova"),
        lista("fardos", "Fotos dos envios", 4, [foto("foto", "Foto", [4, 5], [480, 600]), linha("legenda", "Legenda", 40, { promessa: true })]),
        { id: "cliente_video", nome: "Vídeo de um cliente", tipo: "video", opcional: true },
        foto("cliente_capa", "Capa do vídeo", [9, 16], [360, 640]),
        linha("cliente_botao", "Botão do vídeo", 40),
        lista("prints", "Prints de conversa", 3, [foto("foto", "Print", [4, 5], [480, 600])]),
        linha("prova_nota", "Observação", 200, { linhas: 2, promessa: true }),
      ],
    },
    {
      id: "duvidas", nome: "Três dúvidas antes do Pix", podeEsconder: true,
      campos: [
        ...cabecalhoDe("duvidas"),
        lista("duvidas", "Cartões", 3, [linha("titulo", "Título", 40, { opcional: false }), linha("texto", "Resposta", 300, { linhas: 4, promessa: true, opcional: false })]),
        lista("pecas", "Fotos das peças", 6, [foto("foto", "Foto", [1, 1], [320, 320])]),
        linha("pecas_nota", "Observação das fotos", 200, { linhas: 2, promessa: true }),
      ],
    },
    {
      id: "como", nome: "Do botão até a entrega", podeEsconder: true,
      campos: [
        ...cabecalhoDe("como"),
        lista("passos", "Passos", 4, [linha("titulo", "Passo", 60, { opcional: false }), linha("texto", "Texto", 300, { linhas: 3, promessa: true, opcional: false })]),
      ],
    },
    {
      id: "pix", nome: "Quem recebe o Pix", podeEsconder: true,
      campos: [
        linha("pix_selo", "Linha de cima", 40),
        linha("pix_titulo", "Título", 120, { linhas: 2, promessa: true }),
        linha("pix_texto", "Texto", 300, { linhas: 3, promessa: true }),
        linha("recebedor", "Quem aparece como recebedor no Pix", 80, { promessa: true }),
        linha("recibo_titulo", "Título do quadro", 40),
        linha("nome_rotulo", "Antes do nome no Pix", 30),
        lista("pix_dados", "Outros dados para conferir", 5, [linha("rotulo", "Nome", 30, { opcional: false }), linha("valor", "Valor", 160, { promessa: true, opcional: false })]),
        linha("pix_aviso", "Aviso", 240, { linhas: 3, promessa: true }),
        lista("pix_fotos", "Fotos de dentro da loja", 2, [foto("foto", "Foto", [4, 5], [480, 600])]),
      ],
    },
    {
      id: "perguntas", nome: "Perguntas", podeEsconder: true,
      campos: [
        linha("perguntas_selo", "Linha de cima", 40),
        linha("perguntas_titulo", "Título", 60),
        lista("perguntas", "Perguntas", 12, [linha("pergunta", "Pergunta", 100, { opcional: false }), linha("resposta", "Resposta", 400, { linhas: 5, promessa: true, opcional: false })]),
      ],
    },
    { id: "fecho", nome: "Fecho", podeEsconder: true, campos: [linha("fecho_titulo", "Título", 60), linha("fecho_texto", "Texto", 240, { linhas: 2, promessa: true })] },
    {
      id: "rodape", nome: "Rodapé e barra do celular",
      campos: [linha("razao_social", "Razão social", 120), linha("barra_titulo", "Barra: destaque", 40), linha("barra_texto", "Barra: texto", 60), linha("barra_botao", "Barra: botão", 24)],
    },
  ],
  exemplo: EXEMPLO,
  css: CSS,
  script: `${SCRIPT_DA_SACOLA};${SCRIPT}`,
  corpo(c) {
    const todas = ofertas(c);
    const trocas = trocasDaPagina(c, todas);
    const semKits = c.escondidas.includes("kits");
    const lista = semKits ? [] : todas;
    const pagina =
      SIMBOLOS + faixa(c, trocas) + topo(c, lista, trocas) + "<main>" + fichas(c, todas, trocas) + loja(c, trocas) + prova(c, trocas) +
      duvidas(c, trocas) + como(c, trocas) + pix(c, trocas) + perguntas(c, trocas) + fecho(c, lista, trocas) + "</main>" +
      rodape(c, trocas) + barra(c, lista, trocas) + lista.map((o) => playerDaOferta(c, o)).join("") +
      playerDaLoja(c, lista.length > 0) +
      (ligado(c.conteudo, "sacola") ? gavetaDaSacola(c, { titulo: "Seu pedido" }) : "");
    const cores = [c.marca.cores.principal && "cor-p", c.marca.cores.destaque && "cor-d", (c.marca.cores.fundo || c.marca.cores.texto) && "cor-f"].filter(Boolean).join(" ");
    return cores ? `<div class="pg ${cores}">${pagina}</div>` : pagina;
  },
};
