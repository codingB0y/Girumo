import assert from "node:assert/strict";
import { test } from "node:test";

import { naFrente } from "./frente";

test("um endereço é só ele; com /* é o que vem embaixo, e não ele", () => {
  assert.equal(naFrente(["/comprar"], "/comprar"), true);
  assert.equal(naFrente(["/comprar"], "/comprar/kit"), false);
  assert.equal(naFrente(["/comprar/*"], "/comprar/kit"), true);
  assert.equal(naFrente(["/comprar/*"], "/comprar"), false);
  assert.equal(naFrente(["/comprar/*"], "/comprar-junto"), false);
});

test("/* é tudo, a inicial também; lista vazia é nada", () => {
  for (const c of ["/", "/comprar", "/comprar/kit"]) assert.equal(naFrente(["/*"], c), true, c);
  assert.equal(naFrente([], "/"), false);
});
