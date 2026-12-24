import assert from "node:assert/strict";
import { test } from "node:test";

import { cidDaUrl } from "./cid";

const CID = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";
const url = (busca: string) => new URL(`https://app.girumo.com.br/r/vip-atacado${busca}`);

test("lê o cid uuid da URL, em minúsculas; o primeiro vale", () => {
  assert.equal(cidDaUrl(url(`?cid=${CID}`)), CID);
  assert.equal(cidDaUrl(url(`?cid=${CID.toUpperCase()}`)), CID);
  assert.equal(cidDaUrl(url(`?cid=${CID}&cid=outro`)), CID);
  assert.equal(cidDaUrl(url(`?utm_source=ig&cid=${CID}`)), CID);
});

test("sem cid ou cid que não é uuid: null", () => {
  assert.equal(cidDaUrl(url("")), null);
  assert.equal(cidDaUrl(url("?cid=")), null);
  assert.equal(cidDaUrl(url("?cid=123")), null);
  assert.equal(cidDaUrl(url(`?cid=${CID}x`)), null);
  assert.equal(cidDaUrl(url("?cid='%20or%201=1")), null);
});
