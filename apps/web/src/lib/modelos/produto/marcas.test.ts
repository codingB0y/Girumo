import assert from "node:assert/strict";
import { test } from "node:test";

import { marcaErrada } from "./marcas";

test("marca errada: a que não existe, a com espaço e a chave que sobrou; texto solto e marca certa passam", () => {
  for (const [texto, errada] of [
    ["", null], ["Conjunto no atacado, 30 peças", null], ["{produto} por {preco}, {resumo}", null],
    ["Kit por {preço}", "{preço}"], ["Kit por { preco }", "{ preco }"], ["{}", "{}"], ["Kit {preco", "{"], ["Kit preco}", "}"], ["{preco} {Kit}", "{Kit}"],
  ] as const) {
    assert.equal(marcaErrada(texto), errada, texto);
  }
});
