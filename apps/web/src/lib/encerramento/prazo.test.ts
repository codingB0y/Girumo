import assert from "node:assert/strict";
import test from "node:test";

import { apagarAte, faseDaLoja, podeApagarSemToque, semanaDaFase, somarDias } from "./prazo";

const ENCERRADA = new Date("2026-10-01T15:00:00.000Z");
const depois = (dias: number, ms = 0) => new Date(somarDias(ENCERRADA, dias).getTime() + ms);

test("os 90 dias contam do encerramento", () => {
  assert.equal(apagarAte(ENCERRADA).toISOString(), "2026-12-30T15:00:00.000Z");
});

test("a loja entra na lista 30 dias antes do prazo e vence no instante dele", () => {
  assert.equal(faseDaLoja(ENCERRADA, depois(0)), "no_prazo");
  assert.equal(faseDaLoja(ENCERRADA, depois(60, -1)), "no_prazo");
  assert.equal(faseDaLoja(ENCERRADA, depois(60)), "a_vencer");
  assert.equal(faseDaLoja(ENCERRADA, depois(90, -1)), "a_vencer");
  assert.equal(faseDaLoja(ENCERRADA, depois(90)), "vencida");
  assert.equal(faseDaLoja(ENCERRADA, depois(900)), "vencida");
});

test("a semana conta de novo quando a loja vence", () => {
  assert.deepEqual([60, 66, 67, 89].map((d) => semanaDaFase(ENCERRADA, depois(d))), [0, 0, 1, 4]);
  assert.deepEqual([90, 96, 97, 104].map((d) => semanaDaFase(ENCERRADA, depois(d))), [0, 0, 1, 2]);
});

test("sem o toque: só a loja que o dono encerrou, a partir de três dias antes do prazo; a suspensa, nunca", () => {
  assert.equal(podeApagarSemToque({ suspensa: false, encerradaEm: ENCERRADA }, depois(87, -1)), false);
  assert.equal(podeApagarSemToque({ suspensa: false, encerradaEm: ENCERRADA }, depois(87)), true);
  assert.equal(podeApagarSemToque({ suspensa: true, encerradaEm: ENCERRADA }, depois(900)), false);
});
