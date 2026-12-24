import assert from "node:assert/strict";
import { test } from "node:test";

import type { LinhaDaFonte } from "./fontes";
import {
  acoesPrioritarias, chaveDoFunilNovo, consultaDosUltimos30Dias, O_QUE_CONTA, origemConhecida, TEXTO_DO_COOKIE,
} from "./tela-rastreamento";

const fonte = (id: LinhaDaFonte["id"], situacao: LinhaDaFonte["situacao"], texto: string | null = `Arrume ${id}.`): LinhaDaFonte => ({
  id, nome: id, situacao, sinalEm: null, sinal: "", detalhe: null, acao: texto ? { texto, href: null } : null,
});

test("o que fazer primeiro: parada antes de não ligada, no máximo três, sem linha sem ação", () => {
  const acoes = acoesPrioritarias([
    fonte("site", "ok"), fonte("bio", "nao_ligada"), fonte("chat", "parada"), fonte("links", "erro"),
    fonte("yampi", "nao_ligada"), fonte("bling", "parada", null), fonte("grupos", "parada"),
  ]);
  assert.deepEqual(acoes.map((a) => a.id), ["chat", "grupos", "bio"]);
});

test("origem conhecida: confirmada, ligada ou contada, e sem origem, em partes de 100", () => {
  assert.deepEqual(origemConhecida({ confirmada: 580, telefone: 200, declarada: 30, nenhuma: 190 }), {
    conhecida: 81, confirmadas: 58, ligadas: 23, sem: 19, valorSem: 190,
  });
  assert.equal(origemConhecida({ confirmada: 0, telefone: 0, declarada: 0, nenhuma: 0 }), null);
  const terco = origemConhecida({ confirmada: 1, telefone: 1, declarada: 0, nenhuma: 1 })!;
  assert.equal(terco.confirmadas + terco.ligadas + terco.sem, 100);
});

test("os últimos 30 dias contam hoje, em Brasília", () => {
  assert.equal(consultaDosUltimos30Dias(new Date("2026-12-24T02:00:00Z")), "de=2026-11-24&ate=2026-12-23");
});

test("a chave do funil sai do nome, sem acento e sem repetir", () => {
  assert.equal(chaveDoFunilNovo("Dia das Mães!", []), "f_dia-das-maes");
  assert.equal(chaveDoFunilNovo("Dia das Mães", ["f_dia-das-maes"]), "f_dia-das-maes-2");
  assert.equal(chaveDoFunilNovo("💥", []), "f_funil");
  assert.match(chaveDoFunilNovo("x".repeat(80), []), /^f_[a-z0-9_-]{1,40}$/);
});

test("há uma frase para cada fonte, e o texto do cookie diz o que fazer", () => {
  assert.equal(Object.keys(O_QUE_CONTA).length, 10);
  assert.match(TEXTO_DO_COOKIE, /_gj/);
  assert.match(TEXTO_DO_COOKIE, /5 primeiros/);
  assert.match(TEXTO_DO_COOKIE, /parênteses/);
  assert.match(TEXTO_DO_COOKIE, /HttpOnly/);
});
