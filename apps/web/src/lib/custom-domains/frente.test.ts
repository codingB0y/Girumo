import assert from "node:assert/strict";
import { test } from "node:test";

import { acrescimosDaFrente, naFrente } from "./frente";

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

test("página que mudou de endereço: o novo entra se o antigo era da frente e o novo não", () => {
  assert.deepEqual(acrescimosDaFrente(["/comprar"], "/comprar", "/loja"), ["/loja"]);
  assert.deepEqual(acrescimosDaFrente(["/comprar", "/loja"], "/comprar", "/loja"), []);
  assert.deepEqual(acrescimosDaFrente(["/*"], "/comprar", "/loja"), []);
  assert.deepEqual(acrescimosDaFrente(["/comprar"], "/vip", "/loja"), []);
  assert.deepEqual(acrescimosDaFrente([], "/comprar", "/loja"), []);
});

test("o que vem embaixo, escolhido por si, muda junto, mesmo sem a página na lista", () => {
  assert.deepEqual(acrescimosDaFrente(["/produto/*"], "/produto", "/item"), ["/item/*"]);
  assert.deepEqual(acrescimosDaFrente(["/comprar", "/comprar/*"], "/comprar", "/loja"), ["/loja", "/loja/*"]);
  assert.deepEqual(acrescimosDaFrente(["/produto/*", "/item/*"], "/produto", "/item"), []);
  assert.deepEqual(acrescimosDaFrente(["/produto/*", "/a/*"], "/produto", "/a/b"), []);
});

test("da inicial ou para ela: nunca //* nem /*", () => {
  assert.deepEqual(acrescimosDaFrente(["/"], "/", "/inicio"), ["/inicio"]);
  assert.deepEqual(acrescimosDaFrente(["/inicio", "/inicio/*"], "/inicio", "/"), ["/"]);
  assert.deepEqual(acrescimosDaFrente(["/*"], "/", "/inicio"), []);
  assert.deepEqual(acrescimosDaFrente(["//*"], "/", "/inicio"), []);
});
