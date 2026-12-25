/** Página de entrada no grupo VIP: faixa, chamada com a caixa de fotos, formulário e rodapé. */
import { urlDaImagem } from "@/lib/bio/render/partes";
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { dddDaLoja, enderecoEmUmaLinha, logoSobre } from "../marca";
import { destinoDoLink, imagemDaFoto, itens, parte, texto, textoCru } from "../partes";
import type { Conteudo, ContextoDaPagina, Modelo } from "../tipos";
import { CSS } from "./css";
import { SCRIPT } from "./script";

const SIMBOLOS =
  '<svg width="0" height="0" class="defs" aria-hidden="true"><defs>' +
  '<symbol id="estrela" viewBox="0 0 24 24"><path fill="currentColor" d="M12 0 L14.6 9.4 L24 12 L14.6 14.6 L12 24 L9.4 14.6 L0 12 L9.4 9.4 Z"/></symbol>' +
  '<symbol id="ok" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="var(--marca-destaque)"/><path d="M7 12.5l3.2 3.1L17 8.8" fill="none" stroke="var(--marca-sobre-destaque)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></symbol>' +
  "</defs></svg>";

const ICONE_DO_WHATSAPP =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>';

const EXEMPLO: Conteudo = {
  faixa: "Entre no nosso grupo VIP de moda infantil. É gratuito!",
  titulo: "Tenha acesso antes de todo mundo aos",
  titulo_destaque: "kits de roupa infantil direto da fábrica!",
  texto:
    "Entre no grupo VIP de revendedoras da {loja}: kits do RN aos 14 anos, com preço de atacado. As novidades, as reposições e as ofertas de lançamento chegam lá primeiro.",
  beneficios: [
    { texto: "Kit novo e reposição avisados primeiro no grupo" },
    { texto: "As condições do lançamento saem primeiro no grupo" },
    { texto: "Pedido combinado direto pelo WhatsApp" },
  ],
  peca_1: { exemplo: "peca-1.svg", alt: "Camiseta infantil" },
  peca_2: { exemplo: "peca-2.svg", alt: "Vestido infantil" },
  peca_3: { exemplo: "peca-3.svg", alt: "Short infantil" },
  foto_loja: { exemplo: "loja.svg", alt: "Dentro da loja, com as araras cheias de roupa" },
  legenda_loja: "A {loja} por dentro",
  foto_fundo: { exemplo: "fundo.svg", alt: "Araras de roupa" },
  placeholder: "Digite seu WhatsApp com DDD",
  botao: "Entrar no grupo VIP",
  botao_longo: "do WhatsApp",
  aviso: "Seu número é usado pra te colocar no grupo e te avisar das novidades da {loja}. Você sai quando quiser.",
};

/** `00000000000191` → `00.000.000/0001-91`. */
function cnpjFormatado(cnpj: string): string {
  return cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5");
}

/** As políticas da loja em `<a>`; só a de privacidade, se houver uma com esse nome. */
function linksDasPoliticas(c: ContextoDaPagina, soPrivacidade: boolean): string {
  const todas = c.marca.politicas;
  const privacidade = todas.filter((p) => /privacidade/i.test(p.nome));
  const escolhidas = soPrivacidade ? (privacidade.length ? privacidade : todas).slice(0, 1) : todas;
  return escolhidas
    .map((p) => {
      const href = p.url.startsWith("/") ? destinoDoLink(c, { tipo: "pagina", caminho: p.url }) : p.url;
      return c.modo === "previa" || !href ? `<a>${escapeHtml(p.nome)}</a>` : `<a href="${escapeHtml(href)}">${escapeHtml(p.nome)}</a>`;
    })
    .join(" · ");
}

