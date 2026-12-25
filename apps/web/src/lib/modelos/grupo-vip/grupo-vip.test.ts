import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

import { pendencias } from "../campos";
import { montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import { modeloPronto } from "../registro";
import { renderPagina } from "../render";
import { problemasDoHtml, problemasDoModelo } from "../teste/conferir";
import type { Conteudo, ModoDaPagina } from "../tipos";
import { modeloGrupoVip as M } from "./index";

const NONCE = "bm9uY2UtZG8tdGVzdGUtMTIz";
const CAMPANHA = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";
const MARCA = lerMarca({
  nome: "Loja Exemplo", cnpj: "00.000.000/0001-91", endereco: "Rua Exemplo, 1", logo: "logo",
  politicas: [{ nome: "Política de privacidade", url: "/privacidade" }],
});
const midia = (id: string) => ({ midia: id, alt: id });
const PRONTO: Conteudo = {
  ...M.exemplo, campanha: CAMPANHA,
  peca_1: midia("p1"), peca_2: midia("p2"), peca_3: midia("p3"), foto_loja: midia("loja"), foto_fundo: midia("fundo"),
};

function pagina(conteudo: Conteudo = PRONTO, o: { modo?: ModoDaPagina; marca?: typeof MARCA; escondidas?: string[] } = {}): string {
  const modo = o.modo ?? "publica";
  const contexto = montarContexto({
    modelo: M, modo, conteudo, marca: o.marca ?? MARCA, lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: o.escondidas ?? [],
  });
  return renderPagina(
    { modelo: M, contexto, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo, nonce: NONCE },
  );
}

test("cadastro certo, registrado, e o HTML passa na CSP", () => {
  assert.deepEqual(problemasDoModelo(M), []);
  assert.equal(modeloPronto("grupo-vip")?.modelo, M);
  assert.equal(M.funil, "vip");
  for (const html of [pagina(), pagina({}), pagina(M.exemplo, { modo: "previa" })]) assert.deepEqual(problemasDoHtml(html), []);
});

test("cada parte sai marcada; a escondida e a vazia somem", () => {
  const html = pagina();
  for (const id of ["topo", "chamada", "beneficios", "fotos", "formulario", "rodape"]) assert.ok(html.includes(`data-parte="${id}"`), id);
  assert.equal(html.includes('data-parte="como-funciona"'), false);
  assert.equal(pagina({ ...PRONTO, passos: [{ texto: "Deixe seu WhatsApp" }] }).includes('data-parte="como-funciona"'), true);
  assert.equal(pagina(PRONTO, { escondidas: ["beneficios"] }).includes('data-parte="beneficios"'), false);
});

test("o exemplo de número na mensagem de erro leva o DDD da loja", () => {
  const campo = (whatsapp: string) => /<input [^>]*id="wpp"[^>]*>/.exec(pagina(PRONTO, { marca: lerMarca({ nome: "Loja Exemplo", whatsapp }) }))![0];
  assert.match(campo("(21) 90000-0000"), / data-ddd="21"/);
  assert.match(campo(""), / data-ddd="11"/);
});

test("o formulário envia para o cadastro da página mesmo sem JavaScript", () => {
  const html = pagina();
  assert.match(html, /<form [^>]*action="\/api\/p\/site\/cadastro" method="post" novalidate/);
  for (const nome of ["whatsapp", "event_id", "page_url", "referrer", "site"]) assert.match(html, new RegExp(`<input [^>]*name="${nome}"`), nome);
  assert.equal(html.includes(CAMPANHA), false);
  assert.match(html, /Loja Exemplo/);
  assert.match(html, /CNPJ 00\.000\.000\/0001-91/);
  assert.match(html, /href="\/s\/loja-exemplo\/privacidade"/);
});

test("sem logo a caixa mostra o nome da loja", () => {
  assert.match(pagina(PRONTO, { marca: lerMarca({ nome: "Loja Exemplo" }) }), /class="badge"><b>Loja Exemplo<\/b>/);
});

test("foto de exemplo trava a publicação, e os arquivos existem", () => {
  const faltas = pendencias(M, { ...M.exemplo, campanha: CAMPANHA }, ["titulo_destaque", "texto", "beneficios.texto"]);
  assert.deepEqual(faltas.map((f) => `${f.campo}:${f.motivo}`), ["peca_1:exemplo", "peca_2:exemplo", "peca_3:exemplo", "foto_loja:exemplo", "foto_fundo:exemplo"]);
  for (const [, arquivo] of JSON.stringify(M.exemplo).matchAll(/"exemplo":"([^"]+)"/g)) {
    assert.ok(existsSync(new URL(`../../../../public/modelos/grupo-vip/${arquivo}`, import.meta.url)), arquivo);
  }
});

test("as cores são variáveis, e a loja troca a principal", () => {
  assert.match(M.css, /^(@font-face\{[^}]*\})?:root\{--marca-principal:#2349D7;/);
  assert.match(pagina(PRONTO, { marca: lerMarca({ cores: { principal: "#8A1C5B" } }) }), /:root\{[^}]*--marca-principal:#8A1C5B/);
});

test("o script não fecha a própria tag e não leva dado de loja", () => {
  assert.doesNotMatch(M.script ?? "", /<\/|<!--/);
  assert.doesNotThrow(() => new Function(M.script ?? ""));
});
