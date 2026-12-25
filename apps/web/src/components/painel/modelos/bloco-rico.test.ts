import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { BlocoRico } from "@/lib/modelos/tipos";

import { BlocoDoTexto, type Acoes } from "./bloco-rico";
import { CampoRico } from "./campo-rico";

const noop = () => {};
const acoes: Acoes = { mudar: noop, mover: noop, tirar: noop, inserir: noop, colar: noop, aplicar: noop, recarregarProdutos: noop };
const html = (bloco: BlocoRico) =>
  renderToStaticMarkup(createElement(BlocoDoTexto, { caminho: "corpo", bloco, i: 0, total: 1, cheio: false, modeloId: "artigo", acoes }));
const AVISO = /Sem o vídeo e a capa, este bloco não aparece na página\./;

test("bloco de vídeo: link, capa, nome, linha menor e o aviso enquanto falta um dos dois", () => {
  const h = html({ tipo: "video", video: "", capa: null, titulo: "" });
  assert.match(h, /1\. Vídeo/);
  assert.match(h, /id="campo-corpo-0-video"[^>]*type="url"|type="url"[^>]*id="campo-corpo-0-video"/);
  assert.match(h, /Capa do vídeo/);
  assert.match(h, /foto em pé/);
  assert.match(h, /Nome do vídeo<\/label><input[^>]*maxLength="60"/);
  assert.match(h, /Linha menor embaixo \(opcional\)<\/label><input[^>]*maxLength="80"/);
  assert.match(h, AVISO);
});

test("com o link e a capa, o aviso some", () => {
  const pronto: BlocoRico = { tipo: "video", video: "https://youtu.be/dQw4w9WgXcQ", capa: { midia: "abc", alt: "capa" }, titulo: "Nome" };
  assert.doesNotMatch(html(pronto), AVISO);
  assert.match(html({ ...pronto, capa: null }), AVISO);
  assert.match(html({ ...pronto, video: "" }), AVISO);
});

test("campo com blocos aceitos só oferece esses, e não fala de foto", () => {
  const campo = { id: "corpo", nome: "Texto", tipo: "rico" as const, max: 6, blocos: ["paragrafo", "lista"] as const };
  const form = { conteudo: {}, modeloId: "texto", erros: new Map(), aplicar: noop, produtos: null, produtosFalharam: false, recarregarProdutos: noop };
  const h = renderToStaticMarkup(createElement(CampoRico, { campo, caminho: "corpo", valor: [], form: form as never }));
  assert.match(h, /Adicionar parágrafo/);
  assert.match(h, /Adicionar lista/);
  assert.doesNotMatch(h, /Adicionar (foto|produto|chamada|vídeo)/);
  assert.match(h, /Fotos não entram neste texto\./);
});