function caixa(c: ContextoDaPagina): string {
  const peca = (n: number) =>
    imagemDaFoto(c.foto(`peca_${n}`) && { ...c.foto(`peca_${n}`)!, alt: "" }, { classe: `roupa r${n}`, sizes: "112px", carregamento: "normal", largura: 320, altura: 320 });
  // O selo tem a cor de fundo da loja, não a principal do topo.
  const idDoLogo = logoSobre(c.marca, "claro");
  const logo = idDoLogo ? urlDaImagem(idDoLogo, 384) : null;
  const selo = logo
    ? `<img src="${escapeHtml(logo)}" width="364" height="166" alt="">`
    : c.marca.nome ? `<b>${escapeHtml(c.marca.nome)}</b>` : "";
  return (
    '<div class="scene float" aria-hidden="true"><div class="cube">' +
    '<div class="face back"></div><div class="face inner-right"></div><div class="face floor"></div>' +
    `<div class="contents">${peca(1)}${peca(2)}${peca(3)}</div>` +
    '<div class="face left"><i class="dot d1"></i><i class="dot d2"></i></div>' +
    `<div class="face front"><span class="glint"></span><i class="dot d3"></i>${selo ? `<span class="badge">${selo}</span>` : ""}</div>` +
    '</div><span class="ring"></span><svg class="spark"><use href="#estrela"/></svg></div>'
  );
}

function formulario(c: ContextoDaPagina): string {
  const longo = textoCru(c.conteudo, "botao_longo");
  const politica = linksDasPoliticas(c, true);
  return (
    '<label class="sr" for="wpp">Seu WhatsApp com DDD</label>' +
    `<input class="field" id="wpp" name="whatsapp" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="24" placeholder="${texto(c.conteudo, "placeholder")}" aria-describedby="wpp-msg wpp-fine" data-ddd="${dddDaLoja(c.marca)}" required>` +
    '<input type="hidden" name="event_id" id="event-id"><input type="hidden" name="page_url" id="page-url"><input type="hidden" name="referrer" id="referrer">' +
    '<div class="sr" aria-hidden="true"><label for="site">Não preencha este campo</label><input id="site" name="site" type="text" tabindex="-1" autocomplete="off"></div>' +
    '<p class="msg" id="wpp-msg" aria-live="polite"></p>' +
    `<button class="btn" id="btn" type="submit">${ICONE_DO_WHATSAPP}<span class="label">${texto(c.conteudo, "botao")}${longo ? `<span class="long"> ${escapeHtml(longo)}</span>` : ""}</span></button>` +
    `<p class="fine" id="wpp-fine">${texto(c.conteudo, "aviso")}${politica ? ` ${politica}.` : ""}</p>`
  );
}

export function rodape(c: ContextoDaPagina): string {
  const razao = textoCru(c.conteudo, "razao_social") || c.marca.nome;
  const linhas = [
    [razao ? `<b>${escapeHtml(razao)}</b>` : "", c.marca.cnpj ? `CNPJ ${cnpjFormatado(c.marca.cnpj)}` : ""].filter(Boolean).join(" · "),
    escapeHtml(enderecoEmUmaLinha(c.marca)),
    linksDasPoliticas(c, false),
  ];
  return `<div class="in">${linhas.filter(Boolean).map((l) => `<p>${l}</p>`).join("")}</div>`;
}

