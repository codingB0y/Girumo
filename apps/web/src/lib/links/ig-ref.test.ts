import assert from "node:assert/strict";
import { test } from "node:test";
import { refDaUrl, urlSemRef } from "./ig-ref";

const url = (busca: string) => new URL(`https://app.test/r/vip${busca}`);

test("o código do atendimento só vale na forma que o robô gera", () => {
  assert.equal(refDaUrl(url("?ig=Ab3_-xyz90QRstuv")), "Ab3_-xyz90QRstuv");
  for (const ruim of ["", "?ig=", "?ig=curto", `?ig=${"a".repeat(25)}`, "?ig=abcdefghij%27or1", "?ig=abcdefghij.eq"]) assert.equal(refDaUrl(url(ruim)), null, ruim);
});

test("a URL que vai para a Meta perde só o código", () => {
  assert.equal(urlSemRef(url("?utm_source=ig&ig=abcdefghijkl&fbclid=x1")), "https://app.test/r/vip?utm_source=ig&fbclid=x1");
  assert.equal(urlSemRef(url("?ig=abcdefghijkl")), "https://app.test/r/vip");
  assert.equal(urlSemRef(url("?q=a%20b")), "https://app.test/r/vip?q=a%20b", "sem código, a URL sai como veio");
});

test("a URL que vai para a Meta perde o gv da Girumo; o gv da própria loja fica", () => {
  const gv = `${"7k3f2".padEnd(26, "a")}.${"8m4g3".padEnd(26, "b")}.t1abc.0a1b2c3d`;
  assert.equal(urlSemRef(url(`?gv=${gv}&fbclid=x1&q=a%20b`)), "https://app.test/r/vip?fbclid=x1&q=a+b");
  assert.equal(urlSemRef(url(`?%67v=${gv}&fbclid=x1`)), "https://app.test/r/vip?fbclid=x1", "nome codificado também sai, e não prende o servidor");
  assert.equal(urlSemRef(url(`?gv=${gv}&ig=abcdefghijkl&gv=${gv}`)), "https://app.test/r/vip");
  assert.equal(urlSemRef(url("?gv=promo&fbclid=x1")), "https://app.test/r/vip?gv=promo&fbclid=x1");
});
