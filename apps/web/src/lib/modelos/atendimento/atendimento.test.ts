import assert from "node:assert/strict";
import { test } from "node:test";

import { getPublicSiteUrl } from "@/lib/brand";

import { chatsDoModelo, pendencias } from "../campos";
import type { Lugar } from "../caminho";
import { montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import { renderPagina } from "../render";
import type { Conteudo } from "../tipos";
import { modeloAtendimento } from "./index";

const CHAT = "gw_abcdefgh23456789";
const MARCA = { nome: "Loja Exemplo", whatsapp: "11900000001" };

function html(
  conteudo: Conteudo,
  o: { modo?: "publica" | "previa"; chats?: string[]; lugar?: Lugar; marca?: object; escondidas?: string[] } = {},
): string {
  const modo = o.modo ?? "publica";
  const contexto = montarContexto({
    modelo: modeloAtendimento, modo, conteudo, marca: lerMarca(o.marca ?? MARCA),
    lugar: o.lugar ?? { uso: "girumo", loja: "loja-exemplo" }, escondidas: o.escondidas ?? [], chats: o.chats,
  });
  return renderPagina(
    { modelo: modeloAtendimento, contexto, medidor: null, rastreio: { pixel: null, ga4: null },
      busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null } },
    { modo, nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
}
/** Só o corpo desenhado: o CSS e o script citam os mesmos nomes. */
const corpo = (h: string) => h.replace(/<(style|script)\b[\s\S]*?<\/\1>/g, "");

const BASE = modeloAtendimento.exemplo;
const comVideo: Conteudo = {
  ...BASE,
  video_topo: "https://loja-exemplo.com.br/a.mp4",
  videos: [{ video: "https://youtu.be/dQw4w9WgXcQ", capa: { midia: "m1", alt: "" }, titulo: "A loja", texto: "Kits", duracao: "0:30" }],
};

test("sem chat, todo botão é um link de WhatsApp de verdade, com o produto na mensagem", () => {
  const h = corpo(html(BASE));
  assert.doesNotMatch(h, /data-girumo-chat/);
  const destinos = [...h.matchAll(/<a[^>]* href="(https:\/\/wa\.me\/5511900000001[^"]*)"/g)].map((m) => decodeURIComponent(m[1]));
  assert.ok(destinos.length > 6, `só ${destinos.length} botões`);
  assert.ok(destinos.some((d) => d.includes("Vim pela página da Loja Exemplo.") && d.includes("Quero saber do Kit Começo.")));
});

test("com o chat no ar, o bloco é encaixado e os botões abrem o chat com o produto como assunto", () => {
  const h = corpo(html({ ...BASE, chat: CHAT }, { chats: [CHAT] }));
  assert.match(h, new RegExp(`data-girumo-chat-inline="" data-altura="\\d+" data-chat="${CHAT}" data-src="/chat/w\\.js"`));
  assert.match(h, /data-girumo-chat-abrir="" data-girumo-chat-contexto="Kit Começo"/);
  // O botão de reserva continua no HTML, para quando o chat não abrir.
  assert.match(h, /<a class="[^"]*reserva[^"]*" href="https:\/\/wa\.me\//);
});

test("no domínio de links, o carregador vem do www da Girumo", () => {
  const h = corpo(html({ ...BASE, chat: CHAT }, { chats: [CHAT], lugar: { uso: "links", loja: "loja-exemplo" } }));
  assert.match(h, new RegExp(`data-src="${getPublicSiteUrl()}/chat/w\\.js"`));
});

test("chat fora do ar, de outra loja ou inventado não vira bloco nem atributo", () => {
  for (const chats of [undefined, [], ["gw_zzzzzzzz23456789"]]) {
    const h = corpo(html({ ...BASE, chat: CHAT }, { chats }));
    assert.doesNotMatch(h, /data-girumo-chat|gw_abcdefgh/);
    assert.match(h, /href="https:\/\/wa\.me\//);
  }
});

test("sem chat e sem WhatsApp na loja, os botões somem", () => {
  const h = corpo(html(BASE, { marca: { nome: "Loja Exemplo" } }));
  assert.doesNotMatch(h, /wa\.me|data-girumo-chat/);
});

test("bloco vazio some inteiro: vídeos, prova, mapa e perguntas", () => {
  const h = corpo(html({ ...BASE, videos: [], mensagens: [], envios: [], loja_mapa: null, perguntas: [] }));
  for (const id of ["videos", "prova", "perguntas"]) assert.doesNotMatch(h, new RegExp(`data-parte="${id}"`), id);
  assert.doesNotMatch(h, /Abrir no mapa/);
});

test("o vídeo só é pedido no toque: no HTML há capa e endereço em data-*, nunca <video> nem <iframe>", () => {
  const h = corpo(html(comVideo, { chats: [] }));
  assert.match(h, /data-video="https:\/\/loja-exemplo\.com\.br\/a\.mp4" data-tipo="arquivo"/);
  assert.match(h, /data-video="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ[^"]*" data-tipo="player"/);
  assert.doesNotMatch(h, /<video|<iframe/);
});

test("vídeo sem link não vai ao ar; na prévia a capa fica para a loja ver", () => {
  assert.doesNotMatch(corpo(html(BASE)), /data-parte="videos"|data-video=/);
  const previa = corpo(html(BASE, { modo: "previa" }));
  assert.match(previa, /data-parte="videos"/);
  assert.doesNotMatch(previa, /data-video=|<a [^>]*href=/);
});

test("o mapa é um link, e só quando há endereço dele", () => {
  const h = corpo(html({ ...BASE, loja_mapa: { tipo: "url", url: "https://maps.google.com/?q=x" } }));
  assert.match(h, /<a class="link" href="https:\/\/maps\.google\.com\/\?q=x" rel="noopener">/);
});

test("foto abaixo da dobra é preguiçosa; só a do topo tem prioridade", () => {
  const h = corpo(html({ ...comVideo, foto_capa: { midia: "c1", alt: "a" } }));
  const imagens = [...h.matchAll(/<img [^>]*>/g)].map((m) => m[0]);
  assert.equal(imagens.filter((i) => i.includes('fetchpriority="high"')).length, 1);
  assert.ok(imagens.slice(1).every((i) => i.includes('loading="lazy"') || i.includes('class="logo"')));
});

test("chatsDoModelo acha o chat escolhido no conteúdo, e nada quando não há", () => {
  assert.deepEqual(chatsDoModelo(modeloAtendimento, { chat: CHAT }), [CHAT]);
  assert.deepEqual(chatsDoModelo(modeloAtendimento, { chat: "torto" }), []);
  assert.deepEqual(chatsDoModelo(modeloAtendimento, {}), []);
});

test("o exemplo não publica: pede foto de verdade e a confirmação das promessas, e o chat é opcional", () => {
  const faltas = pendencias(modeloAtendimento, BASE, []);
  assert.ok(faltas.some((f) => f.motivo === "exemplo"));
  assert.ok(faltas.some((f) => f.motivo === "promessa"));
  assert.ok(!faltas.some((f) => f.campo === "chat"));
});

test("texto opcional vazio não deixa título vazio nem botão sem nome; vídeo da loja sem foto ainda abre", () => {
  const vazio: Conteudo = {
    ...comVideo, kits_titulo: "", kits_texto: "", videos_titulo: "", videos_texto: "", botao_video: "",
    loja_foto: null, loja_video: "https://loja-exemplo.com.br/loja.mp4",
  };
  const h = corpo(html(vazio));
  assert.doesNotMatch(h, /<h2><\/h2>|<p class="lead"><\/p>|aria-label=""|<span><\/span>/);
  assert.match(h, /data-video="https:\/\/loja-exemplo\.com\.br\/loja\.mp4"[^>]*>(?:<svg[\s\S]*?<\/svg>)Assistir ao vídeo da loja/);
});
