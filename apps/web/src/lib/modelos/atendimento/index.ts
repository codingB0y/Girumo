/**
 * Página de atendimento (WhatsApp 1 a 1): chamada, produtos em faixas, como funciona, vídeos, prova, a loja, perguntas
 * e o chat da loja encaixado. Sem chat no ar, todo botão é um link de WhatsApp.
 */
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { botao, chatDaPagina, dadosDoVideo } from "../chat-na-pagina";
import { rodape } from "../grupo-vip";
import { CSS_DO_LACO, dadosDoLaco } from "../laco";
import { logoSobre } from "../marca";
import { ancora, imagemDaFoto, itens, parte, srcsetDaFoto, texto, textoCru } from "../partes";
import type { ContextoDaPagina, ItemDeLista, Modelo } from "../tipos";
import { valorDe } from "../campos";
import { CSS } from "./css";
import { EXEMPLO } from "./exemplo";
import { ICONES } from "./icones";
import { SCRIPT } from "./script";

const ICONES_DOS_FATOS = ["i-pin", "i-caixa", "i-nota", "i-escudo"];
const ICONES_DOS_SELOS = ["i-relogio", "i-cadeado"];
const ICONES_DAS_GARANTIAS = ["i-video", "i-escudo", "i-cadeado"];
const ALTURA_DO_CHAT = 640;

type Foto = ReturnType<ContextoDaPagina["foto"]>;

const ico = (nome: string) => `<svg class="ico" aria-hidden="true"><use href="#${nome}"/></svg>`;
const ZAP = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#wa"/></svg>';
const ZAP_NO_CIRCULO = `<span class="wa">${ZAP}</span>`;

/** As fotos vêm de uma lista (`fotos.0.foto`); o caminho é o que `c.foto` entende. */
type Lista = { item: ItemDeLista; caminho: string };
const lista = (c: ContextoDaPagina, campo: string): Lista[] => itens(c, campo).map((item, i) => ({ item, caminho: `${campo}.${i}` }));

/** Título e texto de apoio só saem se escritos: campo opcional vazio não deixa moldura. */
const h2 = (c: ContextoDaPagina, campo: string) => (textoCru(c.conteudo, campo) ? `<h2>${texto(c.conteudo, campo)}</h2>` : "");
const lead = (c: ContextoDaPagina, campo: string) => (textoCru(c.conteudo, campo) ? `<p class="lead">${texto(c.conteudo, campo)}</p>` : "");
/** Botão nunca fica sem nome. */
const rotuloDe = (c: ContextoDaPagina, campo: string, padrao: string) => texto(c.conteudo, campo) || padrao;

/** A foto do topo no computador escolhe o outro desenho: a foto cobre o topo, atrás do texto. */
function capaLarga(c: ContextoDaPagina, celular: Foto, larga: NonNullable<Foto>): string {
  // Cada tela tem o seu foco; o `<img>` é um só, então a do computador vale por uma regra de `@media`.
  const foco = larga.foco ? larga.foco.replace("f-", "fl-") : "fl-50-30";
  const img = imagemDaFoto(
    { ...(celular ?? larga), foco: [(celular ?? larga).foco, foco].filter(Boolean).join(" ") },
    { sizes: "100vw", carregamento: "prioridade", largura: 540, altura: 960 },
  );
  const srcset = srcsetDaFoto(larga.src, "(min-width:1618px) 1100px, max(68vw, 880px)");
  return `<figure class="capa"><picture><source media="(min-width:900px)"${srcset}>${img}</picture></figure>`;
}

