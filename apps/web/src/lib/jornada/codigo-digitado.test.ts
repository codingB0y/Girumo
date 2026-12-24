import assert from "node:assert/strict";
import { test } from "node:test";

import { lerCodigoDigitado } from "./codigo-digitado";

test("o código como a vendedora o vê ou digita", () => {
  const casos = [
    "7k3f2", "7K3F2", "(7K3F2)", "CAT·7K3F2", "(CAT·7K3F2)", "Código 7K3F2", "codigo: 7k3f2", "Código CAT·7K3F2",
    "  7K3 F2 ", "( 7K3F2 )",
  ];
  for (const texto of casos) assert.equal(lerCodigoDigitado(texto), "7K3F2", texto);
});

test("O vira 0; I e L viram 1", () => {
  assert.equal(lerCodigoDigitado("7ok2f"), "70K2F");
  assert.equal(lerCodigoDigitado("iL3F2"), "113F2");
});

test("o que não é código → null", () => {
  for (const texto of ["", "   ", "7K3F", "7K3F22", "7K3U2", "CAT·", "Código", "7K-F2", "7K3F2·CAT"]) {
    assert.equal(lerCodigoDigitado(texto), null, texto);
  }
});
