import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import { renderPagina } from "../render";
import { problemasDoHtml } from "../teste/conferir";
import type { BlocoRico } from "../tipos";
import { modeloArtigo } from "./artigo";
import { blocosDoArtigo } from "./blocos";
import { CSS } from "./css";

type Video = Extract<BlocoRico, { tipo: "video" }>;
const video = (o: Partial<Video> = {}): Video => ({
  tipo: "video", video: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", capa: { midia: "abc", alt: "Pessoa mostrando peças" },
  titulo: "Como separar o pedido", texto: "1 minuto", ...o,
});
function contexto(corpo: BlocoRico[], modo: "publica" | "previa" = "publica") {
  return montarContexto({
    modelo: modeloArtigo, modo, conteudo: { titulo: "Meu artigo", texto: "Resumo", corpo },
    marca: lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001" }), lugar: { uso: "principal", loja: "loja-exemplo" },
    escondidas: [], caminho: "/blog/atual", mapa: { paginas: { "/": "no_ar", "/blog": "no_ar" }, redirecionamentos: {} },
    moldura: { conteudo: modeloArtigo.moldura!.exemplo, escondidas: [] },
  });
}
const desenhar = (b: BlocoRico, modo: "publica" | "previa" = "publica") => blocosDoArtigo(contexto([b], modo), [b]).html;

test("vídeo na página: a capa é um link para o vídeo, sem nada do vídeo antes do toque", () => {
  const html = desenhar(video());
  assert.match(html, /^<div class="video-bloco rv deitado"><a class="video-toque" href="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ" target="_blank" rel="noopener"/);
  assert.match(html, / data-video="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?rel=0" data-tipo="player" data-titulo="Como separar o pedido"/);
  assert.match(html, / aria-label="Assistir ao vídeo: Como separar o pedido"><img [^>]*loading="lazy"/);
  assert.match(html, /<span class="video-texto"><i aria-hidden="true">▶<\/i><b>Como separar o pedido<\/b><small>1 minuto<\/small><\/span><\/a><\/div>$/);
  assert.doesNotMatch(html, /<(iframe|video|link)\b|ytimg| style=| on\w+=/);
});

test("arquivo e Shorts ficam em pé; Vimeo, deitado", () => {
  const arquivo = desenhar(video({ video: "https://loja-exemplo.com.br/a.mp4", texto: undefined }));
  assert.match(arquivo, /^<div class="video-bloco rv">.* data-tipo="arquivo"/);
  assert.doesNotMatch(arquivo, /<small>/);
  assert.match(desenhar(video({ video: "https://www.youtube.com/shorts/dQw4w9WgXcQ" })), /^<div class="video-bloco rv">/);
  assert.match(desenhar(video({ video: "https://vimeo.com/76979871" })), /^<div class="video-bloco rv deitado">/);
});

test("na prévia, o mesmo desenho sem link nem vídeo", () => {
  const html = desenhar(video(), "previa");
  assert.match(html, /<a class="video-toque" aria-label="Assistir ao vídeo: Como separar o pedido"><img /);
  assert.doesNotMatch(html, /href=|data-video|data-tipo|youtube/);
});

test("sem vídeo aceito ou sem capa que dê para mostrar, o bloco não aparece, nem na prévia", () => {
  for (const b of [video({ video: "" }), video({ video: "https://loja-exemplo.com.br/pagina" }), video({ capa: null })]) {
    assert.equal(desenhar(b), "");
    assert.equal(desenhar(b, "previa"), "");
  }
  // Foto de exemplo só existe na prévia.
  assert.equal(desenhar(video({ capa: { exemplo: "capa.svg" } })), "");
});

test("o texto da loja sai escapado e a página inteira passa na conferência", () => {
  const c = contexto([video({ titulo: '"><script>x</script>', texto: "<b>" })]);
  const html = renderPagina(
    { modelo: modeloArtigo, contexto: c, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
  assert.match(html, /<b>&quot;&gt;&lt;script&gt;x&lt;\/script&gt;<\/b><small>&lt;b&gt;<\/small>/);
  assert.deepEqual(problemasDoHtml(html), []);
});

test("o quadro tem tamanho e foco próprios, e a capa some depois do toque", () => {
  assert.match(CSS, /\.video-bloco\{[^}]*width:min\(100%,380px\)[^}]*aspect-ratio:9\/16/);
  assert.match(CSS, /\.video-bloco\.deitado\{width:100%;aspect-ratio:16\/9\}/);
  assert.match(CSS, /\.video-toque:focus-visible\{[^}]*outline-offset:-/);
  assert.match(CSS, /\.video-bloco\.tocando \.video-toque\{opacity:0;visibility:hidden;pointer-events:none\}/);
});

test("a letra da capa é da capa: o peso dos links do artigo não entra nela", () => {
  assert.match(CSS, /\.artigo a\{[^}]*font-weight:600/);
  assert.match(CSS, /\.video-texto\{[^}]*font-weight:400/);
  assert.match(CSS, /\.video-texto b\{[^}]*font-weight:800/);
  assert.doesNotMatch(CSS, /\.video-texto (?:i|small)\{[^}]*font-weight/);
});

test("o véu cobre a capa inteira com a cor da loja", () => {
  assert.match(CSS, /\.video-texto\{position:absolute;inset:0;[^}]*color-mix\(in srgb,var\(--marca-principal\) 70%,transparent\)/);
});