function chamada(c: ContextoDaPagina): string {
  const larga = c.foto("foto_capa_larga");
  const capa = c.foto("foto_capa");
  const placa = texto(c.conteudo, "placa");
  // O topo é escuro com qualquer cor de marca.
  const idDoLogo = logoSobre(c.marca, "escuro");
  const logo = c.foto("logo_claro") ?? (idDoLogo ? { src: `/api/p/media/${encodeURIComponent(idDoLogo)}`, alt: c.marca.nome, foco: "" } : null);
  const marca = logo
    ? imagemDaFoto(logo, { classe: "logo", sizes: "135px", carregamento: "normal", largura: 135, altura: 60 })
    : c.marca.nome ? `<p class="marca">${escapeHtml(c.marca.nome)}</p>` : "";
  const video = dadosDoVideo(c, textoCru(c.conteudo, "video_topo"), textoCru(c.conteudo, "botao_video") || "Vídeo da loja", capa?.src ?? "");
  const duracao = texto(c.conteudo, "duracao_topo");
  const ver = video || (c.modo === "previa" && textoCru(c.conteudo, "video_topo"))
    ? `<button type="button" class="ver"${video}>${ico("i-play")}<span>${rotuloDe(c, "botao_video", "Ver o vídeo")}</span>${duracao ? `<small>${duracao}</small>` : ""}</button>`
    : "";
  const leva = texto(c.conteudo, "leva");
  const foto = larga
    ? capaLarga(c, capa, larga) + (placa ? `<p class="placa">${ico("i-pin")}${placa}</p>` : "")
    : `<figure class="hero-video">${imagemDaFoto(capa, { sizes: "(min-width:900px) 400px, 100vw", carregamento: "prioridade", largura: 540, altura: 960 })}` +
      `${placa ? `<figcaption class="placa">${ico("i-pin")}${placa}</figcaption>` : ""}</figure>`;
  return (
    foto +
    `<div class="txt">${marca}` +
    `<h1 id="at-t">${texto(c.conteudo, "titulo")} <span>${texto(c.conteudo, "titulo_destaque")}</span></h1>` +
    `<p class="lead">${texto(c.conteudo, "lead")}</p>` +
    '<div class="acoes-h">' +
    botao(c, { classe: "btn-l btn-wa" }, `${ZAP_NO_CIRCULO}<span>${texto(c.conteudo, "botao")}</span>`) +
    (leva ? `<p class="leva">${ico("i-relogio")}${leva}</p>` : "") +
    ver +
    "</div></div>"
  );
}

function kits(c: ContextoDaPagina): string {
  const grupos = lista(c, "faixas")
    .map(({ item, caminho }) => {
      const cartoes = (Array.isArray(valorDe(item, "itens")) ? (valorDe(item, "itens") as ItemDeLista[]) : [])
        .map((p, i) => {
          const nome = textoCru(p, "nome");
          const foto = imagemDaFoto(c.foto(`${caminho}.itens.${i}.foto`), { sizes: "(min-width:1000px) 260px, (min-width:700px) 33vw, 50vw", carregamento: "lazy" });
          const etiqueta = texto(p, "etiqueta");
          const resumo = texto(p, "resumo");
          return (
            `<li class="at-kit"><div class="foto">${foto}${etiqueta ? `<span class="etq">${etiqueta}</span>` : ""}</div>` +
            `<p class="nome">${texto(p, "nome")}</p>${resumo ? `<p class="idades">${resumo}</p>` : ""}` +
            botao(c, { classe: "quero", produto: nome }, `${ZAP}${rotuloDe(c, "botao_produto", "Pedir o valor")}<span class="sr"> (${escapeHtml(nome)})</span>`) +
            "</li>"
          );
        })
        .join("");
      if (!cartoes) return "";
      const resumo = texto(item, "resumo");
      return `<div class="grupo"><div class="grupo-cab"><h3>${texto(item, "nome")}</h3>${resumo ? `<p>${resumo}</p>` : ""}</div><ul class="at-kits">${cartoes}</ul></div>`;
    })
    .join("");
  if (!grupos) return "";
  return parte(c, "kits", { tag: "section", classe: "kits", id: "kits" },
    `<div class="in">${h2(c, "kits_titulo")}${lead(c, "kits_texto")}${grupos}</div>`);
}

