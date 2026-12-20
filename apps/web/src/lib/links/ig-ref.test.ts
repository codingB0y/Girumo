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
