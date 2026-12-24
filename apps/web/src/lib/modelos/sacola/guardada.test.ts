import assert from "node:assert/strict";
import { test } from "node:test";

import { escreverSacola, ITENS_MAX, lerSacola, mudar, QUANTIDADE_MAX, quantos } from "./guardada";

test("ida e volta, e só SKU e quantidade cabem no texto", () => {
  const itens = [{ sku: "101", quantidade: 2 }, { sku: "102", quantidade: 1 }];
  assert.equal(escreverSacola(itens), "1|101:2,102:1");
  assert.deepEqual(lerSacola("1|101:2,102:1"), itens);
  assert.equal(quantos(itens), 3);
  assert.equal(escreverSacola([]), "1|");
  assert.deepEqual(lerSacola("1|"), []);
});

test("vazio, adulterado, repetido, acima do teto ou de outra versão: sacola vazia", () => {
  const demais = `1|${Array.from({ length: ITENS_MAX + 1 }, (_, i) => `${i + 1}:1`).join(",")}`;
  for (const v of [
    null, "", "0|101:2", "2|101:2", "1|101", "1|101:0", "1|101:-1", "1|101:1.5", `1|101:${QUANTIDADE_MAX + 1}`, "1|0101:1",
    "1|101:2:9.90", "1|101:1,101:1", "1|<b>:1", '[{"sku":"101","quantidade":2,"preco":1}]', "1|101:1,", demais, `1|${"9".repeat(17)}:1`,
  ]) assert.deepEqual(lerSacola(v), [], String(v));
});

test("mudar: põe, soma no teto, tira com zero e não passa do teto de itens", () => {
  assert.deepEqual(mudar([], "101", 2), [{ sku: "101", quantidade: 2 }]);
  assert.deepEqual(mudar([{ sku: "101", quantidade: 2 }], "101", 5), [{ sku: "101", quantidade: 5 }]);
  assert.deepEqual(mudar([{ sku: "101", quantidade: 2 }], "101", 500), [{ sku: "101", quantidade: QUANTIDADE_MAX }]);
  assert.deepEqual(mudar([{ sku: "101", quantidade: 2 }], "101", 0), []);
  const cheia = Array.from({ length: ITENS_MAX }, (_, i) => ({ sku: String(i + 1), quantidade: 1 }));
  assert.equal(mudar(cheia, "999", 1), null);
  assert.equal(mudar(cheia, "1", 2)?.length, ITENS_MAX);
});
