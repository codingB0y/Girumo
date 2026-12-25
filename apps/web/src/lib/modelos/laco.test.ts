import assert from "node:assert/strict";
import { test } from "node:test";

import { modeloAtendimento } from "./atendimento";
import { esquemaDoModelo } from "./campos";
import { montarContexto } from "./contexto";
import { lerMarca } from "./marca";
import { modeloProduto } from "./produto";
import type { Conteudo, Modelo, ModoDaPagina, ProdutoNaPagina } from "./tipos";

const PREVIA = "https://loja-exemplo.com.br/previa.mp4";
const YOUTUBE = "https://youtu.be/dQw4w9WgXcQ";

const sku = (id: string, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku: id, produto: "p1", nome: `Kit Teste ${id}`, slug: "kit-teste", preco: 537, precoPromocional: null, temEstoque: true,
  fotos: [{ url: "https://loja-exemplo.com.br/1.jpg", alt: "Foto" }], categoria: null,
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: "https://loja-exemplo.com.br/inteiro.mp4", nome: null, fotos: [] }, ...o,
});

function corpo(modelo: Modelo, conteudo: Conteudo, o: { produtos?: ProdutoNaPagina[]; modo?: ModoDaPagina } = {}): string {
  return modelo.corpo(montarContexto({
    modelo, modo: o.modo ?? "publica", conteudo: { ...modelo.exemplo, ...conteudo }, marca: lerMarca({ nome: "Loja", whatsapp: "11900000001" }),
    lugar: { uso: "girumo", loja: "loja-a" }, escondidas: [], produtos: o.produtos ?? [], filho: null,
    venda: o.modo === "previa" ? null : { sacola: "girumo_sacola_aaaaaaaa", links: {} },
  }));
}
const produto = (extras: object[], o: Parameters<typeof corpo>[2] = {}) =>
  /<(button|div) class="filme"[\s\S]*?<\/\1>/.exec(corpo(modeloProduto, { extras } as unknown as Conteudo, { produtos: [sku("a")], ...o }))?.[0] ?? "";
const atendimento = (conteudo: Conteudo, modo?: ModoDaPagina) =>
  /<figure class="foto"[\s\S]*?<\/figure>/.exec(corpo(modeloAtendimento, conteudo, { modo }).split('data-parte="loja"')[1] ?? "")?.[0] ?? "";

test("produto: a prévia vai na capa, com o botão que abre o vídeo inteiro por cima", () => {
  const h = produto([{ produto: ["a"], previa: PREVIA }]);
  assert.match(h, new RegExp(`^<button class="filme" type="button" popovertarget="v-kit" data-laco="${PREVIA}"`));
  assert.match(h, /<img [\s\S]*class="play"/);
  // O arquivo só é pedido pelo script, e só na tela.
  assert.doesNotMatch(h, /<video|<source/);
});

test("produto: uma variação empresta a prévia para as outras; sem vídeo inteiro, a capa continua sem botão", () => {
  const produtos = [sku("a"), sku("b")];
  assert.match(produto([{ produto: ["b"], previa: PREVIA }], { produtos }), /data-laco=/);
  const semVideo = sku("a", { vitrine: { ...sku("a").vitrine, video: null } });
  assert.match(produto([{ produto: ["a"], previa: PREVIA }], { produtos: [semVideo] }), /^<div class="filme" data-laco=/);
});

test("sem prévia, sem foto embaixo ou na prévia do painel, não há o que passar", () => {
  const semFoto = sku("a", { fotos: [] });
  assert.doesNotMatch(produto([{ produto: ["a"] }]), /data-laco/);
  assert.doesNotMatch(produto([{ produto: ["a"], previa: PREVIA }], { produtos: [semFoto] }), /data-laco/);
  assert.doesNotMatch(produto([{ produto: ["a"], previa: PREVIA }], { modo: "previa" }), /data-laco/);
});

const FOTO = { midia: "f1", alt: "Entrada da loja" };

test("atendimento: a prévia passa sobre a foto da loja, com um botão que para; com vídeo inteiro, o botão é o dele", () => {
  const so = atendimento({ loja_foto: FOTO, loja_previa: PREVIA, loja_video: null });
  assert.match(so, new RegExp(`^<figure class="foto" data-laco="${PREVIA}"><img `));
  // Escondido até o script ligar: sem ele não há o que parar.
  assert.match(so, /<button type="button" class="ver-loja" data-pausa aria-pressed="false" aria-label="Pausar o vídeo" hidden><\/button>/);
  const osDois = atendimento({ loja_foto: FOTO, loja_previa: PREVIA, loja_video: "https://loja-exemplo.com.br/inteiro.mp4" });
  assert.match(osDois, /data-laco=[\s\S]*data-video="[^"]*inteiro\.mp4"/);
  assert.doesNotMatch(osDois, /data-pausa/);
});

test("atendimento: sem foto ou sem prévia, tudo como antes", () => {
  assert.doesNotMatch(corpo(modeloAtendimento, { loja_foto: null, loja_previa: PREVIA }), /data-laco|data-pausa/);
  assert.doesNotMatch(atendimento({ loja_foto: FOTO, loja_previa: null }), /data-laco|data-pausa/);
});

test("a prévia só aceita arquivo; o vídeo inteiro continua aceitando YouTube", () => {
  const aceita = (m: Modelo, c: object) => esquemaDoModelo(m).safeParse(c).success;
  assert.equal(aceita(modeloAtendimento, { loja_previa: PREVIA }), true);
  assert.equal(aceita(modeloAtendimento, { loja_previa: "" }), true);
  assert.equal(aceita(modeloAtendimento, { loja_previa: YOUTUBE }), false);
  assert.equal(aceita(modeloAtendimento, { loja_video: YOUTUBE }), true);
  assert.equal(aceita(modeloProduto, { extras: [{ produto: ["a"], previa: YOUTUBE }] }), false);
});
