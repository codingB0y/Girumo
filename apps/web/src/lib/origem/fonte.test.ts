import assert from "node:assert/strict";
import { test } from "node:test";

import { fonteDaBusca } from "./fonte";

const b = (q: string) => new URLSearchParams(q);

test("cada apelido sozinho vira a fonte", () => {
  assert.equal(fonteDaBusca(b("utm_source=meta"), 200), "meta");
  assert.equal(fonteDaBusca(b("src=insta-bio"), 200), "insta-bio");
  assert.equal(fonteDaBusca(b("source=newsletter"), 200), "newsletter");
  assert.equal(fonteDaBusca(b("origem=parceiro"), 200), "parceiro");
});

test("ordem de preferência: utm_source, src, source, origem", () => {
  assert.equal(fonteDaBusca(b("src=a&utm_source=b"), 200), "b");
  assert.equal(fonteDaBusca(b("source=a&src=b"), 200), "b");
  assert.equal(fonteDaBusca(b("origem=a&source=b"), 200), "b");
});

test("valor vazio ou só espaço passa para o próximo", () => {
  assert.equal(fonteDaBusca(b("source=&origem=x"), 200), "x");
  assert.equal(fonteDaBusca(b("utm_source=%20%20&src=y"), 200), "y");
});

test("apara e corta em max; sem nenhum dá null", () => {
  assert.equal(fonteDaBusca(b("src=%20abcdef%20"), 3), "abc");
  assert.equal(fonteDaBusca(b("utm_medium=x"), 200), null);
  assert.equal(fonteDaBusca(b(""), 200), null);
});
