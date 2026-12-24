import assert from "node:assert/strict";
import { test } from "node:test";

import { alturaDoDocumento, escalaDaPrevia, pontoNoIframe, retanguloNaCaixa } from "./geometria";

test("escala: cabe na coluna e nunca aumenta", () => {
  assert.equal(escalaDaPrevia(195, 390), 0.5);
  assert.equal(escalaDaPrevia(800, 390), 1);
  assert.equal(escalaDaPrevia(0, 390), 0);
});

test("o clique na camada vira coordenada do iframe", () => {
  assert.deepEqual(pontoNoIframe({ x: 150, y: 260 }, { left: 100, top: 60 }, 0.5), { x: 100, y: 400 });
  assert.deepEqual(pontoNoIframe({ x: 110, y: 80 }, { left: 100, top: 60 }, 1), { x: 10, y: 20 });
});

test("coluna escondida (escala 0) não dá ponto", () => {
  assert.equal(pontoNoIframe({ x: 1, y: 1 }, { left: 0, top: 0 }, 0), null);
});

test("o retângulo do elemento volta para a escala da caixa", () => {
  assert.deepEqual(retanguloNaCaixa({ left: 10, top: 200, width: 300, height: 100 }, 0.5), { left: 5, top: 100, width: 150, height: 50 });
});

test("documento do iframe ainda sem elemento raiz não tem altura (e não derruba a tela)", () => {
  assert.equal(alturaDoDocumento({ documentElement: null }), null);
  assert.equal(alturaDoDocumento({ documentElement: { scrollHeight: 900 } }), 900);
});