function como(c: ContextoDaPagina): string {
  const passos = itens(c, "passos").map((p) => `<li><b>${texto(p, "titulo")}</b><p>${texto(p, "texto")}</p></li>`).join("");
  if (!passos) return "";
  const link = texto(c.conteudo, "como_botao");
  return parte(c, "como", { tag: "section", classe: "como" },
    `<div class="in">${h2(c, "como_titulo")}<ol class="rota">${passos}</ol>${link ? botao(c, { classe: "link" }, `${link}${ico("i-seta")}`) : ""}</div>`);
}

function videos(c: ContextoDaPagina): string {
  const cartoes = lista(c, "videos")
    .map(({ item, caminho }) => {
      const capa = c.foto(`${caminho}.capa`);
      const titulo = textoCru(item, "titulo");
      const dados = dadosDoVideo(c, textoCru(item, "video"), titulo, capa?.src ?? "");
      // Sem vídeo não há o que tocar; na prévia a capa fica, para a loja ver onde põe o link.
      if (!dados && c.modo !== "previa") return "";
      const duracao = texto(item, "duracao");
      const sub = texto(item, "texto");
      return (
        `<li class="vid"><button type="button" class="vid-capa"${dados}>` +
        imagemDaFoto(capa && { ...capa, alt: "" }, { sizes: "260px", carregamento: "lazy", largura: 540, altura: 960 }) +
        `<span class="play">${ico("i-play")}</span>${duracao ? `<span class="dur">${duracao}</span>` : ""}` +
        `<span class="sr">Assistir: ${texto(item, "titulo")}</span></button>` +
        `<p class="vid-t">${texto(item, "titulo")}</p>${sub ? `<p class="vid-s">${sub}</p>` : ""}</li>`
      );
    })
    .join("");
  if (!cartoes) return "";
  return parte(c, "videos", { tag: "section", classe: "videos", id: "videos" },
    `<div class="in">${h2(c, "videos_titulo")}${lead(c, "videos_texto")}</div>` +
    `<ul class="prateleira" tabindex="0" aria-label="${rotuloDe(c, "videos_titulo", "Vídeos da loja")}">${cartoes}</ul>`);
}

function prova(c: ContextoDaPagina): string {
  const mensagens = lista(c, "mensagens")
    .map(({ item, caminho }) => {
      const img = imagemDaFoto(c.foto(`${caminho}.foto`), { sizes: "(min-width:760px) 428px, 92vw", carregamento: "lazy" });
      const nome = texto(item, "nome");
      return img ? `<li>${img}${nome ? `<span>${nome}</span>` : ""}</li>` : "";
    })
    .join("");
  const envios = lista(c, "envios")
    .map(({ item, caminho }) => {
      const img = imagemDaFoto(c.foto(`${caminho}.foto`), { sizes: "(min-width:760px) 353px, 45vw", carregamento: "lazy", largura: 720, altura: 900 });
      const legenda = texto(item, "legenda");
      return img ? `<figure>${img}${legenda ? `<figcaption>${legenda}</figcaption>` : ""}</figure>` : "";
    })
    .join("");
  if (!mensagens && !envios) return "";
  const sub = texto(c.conteudo, "envios_titulo");
  return parte(c, "prova", { tag: "section", classe: "provas", id: "clientes" },
    `<div class="in">${h2(c, "prova_titulo")}${lead(c, "prova_texto")}` +
    (mensagens ? `<ul class="mural">${mensagens}</ul>` : "") +
    (envios ? `${sub ? `<h3 class="sub">${sub}</h3>` : ""}<div class="fardos">${envios}</div>` : "") +
    "</div>");
}

