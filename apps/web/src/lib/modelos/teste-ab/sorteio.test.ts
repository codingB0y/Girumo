import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { opcaoDoSorteio } from "./sorteio";

const TESTE = "0b6f6f0e-1111-4222-8333-944455566677";
/** As mesmas mil chaves de `infra/tests/jornada-teste-ab-check.sql`: `lpad(i, 26, '0')`. */
const CHAVES = Array.from({ length: 1000 }, (_, i) => String(i + 1).padStart(26, "0"));
const md5 = (s: string): string => createHash("md5").update(s).digest("hex");

test("é o primeiro byte do sha256 de `chave:teste`, resto pelo número de opções", () => {
  const byte = createHash("sha256").update(`${CHAVES[0]}:${TESTE}`).digest()[0];
  assert.equal(opcaoDoSorteio(CHAVES[0], TESTE, 3), byte % 3);
});

test("mil chaves: o mesmo resultado que o banco (o check.sql confere estes md5)", () => {
  assert.equal(md5(CHAVES.map((c) => opcaoDoSorteio(c, TESTE, 2)).join("")), "d084a05916e9c499345471ba18eab639");
  assert.equal(md5(CHAVES.map((c) => opcaoDoSorteio(c, TESTE, 3)).join("")), "03d812fe301bb143a3e33021503eb684");
});

test("divide perto do igual", () => {
  for (const n of [2, 3]) {
    const conta = new Array<number>(n).fill(0);
    for (const c of CHAVES) conta[opcaoDoSorteio(c, TESTE, n)]++;
    for (const v of conta) assert.ok(Math.abs(v - 1000 / n) < 60, `${n} opções: ${conta.join("/")}`);
  }
});
