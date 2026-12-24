import assert from "node:assert/strict";
import { test } from "node:test";

import { avisoDeFotoPequena, capaDoVideo, linkDoVideo } from "./midia";

const MINIMO = [800, 1000] as const;

test("foto do mínimo para cima não avisa, em pé ou deitada", () => {
  assert.equal(avisoDeFotoPequena({ largura: 800, altura: 1000 }, MINIMO), null);
  assert.equal(avisoDeFotoPequena({ largura: 3000, altura: 2000 }, MINIMO), null);
  assert.equal(avisoDeFotoPequena({ largura: 1200, altura: 800 }, [1200, 800]), null);
});

test("menor em qualquer um dos lados avisa com os dois tamanhos e o motivo", () => {
  // Em pé e estreita.
  const emPe = avisoDeFotoPequena({ largura: 600, altura: 1600 }, MINIMO);
  assert.match(emPe ?? "", /600 × 1600 px/);
  assert.match(emPe ?? "", /800 × 1000 px/);
  assert.match(emPe ?? "", /pode ficar borrada/);
  // Deitada e baixa.
  assert.match(avisoDeFotoPequena({ largura: 1600, altura: 900 }, MINIMO) ?? "", /1600 × 900 px/);
});

test("foto sem corte: só a largura conta", () => {
  assert.equal(avisoDeFotoPequena({ largura: 800, altura: 300 }, MINIMO, true), null);
  assert.equal(avisoDeFotoPequena({ largura: 900, altura: 4000 }, MINIMO, true), null);
  const estreita = avisoDeFotoPequena({ largura: 500, altura: 4000 }, MINIMO, true) ?? "";
  assert.match(estreita, /500 px de largura/);
  assert.match(estreita, /800 px/);
  assert.doesNotMatch(estreita, /1000/);
});

test("vídeo: o link aceito entra normalizado, o vazio apaga e o recusado não entra", () => {
  assert.equal(linkDoVideo("youtu.be/dQw4w9WgXcQ"), "https://youtu.be/dQw4w9WgXcQ");
  assert.equal(linkDoVideo("  "), "");
  assert.equal(linkDoVideo("https://loja-exemplo.com.br/video"), null);
  assert.equal(linkDoVideo("youtu.be/curto"), null);
});

test("capa do vídeo: miniatura do YouTube, caixa com nome no Vimeo e no arquivo", () => {
  const youtube = { tipo: "youtube", src: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" };
  assert.deepEqual(capaDoVideo("https://youtu.be/dQw4w9WgXcQ"), youtube);
  assert.deepEqual(capaDoVideo("https://www.youtube.com/shorts/dQw4w9WgXcQ"), youtube);
  assert.deepEqual(capaDoVideo("https://vimeo.com/123456"), { tipo: "caixa", nome: "Vídeo do Vimeo" });
  assert.deepEqual(capaDoVideo("https://loja-exemplo.com.br/a.mp4"), { tipo: "caixa", nome: "Arquivo de vídeo" });
  assert.equal(capaDoVideo(""), null);
  assert.equal(capaDoVideo("https://loja-exemplo.com.br"), null);
});
