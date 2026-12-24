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

const relatorio = (certeza: [number, number, number, number], sem: number) => ({
  certeza: { confirmada: certeza[0], telefone: certeza[1], declarada: certeza[2], nenhuma: certeza[3] },
  tipos: [{ tipo: "pago" as const, valor: 0, pedidos: 1 }, ...(sem ? [{ tipo: "sem" as const, valor: sem, pedidos: 1 }] : [])],
});

test("origem conhecida: quem é sem origem é o tipo `sem`; o resto sem ligação é linha própria", () => {
  assert.deepEqual(origemConhecida(relatorio([580, 200, 30, 190], 100)), {
    conhecida: 90, confirmadas: 58, ligadas: 23, semLigacao: 9, sem: 10, valorSem: 100, valorSemLigacao: 90,
  });
  assert.equal(origemConhecida(relatorio([0, 0, 0, 0], 0)), null);
  const terco = origemConhecida(relatorio([1, 1, 0, 1], 1))!;
  assert.equal(terco.confirmadas + terco.ligadas + terco.semLigacao + terco.sem, 100);
  assert.equal(terco.semLigacao, 0);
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
