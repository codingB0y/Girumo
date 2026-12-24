import assert from "node:assert/strict";
import { test } from "node:test";

import { chaveDaPalavra } from "./palavra";

test("acento, caixa, espaço, +, aspas e colchetes não separam a mesma palavra", () => {
  const casos = ["Calça Jeans", "calca jeans", "  CALÇA   JEANS  ", "+calça +jeans", '"calça jeans"', "[calça jeans]", "“calça jeans”", "calça\u00a0jeans"];
  for (const c of casos) assert.equal(chaveDaPalavra(c), "calca jeans", c);
});

test("palavras diferentes continuam diferentes, e texto só de sinal vira vazio", () => {
  assert.notEqual(chaveDaPalavra("calca jeans"), chaveDaPalavra("calcas jeans"));
  assert.equal(chaveDaPalavra(' + "" [] '), "");
});
