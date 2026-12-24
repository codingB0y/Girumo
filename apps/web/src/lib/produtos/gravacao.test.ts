import assert from "node:assert/strict";
import { test } from "node:test";

import { criarGravacao } from "./gravacao";

const VITRINE = { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null };
const TEXTOS = { resumo: null, selo: "Novo", noKit: [], idades: null, video: null };

function gravacao() {
  const g = criarGravacao();
  g.carregar([{ sku: "1", vitrine: VITRINE }, { sku: "2", vitrine: { ...VITRINE, visivel: false, ordem: 7 } }]);
  return g;
}

test("textos: sem mexer no visível, cada SKU guarda o seu e a sua ordem", () => {
  const g = gravacao();
  assert.deepEqual(g.comTextos("1", { ...TEXTOS, visivel: null }), { ...VITRINE, selo: "Novo" });
  assert.deepEqual(g.comTextos("2", { ...TEXTOS, visivel: null }), { ...VITRINE, selo: "Novo", visivel: false, ordem: 7 });
  assert.equal(g.comTextos("2", { ...TEXTOS, visivel: true }).visivel, true);
});

test("a ordem pedida sai da frente depois de gravada, e a leitura seguinte mostra o que o servidor tem", () => {
  const g = gravacao();
  g.pedirOrdem("1", 10);
  g.pedirOrdem("2", 20);
  assert.deepEqual(g.ordensPendentes(), [["1", 10], ["2", 20]]);
  assert.equal(g.vista("1", VITRINE).ordem, 10);
  g.confirmar("1", g.comOrdem("1", 10));
  // Falhou o 2: continua pedido. Outra pessoa mudou o 1 no servidor.
  g.carregar([{ sku: "1", vitrine: { ...VITRINE, ordem: 99 } }, { sku: "2", vitrine: VITRINE }]);
  assert.equal(g.vista("1", VITRINE).ordem, 99);
  assert.equal(g.vista("2", VITRINE).ordem, 20);
});

test("gravar o que foi pedido antes não apaga um pedido mais novo; o salvar de textos também limpa", () => {
  const g = gravacao();
  g.pedirOrdem("1", 10);
  const emVoo = g.comOrdem("1", 10);
  g.pedirOrdem("1", 30);
  g.confirmar("1", emVoo);
  assert.deepEqual(g.ordensPendentes(), [["1", 30]]);
  g.confirmar("1", g.comTextos("1", { ...TEXTOS, visivel: null }));
  assert.deepEqual(g.ordensPendentes(), []);
});
