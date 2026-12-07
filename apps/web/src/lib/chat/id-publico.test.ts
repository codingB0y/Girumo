import { test } from "node:test";
import assert from "node:assert/strict";

import { ID_PUBLICO_RE } from "@/lib/chat/schema";

import { gerarIdPublico } from "./id-publico";

test("gerarIdPublico: gw_ + 16 de [a-z0-9], no formato que o banco e as rotas aceitam", () => {
  for (let i = 0; i < 200; i++) assert.match(gerarIdPublico(), ID_PUBLICO_RE);
});

test("gerarIdPublico: não repete em 2.000 chamadas e usa o alfabeto inteiro", () => {
  const ids = new Set<string>();
  const letras = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const id = gerarIdPublico();
    ids.add(id);
    for (const c of id.slice(3)) letras.add(c);
  }
  assert.equal(ids.size, 2000);
  assert.equal(letras.size, 36);
});
