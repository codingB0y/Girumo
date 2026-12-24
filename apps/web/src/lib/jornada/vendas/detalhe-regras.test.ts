import assert from "node:assert/strict";
import { test } from "node:test";

import { anotarFalha, contar, emEspera, guardarEstado, lerEstado, MAX_FALHAS, numeroDaLojaServe, precisaDoDetalhe, type EstadoDoDetalhe, type Leitura } from "./detalhe-regras";

const AGORA = new Date("2026-12-24T12:00:00Z");
const ha = (dias: number) => new Date(AGORA.getTime() - dias * 24 * 3_600_000);
const lida = (muda: Partial<Leitura> = {}): Leitura => ({ temItens: true, temObservacao: false, achouVisita: false, canal: null, numeroDaLoja: null, numeroDaYampi: null, ...muda });

test("quando ler: ao nascer, até 90 dias; de novo, só até 7 dias e sem a visita do código", () => {
  assert.equal(precisaDoDetalhe(undefined, ha(89), AGORA), true);
  assert.equal(precisaDoDetalhe(undefined, ha(91), AGORA), false);
  assert.equal(precisaDoDetalhe({ viaDoVisitante: null }, ha(6), AGORA), true);
  assert.equal(precisaDoDetalhe({ viaDoVisitante: "yampi" }, ha(6), AGORA), true);
  assert.equal(precisaDoDetalhe({ viaDoVisitante: null }, ha(8), AGORA), false);
  assert.equal(precisaDoDetalhe({ viaDoVisitante: "codigo" }, ha(1), AGORA), false);
});

const comparar = (e: EstadoDoDetalhe, de: number, n: number, canal: number | null, igual = true) =>
  Array.from({ length: n }, (_, i) => de + i).reduce((x, id) => contar(x, id, lida({ canal, numeroDaLoja: String(id), numeroDaYampi: igual ? String(id) : "outro" })), e);

test("número da loja: 20 iguais seguidos no canal, e um par errado só recomeça a conta", () => {
  let e = comparar(lerEstado({}), 1, 19, 7);
  assert.equal(numeroDaLojaServe(e, 7), false);
  e = comparar(e, 20, 1, 7);
  assert.equal(numeroDaLojaServe(e, 7), true);
  e = comparar(e, 21, 1, 7, false);
  assert.equal(numeroDaLojaServe(e, 7), false, "o diferente para de mandar");
  e = comparar(e, 22, 19, 7);
  assert.equal(numeroDaLojaServe(e, 7), false);
  e = comparar(e, 41, 1, 7);
  assert.equal(numeroDaLojaServe(e, 7), true, "vinte iguais depois, volta sozinha");
  assert.deepEqual([e.iguais, e.diferentes], [40, 1], "a soma da prova P6 não se perde");
});

test("número da loja: um canal não vale nem estraga por outro, e o estado antigo recomeça", () => {
  let e = comparar(lerEstado({}), 1, 20, 7);
  e = comparar(e, 100, 5, 8, false);
  e = comparar(e, 200, 1, null);
  assert.deepEqual([7, 8, null, 9].map((c) => numeroDaLojaServe(e, c)), [true, false, false, false]);
  assert.equal(numeroDaLojaServe(lerEstado({ iguais: 500, diferentes: 1 }), 7), false);
  const antes = structuredClone(e);
  comparar(e, 300, 1, 7, false);
  assert.deepEqual(e, antes, "contar não muda o recebido: a gravação que falha não conta");
});

test("cada pedido conta uma vez; a releitura só soma o código achado e a comparação que faltava", () => {
  let e = contar(lerEstado({}), 1, lida({ temObservacao: true, numeroDaLoja: "10" }));
  assert.deepEqual([e.lidos, e.com_itens, e.com_observacao, e.com_numero, e.com_codigo, e.iguais], [1, 1, 1, 1, 0, 0]);
  e = contar(e, 1, lida({ temObservacao: true, achouVisita: true, numeroDaLoja: "10", numeroDaYampi: " 10" }));
  assert.deepEqual([e.lidos, e.com_observacao, e.com_codigo, e.iguais, e.diferentes], [1, 1, 1, 1, 0]);
  e = contar(e, 1, lida({ numeroDaLoja: "11", numeroDaYampi: "10" }));
  assert.deepEqual([e.iguais, e.diferentes], [1, 0], "o mesmo pedido não compara duas vezes");
  e = contar(e, 2, lida({ numeroDaLoja: "#10", numeroDaYampi: "10" }));
  assert.equal(e.diferentes, 1);
  e = contar(e, 1, lida({ achouVisita: true, jaTinhaCodigo: true }));
  assert.equal(e.com_codigo, 1, "o código que a venda já tinha não conta de novo");
});

test("falha: espera crescente, e a sexta desiste", () => {
  const agora = AGORA.getTime();
  const e = lerEstado({});
  assert.equal(anotarFalha(e, 1, agora), "de_novo");
  assert.equal(emEspera(e, 1, agora), true);
  assert.equal(emEspera(e, 1, agora + 2 * 60_000), false);
  assert.equal(emEspera(e, 2, agora), false);
  for (let i = 0; i < 4; i++) assert.equal(anotarFalha(e, 1, agora), "de_novo");
  assert.equal(anotarFalha(e, 1, agora), "desistir");
  assert.equal(e.falhas.has(1), false);
});

test("estado torto vira estado limpo, e o que foi guardado volta igual", () => {
  for (const torto of [{ lidos: "x", vistos: 3, falhas: "y" }, { lidos: -1, vistos: ["a", null], falhas: [[1], ["a", 1, 2], null], canais: [[1], ["a", 1], [1, -1], 3] }]) {
    assert.deepEqual(lerEstado(torto as Record<string, unknown>), lerEstado({}));
  }
  const e = contar(lerEstado({}), 7, lida({ canal: 3, numeroDaLoja: "1", numeroDaYampi: "1" }));
  anotarFalha(e, 8, AGORA.getTime());
  assert.deepEqual(lerEstado(JSON.parse(JSON.stringify(guardarEstado(e)))), e);
});

test("o maior estado possível cabe no CHECK de 20.000 bytes do banco", () => {
  let e = lerEstado({});
  for (let i = 0; i < 700; i++) {
    const id = 99_999_999_999_000 + i;
    e = contar(e, id, lida({ temObservacao: true, achouVisita: true, canal: id, numeroDaLoja: "1", numeroDaYampi: "1" }));
    anotarFalha(e, id, AGORA.getTime());
  }
  assert.equal(e.falhas.size, MAX_FALHAS);
  assert.equal(e.canais.size, 30);
  assert.equal(emEspera(e, 99_999_999_999_699, AGORA.getTime()), true, "sai a mais antiga");
  // `state::text` do jsonb põe um espaço depois de cada vírgula e dois-pontos; a trava ocupa mais ~120.
  const texto = JSON.stringify(guardarEstado(e)).replace(/([,:])/g, "$1 ");
  assert.ok(Buffer.byteLength(texto) + 200 < 20_000, String(Buffer.byteLength(texto)));
});