function aLoja(c: ContextoDaPagina): string {
  const foto = c.foto("loja_foto");
  const titulo = textoCru(c.conteudo, "loja_titulo");
  const video = dadosDoVideo(c, textoCru(c.conteudo, "loja_video"), titulo, foto?.src ?? "");
  const img = imagemDaFoto(foto, { sizes: "(min-width:800px) 440px, 92vw", carregamento: "lazy", largura: 540, altura: 960 });
  const laco = img && dadosDoLaco(c, textoCru(c.conteudo, "loja_previa"));
  const pausa = laco && '<button type="button" class="ver-loja" data-pausa aria-pressed="false" aria-label="Pausar o vídeo" hidden></button>';
  const figura = img
    ? `<figure class="foto"${laco}>${img}${video ? `<button type="button" class="ver-loja"${video}><span>${ico("i-play")}</span><span class="sr">Assistir ao vídeo da loja</span></button>` : pausa}</figure>`
    : "";
  const garantias = itens(c, "garantias")
    .map((g, i) => `<li>${ico(ICONES_DAS_GARANTIAS[i % ICONES_DAS_GARANTIAS.length])}<div><b>${texto(g, "titulo")}</b><p>${texto(g, "texto")}</p></div></li>`)
    .join("");
  const mapa = valorDe(c.conteudo, "loja_mapa") ? ancora(c, "loja_mapa", { classe: "link" }, `${ico("i-pin")}${rotuloDe(c, "botao_mapa", "Abrir no mapa")}`) : "";
  // Vídeo sem foto da loja ainda tem como ser aberto.
  const semFoto = !img && video ? `<button type="button" class="link"${video}>${ico("i-play")}Assistir ao vídeo da loja</button>` : "";
  return parte(c, "loja", { tag: "section", classe: "at-loja" },
    `<div class="in">${figura}<div><h2>${texto(c.conteudo, "loja_titulo")}</h2>` +
    `<address><b>${texto(c.conteudo, "loja_rua")}</b>${texto(c.conteudo, "loja_bairro")}</address>` +
    `${semFoto}${mapa}${garantias ? `<ul class="garante">${garantias}</ul>` : ""}</div></div>`);
}

function perguntas(c: ContextoDaPagina): string {
  const faq = itens(c, "perguntas")
    .map((p) => `<details><summary>${texto(p, "pergunta")}${ico("i-mais")}</summary><p>${texto(p, "resposta")}</p></details>`)
    .join("");
  if (!faq) return "";
  return parte(c, "perguntas", { tag: "section", classe: "duvidas" },
    `<div class="in"><h2>${texto(c.conteudo, "perguntas_titulo")}</h2><div class="faq">${faq}</div></div>`);
}

function atendimento(c: ContextoDaPagina): string {
  const chat = chatDaPagina(c);
  const selos = itens(c, "selos")
    .map((s, i) => `<li>${ico(ICONES_DOS_SELOS[i % ICONES_DOS_SELOS.length])}${texto(s, "texto")}</li>`)
    .join("");
  // Na prévia o chat não abre (a CSP do painel não deixa): fica o lugar dele.
  const bloco = c.modo === "previa"
    ? textoCru(c.conteudo, "chat") ? '<div class="chat" data-chat-aqui=""><p class="lead">O chat da loja abre aqui.</p></div>' : ""
    : chat
      ? `<div class="chat" data-girumo-chat-inline="" data-altura="${ALTURA_DO_CHAT}" data-chat="${escapeHtml(chat.id)}" data-src="${escapeHtml(chat.src)}"></div>`
      : "";
  return parte(c, "atendimento", { tag: "section", classe: "at-atende", id: "atendimento" },
    `<div class="atende-in"><h2>${texto(c.conteudo, "atende_titulo")}</h2><p class="lead">${texto(c.conteudo, "atende_texto")}</p>` +
    bloco +
    botao(c, { classe: "btn-l btn-wa reserva" }, `${ZAP_NO_CIRCULO}<span>${texto(c.conteudo, "botao")}</span>`) +
    (selos ? `<ul class="selos">${selos}</ul>` : "") +
    "</div>");
}

function barra(c: ContextoDaPagina): string {
  const rotulo = texto(c.conteudo, "barra_botao");
  const sub = texto(c.conteudo, "barra_texto");
  const b = rotulo ? botao(c, { classe: "btn-l btn-wa" }, `${ZAP_NO_CIRCULO}<span>${rotulo}</span>`) : "";
  if (!b) return "";
  const nome = escapeHtml(c.marca.nome);
  // `inert`: fora da tela, a barra também sai do teclado. O script tira quando ela aparece.
  return parte(c, "barra", { tag: "div", classe: "barra off" }, `<div class="in"><div class="pr"><b>${nome}</b>${sub ? `<small>${sub}</small>` : ""}</div>${b}</div>`)
    .replace("<div", "<div inert");
}