export const modeloGrupoVip: Modelo = {
  id: "grupo-vip",
  versao: 1,
  nome: "Grupo VIP",
  descricao: "Uma página curta que leva a pessoa para o grupo do WhatsApp",
  funil: "vip",
  partes: [
    { id: "topo", nome: "Faixa do topo", podeEsconder: true, campos: [{ id: "faixa", nome: "Texto da faixa", tipo: "texto", max: 90 }] },
    {
      id: "chamada",
      nome: "Chamada",
      campos: [
        { id: "titulo", nome: "Título", tipo: "texto", max: 80 },
        { id: "titulo_destaque", nome: "Destaque do título", tipo: "texto", max: 80, promessa: true },
        { id: "texto", nome: "Texto", tipo: "texto", max: 300, linhas: 4, promessa: true },
      ],
    },
    {
      id: "beneficios",
      nome: "Benefícios",
      podeEsconder: true,
      campos: [
        {
          id: "beneficios", nome: "Benefícios", tipo: "lista", min: 1, max: 4,
          item: [{ id: "texto", nome: "Benefício", tipo: "texto", max: 80, promessa: true }],
        },
      ],
    },
    {
      id: "fotos",
      nome: "Fotos",
      campos: [
        { id: "peca_1", nome: "Peça 1", tipo: "foto", proporcao: [1, 1], minimo: [320, 320] },
        { id: "peca_2", nome: "Peça 2", tipo: "foto", proporcao: [1, 1], minimo: [320, 320] },
        { id: "peca_3", nome: "Peça 3", tipo: "foto", proporcao: [1, 1], minimo: [320, 320] },
        { id: "foto_loja", nome: "Foto da loja", tipo: "foto", proporcao: [3, 2], minimo: [800, 533], opcional: true },
        { id: "legenda_loja", nome: "Legenda da foto da loja", tipo: "texto", max: 80, opcional: true },
        { id: "foto_fundo", nome: "Foto de fundo", ajuda: "Fica atrás do formulário, escurecida.", tipo: "foto", proporcao: [9, 22], minimo: [486, 1176], opcional: true },
      ],
    },
    {
      id: "formulario",
      nome: "Formulário",
      campos: [
        { id: "campanha", nome: "Campanha do grupo", tipo: "campanha" },
        { id: "placeholder", nome: "Texto dentro do campo", tipo: "texto", max: 40 },
        { id: "botao", nome: "Texto do botão", tipo: "texto", max: 30 },
        { id: "botao_longo", nome: "Complemento do botão em telas largas", tipo: "texto", max: 30, opcional: true },
        { id: "aviso", nome: "Aviso sobre o número", tipo: "texto", max: 300, linhas: 3 },
      ],
    },
    {
      id: "como-funciona",
      nome: "Como funciona",
      podeEsconder: true,
      campos: [
        { id: "como_titulo", nome: "Título", tipo: "texto", max: 60, opcional: true },
        {
          id: "passos", nome: "Passos", tipo: "lista", min: 0, max: 4, opcional: true,
          item: [{ id: "texto", nome: "Passo", tipo: "texto", max: 120 }],
        },
      ],
    },
    { id: "rodape", nome: "Rodapé", campos: [{ id: "razao_social", nome: "Razão social", tipo: "texto", max: 120, opcional: true }] },
  ],
  exemplo: EXEMPLO,
  css: CSS,
  script: SCRIPT,
  corpo(c) {
    const chamada =
      `<h1><span>${texto(c.conteudo, "titulo")}</span> <b>${texto(c.conteudo, "titulo_destaque")}</b></h1>` +
      `<p class="txt">${texto(c.conteudo, "texto")}</p>`;
    const beneficios = itens(c, "beneficios")
      .map((i) => `<li><svg aria-hidden="true"><use href="#ok"/></svg><span>${texto(i, "texto")}</span></li>`)
      .join("");
    const fotoDaLoja = imagemDaFoto(c.foto("foto_loja"), { sizes: "(min-width:900px) 450px, 92vw", carregamento: "lazy", largura: 800, altura: 533 });
    const legenda = texto(c.conteudo, "legenda_loja");
    const loja = fotoDaLoja
      ? parte(c, "fotos", { tag: "figure", classe: "loja" }, `${fotoDaLoja}${legenda ? `<figcaption>${legenda}</figcaption>` : ""}`)
      : "";
    const fundo = c.foto("foto_fundo");
    const passos = itens(c, "passos");
    const titulo = texto(c.conteudo, "como_titulo");
    const como = passos.length
      ? parte(c, "como-funciona", { tag: "section", classe: "como" },
          `<div class="in">${titulo ? `<h2>${titulo}</h2>` : ""}<ol>${passos.map((p) => `<li>${texto(p, "texto")}</li>`).join("")}</ol></div>`)
      : "";
    return (
      SIMBOLOS +
      parte(c, "topo", { tag: "a", classe: "topo" }, `<span>${texto(c.conteudo, "faixa")}</span>`).replace("<a", '<a href="#grupo"') +
      `<header class="hero"><div class="in grid">${parte(c, "fotos", { tag: "div", classe: "boxwrap" }, caixa(c))}${parte(c, "chamada", { tag: "div", classe: "copy" }, chamada)}</div></header>` +
      '<section class="band" id="grupo" aria-label="Entrar no grupo VIP">' +
      (fundo ? imagemDaFoto({ ...fundo, alt: "" }, { classe: "fundo", sizes: "100vw", carregamento: "lazy" }) : "") +
      '<div class="in">' +
      parte(c, "formulario", { tag: "form", classe: "form", id: "form-vip" }, formulario(c))
        .replace("<form", '<form action="/api/p/site/cadastro" method="post" novalidate') +
      `<div class="lado">${beneficios ? parte(c, "beneficios", { tag: "ul", classe: "perks" }, beneficios) : ""}${loja}</div>` +
      "</div></section>" +
      como +
      parte(c, "rodape", { tag: "footer" }, rodape(c))
    );
  },
};
