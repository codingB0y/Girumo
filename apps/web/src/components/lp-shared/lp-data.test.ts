import test from "node:test";
import assert from "node:assert/strict";

import { LP_FAQ } from "./lp-data";

test("o FAQ das landings tem a pergunta do risco do numero logo apos a do numero", () => {
  assert.equal(LP_FAQ[0][0], "Preciso trocar de número?");
  assert.equal(LP_FAQ[1][0], "Meu número corre risco?");
  assert.equal(new Set(LP_FAQ.map(([pergunta]) => pergunta)).size, LP_FAQ.length);
});