function visor(c: ContextoDaPagina): string {
  const botaoDoFim = botao(c, { classe: "btn-l btn-wa" }, `${ZAP_NO_CIRCULO}<span>${texto(c.conteudo, "botao")}</span>`);
  return (
    '<dialog class="player" aria-label="Vídeo da loja"><div class="player-in">' +
    `<button type="button" class="fecha" aria-label="Fechar o vídeo">${ico("i-fecha")}</button>` +
    `<div class="player-tela"><div class="player-fim" hidden><p>${texto(c.conteudo, "video_fim")}</p>${botaoDoFim}` +
    `<button type="button" class="txt-btn" data-de-novo="">${rotuloDe(c, "video_denovo", "Ver de novo")}</button></div></div>` +
    `${botaoDoFim}</div></dialog>`
  );
}

const promessa = true as const;

export const modeloAtendimento: Modelo = {
  id: "atendimento",
  versao: 1,
  nome: "Atendimento",
  descricao: "Apresenta a loja e leva a pessoa para a conversa no WhatsApp",
  funil: "x1",
  partes: [
    {
      id: "chamada",
      nome: "Chamada",
      campos: [
        { id: "foto_capa", nome: "Foto do topo", tipo: "foto", proporcao: [9, 16], minimo: [540, 960] },
        { id: "foto_capa_larga", nome: "Foto do topo no computador", ajuda: "Com ela, a foto cobre o topo inteiro, atrás do texto, no computador e no celular.", tipo: "foto", proporcao: [11, 10], minimo: [1100, 1000], opcional: true },
        { id: "logo_claro", nome: "Logo para fundo escuro", ajuda: "Sem ela, vale o logo para fundo escuro dos Dados da loja.", tipo: "foto", proporcao: [9, 4], minimo: [270, 120], opcional: true },
        { id: "placa", nome: "Placa sobre a foto", tipo: "texto", max: 40, opcional: true },
        { id: "titulo", nome: "Título", tipo: "texto", max: 60 },
        { id: "titulo_destaque", nome: "Destaque do título", tipo: "texto", max: 80, promessa },
        { id: "lead", nome: "Texto", tipo: "texto", max: 300, linhas: 4, promessa },
        { id: "botao", nome: "Texto do botão", tipo: "texto", max: 40 },
        { id: "leva", nome: "Frase abaixo do botão", tipo: "texto", max: 60, opcional: true },
        { id: "video_topo", nome: "Vídeo do topo", tipo: "video", opcional: true },
        { id: "botao_video", nome: "Texto do botão do vídeo", tipo: "texto", max: 40, opcional: true },
        { id: "duracao_topo", nome: "Duração do vídeo", tipo: "texto", max: 8, opcional: true },
      ],
    },
    {
      id: "fatos",
      nome: "Destaques",
      podeEsconder: true,
      campos: [{ id: "fatos", nome: "Destaques", tipo: "lista", min: 0, max: 4, opcional: true, item: [{ id: "texto", nome: "Destaque", tipo: "texto", max: 80, promessa }] }],
    },
    {
      id: "kits",
      nome: "Produtos",
      podeEsconder: true,
      campos: [
        { id: "kits_titulo", nome: "Título", tipo: "texto", max: 60, opcional: true },
        { id: "kits_texto", nome: "Texto", tipo: "texto", max: 300, linhas: 3, opcional: true },
        { id: "botao_produto", nome: "Texto do botão do produto", tipo: "texto", max: 30, opcional: true },
        {
          id: "faixas", nome: "Faixas", tipo: "lista", min: 0, max: 3, opcional: true,
          item: [
            { id: "nome", nome: "Nome da faixa", tipo: "texto", max: 60 },
            { id: "resumo", nome: "Resumo", tipo: "texto", max: 160, opcional: true },
            {
              id: "itens", nome: "Produtos", tipo: "lista", min: 1, max: 12,
              item: [
                { id: "foto", nome: "Foto", tipo: "foto", proporcao: [4, 5], minimo: [480, 600] },
                { id: "nome", nome: "Nome", tipo: "texto", max: 60 },
                { id: "resumo", nome: "Resumo", tipo: "texto", max: 60, opcional: true },
                { id: "etiqueta", nome: "Etiqueta sobre a foto", tipo: "texto", max: 30, opcional: true, promessa },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "como",
      nome: "Como funciona",
      podeEsconder: true,
      campos: [
        { id: "como_titulo", nome: "Título", tipo: "texto", max: 60, opcional: true },
        {
          id: "passos", nome: "Passos", tipo: "lista", min: 3, max: 5, opcional: true,
          item: [{ id: "titulo", nome: "Passo", tipo: "texto", max: 60 }, { id: "texto", nome: "Explicação", tipo: "texto", max: 200, linhas: 2, promessa }],
        },
        { id: "como_botao", nome: "Texto do link", tipo: "texto", max: 40, opcional: true },
      ],
    },
    {
      id: "videos",
      nome: "Vídeos da loja",
      podeEsconder: true,
      campos: [
        { id: "videos_titulo", nome: "Título", tipo: "texto", max: 60, opcional: true },
        { id: "videos_texto", nome: "Texto", tipo: "texto", max: 160, opcional: true },
        {
          id: "videos", nome: "Vídeos", tipo: "lista", min: 0, max: 6, opcional: true,
          item: [
            { id: "video", nome: "Link do vídeo", tipo: "video" },
            { id: "capa", nome: "Capa", tipo: "foto", proporcao: [9, 16], minimo: [540, 960] },
            { id: "titulo", nome: "Título", tipo: "texto", max: 60 },
            { id: "texto", nome: "Legenda", tipo: "texto", max: 120, opcional: true },
            { id: "duracao", nome: "Duração", tipo: "texto", max: 8, opcional: true },
          ],
        },
      ],
    },
    {
      id: "prova",
      nome: "Prova",
      podeEsconder: true,
      campos: [
        { id: "prova_titulo", nome: "Título", tipo: "texto", max: 60, opcional: true },
        { id: "prova_texto", nome: "Texto", tipo: "texto", max: 200, linhas: 3, opcional: true },
        {
          id: "mensagens", nome: "Mensagens de clientes", tipo: "lista", min: 0, max: 12, opcional: true,
          item: [
            { id: "foto", nome: "Print", ajuda: "Na descrição, escreva o que a mensagem diz.", tipo: "foto", proporcao: [3, 1], minimo: [480, 100] },
            { id: "nome", nome: "Nome", tipo: "texto", max: 40, opcional: true },
          ],
        },
        { id: "envios_titulo", nome: "Título das fotos", tipo: "texto", max: 60, opcional: true },
        {
          id: "envios", nome: "Fotos com legenda", tipo: "lista", min: 0, max: 4, opcional: true,
          item: [
            { id: "foto", nome: "Foto", tipo: "foto", proporcao: [4, 5], minimo: [480, 600] },
            { id: "legenda", nome: "Legenda", tipo: "texto", max: 60, opcional: true },
          ],
        },
      ],
    },
    {
      id: "loja",
      nome: "A loja",
      podeEsconder: true,
      campos: [
        { id: "loja_foto", nome: "Foto da loja", tipo: "foto", proporcao: [9, 16], minimo: [540, 960], opcional: true },
        { id: "loja_previa", nome: "Prévia sem som", tipo: "video", so: "arquivo", opcional: true, ajuda: "Arquivo .mp4 ou .webm de poucos segundos. Passa sozinho sobre a foto da loja, sem som." },
        { id: "loja_video", nome: "Vídeo da loja", tipo: "video", opcional: true },
        { id: "loja_titulo", nome: "Título", tipo: "texto", max: 60 },
        { id: "loja_rua", nome: "Rua e número", tipo: "texto", max: 120 },
        { id: "loja_bairro", nome: "Bairro e cidade", tipo: "texto", max: 160 },
        { id: "loja_mapa", nome: "Link do mapa", tipo: "link", opcional: true },
        { id: "botao_mapa", nome: "Texto do link do mapa", tipo: "texto", max: 30, opcional: true },
        {
          id: "garantias", nome: "Garantias", tipo: "lista", min: 0, max: 3, opcional: true,
          item: [{ id: "titulo", nome: "Título", tipo: "texto", max: 60 }, { id: "texto", nome: "Texto", tipo: "texto", max: 200, linhas: 2, promessa }],
        },
      ],
    },
    {
      id: "perguntas",
      nome: "Perguntas",
      podeEsconder: true,
      campos: [
        { id: "perguntas_titulo", nome: "Título", tipo: "texto", max: 60, opcional: true },
        {
          id: "perguntas", nome: "Perguntas", tipo: "lista", min: 3, max: 10, opcional: true,
          item: [{ id: "pergunta", nome: "Pergunta", tipo: "texto", max: 120 }, { id: "resposta", nome: "Resposta", tipo: "texto", max: 500, linhas: 4, promessa }],
        },
      ],
    },
    {
      id: "atendimento",
      nome: "Atendimento",
      campos: [
        { id: "atende_titulo", nome: "Título", tipo: "texto", max: 60 },
        { id: "atende_texto", nome: "Texto", tipo: "texto", max: 200, linhas: 3 },
        { id: "chat", nome: "Chat da loja", ajuda: "Sem chat, os botões abrem o WhatsApp.", tipo: "chat", opcional: true },
        { id: "selos", nome: "Selos", tipo: "lista", min: 0, max: 2, opcional: true, item: [{ id: "texto", nome: "Selo", tipo: "texto", max: 60, promessa }] },
        { id: "mensagem", nome: "Mensagem que vai pronta no WhatsApp", tipo: "texto", max: 200 },
        { id: "mensagem_produto", nome: "Complemento quando é sobre um produto", ajuda: "{produto} vira o nome dele.", tipo: "texto", max: 100, opcional: true },
        { id: "video_fim", nome: "Frase no fim do vídeo", tipo: "texto", max: 120, opcional: true },
        { id: "video_denovo", nome: "Botão para repetir o vídeo", tipo: "texto", max: 30, opcional: true },
      ],
    },
    {
      id: "barra",
      nome: "Barra do celular",
      podeEsconder: true,
      campos: [
        { id: "barra_texto", nome: "Linha abaixo do nome", tipo: "texto", max: 40, opcional: true },
        { id: "barra_botao", nome: "Texto do botão", tipo: "texto", max: 30, opcional: true },
      ],
    },
    { id: "rodape", nome: "Rodapé", campos: [{ id: "razao_social", nome: "Razão social", tipo: "texto", max: 120, opcional: true }] },
  ],
  exemplo: EXEMPLO,
  css: CSS + CSS_DO_LACO,
  script: SCRIPT,
  corpo(c) {
    const fatos = itens(c, "fatos")
      .map((f, i) => `<li>${ico(ICONES_DOS_FATOS[i % ICONES_DOS_FATOS.length])}${texto(f, "texto")}</li>`)
      .join("");
    return (
      ICONES +
      '<div class="at k"><main>' +
      parte(c, "chamada", { tag: "section", classe: c.foto("foto_capa_larga") ? "at-hero" : "at-hero at-hero-v" }, chamada(c)) +
      (fatos ? parte(c, "fatos", { tag: "ul", classe: "at-fatos" }, fatos) : "") +
      kits(c) +
      como(c) +
      videos(c) +
      prova(c) +
      aLoja(c) +
      perguntas(c) +
      atendimento(c) +
      "</main>" +
      parte(c, "rodape", { tag: "footer" }, rodape(c)) +
      barra(c) +
      visor(c) +
      "</div>"
    );
  },
};
