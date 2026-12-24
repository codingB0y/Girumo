import assert from "node:assert/strict";
import { test } from "node:test";

import { anotarFalha, contar, emEspera, guardarEstado, lerEstado, MAX_FALHAS, numeroDaLojaServe, precisaDoDetalhe, type Leitura } from "./detalhe-regras";

const AGORA = new Date("2026-12-24T12:00:00Z");
const ha = (dias: number) => new Date(AGORA.getTime() - dias * 24 * 3_600_000);
const lida = (muda: Partial<Leitura> = {}): Leitura => ({ temItens: true, temObservacao: false, achouVisita: false, numeroDaLoja: null, numeroDaYampi: null, ...muda });

test("quando ler: ao nascer, até 90 dias; de novo, só até 7 dias e sem a visita do código", () => {
  assert.equal(precisaDoDetalhe(undefined, ha(89), AGORA), true);
  assert.equal(precisaDoDetalhe(undefined, ha(91), AGORA), false);
  assert.equal(precisaDoDetalhe({ viaDoVisitante: null }, ha(6), AGORA), true);
  assert.equal(precisaDoDetalhe({ viaDoVisitante: "yampi" }, ha(6), AGORA), true);
  assert.equal(precisaDoDetalhe({ viaDoVisitante: null }, ha(8), AGORA), false);
  assert.equal(precisaDoDetalhe({ viaDoVisitante: "codigo" }, ha(1), AGORA), false);
});

test("número da loja: 20 iguais e nenhum diferente", () => {
  assert.equal(numeroDaLojaServe({ iguais: 19, diferentes: 0 }), false);
  assert.equal(numeroDaLojaServe({ iguais: 20, diferentes: 0 }), true);
  assert.equal(numeroDaLojaServe({ iguais: 500, diferentes: 1 }), false);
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
  for (const torto of [{ lidos: "x", vistos: 3, falhas: "y" }, { lidos: -1, vistos: ["a", null], falhas: [[1], ["a", 1, 2], null] }]) {
    assert.deepEqual(lerEstado(torto as Record<string, unknown>), lerEstado({}));
  }
  const e = contar(lerEstado({}), 7, lida());
  anotarFalha(e, 8, AGORA.getTime());
  assert.deepEqual(lerEstado(JSON.parse(JSON.stringify(guardarEstado(e)))), e);
});

test("o maior estado possível cabe no CHECK de 20.000 bytes do banco", () => {
  let e = lerEstado({});
  for (let i = 0; i < 700; i++) {
    const id = 99_999_999_999_000 + i;
    e = contar(e, id, lida({ temObservacao: true, achouVisita: true, numeroDaLoja: "1", numeroDaYampi: "1" }));
    anotarFalha(e, id, AGORA.getTime());
  }
  assert.equal(e.falhas.size, MAX_FALHAS);
  assert.equal(emEspera(e, 99_999_999_999_699, AGORA.getTime()), true, "sai a mais antiga");
  // `state::text` do jsonb põe um espaço depois de cada vírgula e dois-pontos; a trava ocupa mais ~120.
  const texto = JSON.stringify(guardarEstado(e)).replace(/([,:])/g, "$1 ");
  assert.ok(Buffer.byteLength(texto) + 200 < 20_000, String(Buffer.byteLength(texto)));
});
