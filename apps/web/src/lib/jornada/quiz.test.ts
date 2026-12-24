import assert from "node:assert/strict";
import { test } from "node:test";

import { ehRespostaDoQuiz, linhasDoQuiz } from "./quiz";

test("linhas: quantos pararam desde a anterior, nunca negativo, e a barra pela maior", () => {
  const linhas = linhasDoQuiz([{ n: 1, pessoas: 40 }, { n: 2, pessoas: 30 }, { n: 3, pessoas: 31 }, { n: 4, pessoas: 0 }]);
  assert.deepEqual(linhas, [
    { n: 1, pessoas: 40, pararam: null, largura: 100 },
    { n: 2, pessoas: 30, pararam: 10, largura: 75 },
    { n: 3, pessoas: 31, pararam: 0, largura: 77.5 },
    { n: 4, pessoas: 0, pararam: 31, largura: 0 },
  ]);
  assert.deepEqual(linhasDoQuiz([]), []);
});

test("resposta: aceita o contrato e recusa corpo torto", () => {
  assert.ok(ehRespostaDoQuiz({ desde: "2026-09-25T00:00:00.000Z", perguntas: [{ n: 1, pessoas: 2 }] }));
  assert.ok(ehRespostaDoQuiz({ desde: "2026-09-25T00:00:00.000Z", perguntas: [] }));
  for (const torto of [null, [], {}, { perguntas: [] }, { desde: "x" }, { desde: "x", perguntas: [{ n: 1 }] },
    { desde: "x", perguntas: [null] }, { error: "falhou" }]) {
    assert.equal(ehRespostaDoQuiz(torto), false, JSON.stringify(torto));
  }
});
