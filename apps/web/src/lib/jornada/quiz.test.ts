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

test("quem pulou a pergunta não conta como quem parou, nem na dela nem na seguinte", () => {
  const linhas = linhasDoQuiz([{ n: 7, pessoas: 40 }, { n: 8, pessoas: 25, puladas: 12 }, { n: 9, pessoas: 35 }]);
  assert.deepEqual(linhas.map((l) => l.pararam), [null, 3, 2]);
  assert.deepEqual(linhas.map((l) => l.largura), [100, 62.5, 87.5]);
});

test("resposta: aceita o contrato e recusa corpo torto", () => {
  assert.ok(ehRespostaDoQuiz({ desde: "2026-09-25T00:00:00.000Z", perguntas: [{ n: 1, pessoas: 2 }] }));
  assert.ok(ehRespostaDoQuiz({ desde: "2026-09-25T00:00:00.000Z", perguntas: [] }));
  assert.ok(ehRespostaDoQuiz({ desde: "x", perguntas: [{ n: 1, pessoas: 2, puladas: 1 }] }));
  assert.equal(ehRespostaDoQuiz({ desde: "x", perguntas: [{ n: 1, pessoas: 2, puladas: "1" }] }), false);
  for (const torto of [null, [], {}, { perguntas: [] }, { desde: "x" }, { desde: "x", perguntas: [{ n: 1 }] },
    { desde: "x", perguntas: [null] }, { error: "falhou" }]) {
    assert.equal(ehRespostaDoQuiz(torto), false, JSON.stringify(torto));
  }
});
