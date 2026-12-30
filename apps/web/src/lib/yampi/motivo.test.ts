import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { formaDe, motivoDaYampi } from "./motivo";

const de = (corpo: unknown) => motivoDaYampi(JSON.stringify(corpo));

test("a frase da Yampi sai com o código do erro, como no 401 de verdade guardado na Fase 0", () => {
  const visto = JSON.parse(readFileSync(new URL("./__fixtures__/erro-401.json", import.meta.url), "utf8")) as { corpo: { message: string } };
  assert.match(visto.corpo.message, /\[[A-Z]{4}-\d{4}\]$/);
  assert.equal(de(visto.corpo), visto.corpo.message);
});

test("CEP, pedido, telefone, documento, e-mail e link não saem, escritos junto ou separado", () => {
  const casos: Array<[escrito: string, sai: string]> = [
    ["CEP 01001000 fora da área", "CEP … fora da área"],
    ["CEP 01001-000 fora da área", "CEP … fora da área"],
    ["Pedido 760000001 cancelado", "Pedido … cancelado"],
    ["Ligue (11) 91234-5678", "Ligue (…"],
    ["CPF 123.456.789-09", "CPF …"],
    ["Avise fulana@exemplo.com hoje", "Avise … hoje"],
    ["Veja https://exemplo.com/p?id=1&t=abc agora", "Veja … agora"],
    ["De 2 a 5 dias, erro 422 [ABCD-1234]", "De 2 a 5 dias, erro 422 [ABCD-1234]"],
    ["uma\n\tlinha\u0000 \u200b só", "uma linha só"],
  ];
  for (const [message, sai] of casos) assert.equal(de({ message }), sai);
});

test("os campos recusados vêm depois da frase: em lista, em texto ou noutra forma, e no máximo quatro", () => {
  const errors = { zipcode: ["CEP 01001000 inválido", "outra"], order_id: "não achado", skus_ids: [{ id: 101 }], total: [], quantities: ["x"] };
  assert.equal(
    de({ message: "Dados inválidos.", errors }),
    "Dados inválidos. · zipcode (CEP … inválido) · order_id (não achado) · skus_ids ({id:number}) · total (undefined)",
  );
  assert.equal(de({ errors: ["sem saldo"] }), "0 (sem saldo)");
  assert.equal(de({ message: "", errors: {} }), "{message:string,errors:{}}");
});

test("frase e campo têm tamanho máximo, e nenhum emoji sai pela metade", () => {
  const longa = de({ message: `${"a".repeat(159)}😀😀`, errors: { campo: ["b".repeat(500)] } }) ?? "";
  assert.equal(longa, `${"a".repeat(159)}😀 · campo (${"b".repeat(80)})`);
  assert.equal(longa.isWellFormed(), true);
  assert.equal(de({ message: "meio \ud83d emoji" }), "meio emoji");
});

test("sem frase nem campo, a forma do que veio; corpo vazio é null e o que não é JSON é dito", () => {
  assert.equal(de({ status_code: 404, code: "X" }), "{status_code:number,code:string}");
  assert.equal(de({ message: { texto: "a" } }), "{message:{texto:string}}");
  assert.equal(de(null), "null");
  assert.equal(motivoDaYampi(" \n"), null);
  assert.equal(motivoDaYampi("<html>01001000</html>"), "a resposta não é JSON");
});

test("a forma tem nomes e tipos, nunca um valor, e não passa de 300 letras", () => {
  assert.equal(formaDe([{ service: "PAC", price: 1, ok: true, prazo: null }, { outra: 1 }]), "[{service:string,price:number,ok:boolean,prazo:null}]");
  assert.equal(formaDe({ "fulana@exemplo.com": 1, "01001000": "x", vazia: [] }), "{?:number,?:string,vazia:[]}");
  assert.equal(formaDe({ a: { b: { c: { d: 1 } } } }), "{a:{b:{c:…}}}");
  assert.equal(formaDe("01001000"), "string");
  const larga = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`campo_${"x".repeat(i + 12)}`, { a: 1 }]));
  assert.equal(formaDe(larga).length, 300);
  assert.equal(formaDe(Object.fromEntries("abcdefghijklmnop".split("").map((n) => [n, 1]))).split(",").length, 12);
});
