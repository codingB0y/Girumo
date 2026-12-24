import assert from "node:assert/strict";
import { test } from "node:test";

import { limparTudo } from "./faxina";

test("repete enquanto algum teto encher, com os prazos do contrato, e soma", async () => {
  const chamadas: number[][] = [];
  const respostas = [{ eventos: 5000, visitas: 2 }, { eventos: 10, visitas: 0 }];
  const r = await limparTudo(async (...a) => { chamadas.push(a); return respostas.shift() ?? {}; }, () => false);
  assert.deepEqual(r, { eventos: 5010, visitas: 2 });
  assert.deepEqual(chamadas, [[90, 400, 5000], [90, 400, 5000]]);
});

test("para no prazo, e com zeros (outra faxina no ar) não insiste", async () => {
  let n = 0;
  await limparTudo(async () => ({ eventos: 5000 }), () => ++n > 3);
  assert.equal(n, 4);
  let vezes = 0;
  assert.deepEqual(await limparTudo(async () => { vezes += 1; return { eventos: 0 }; }, () => false), { eventos: 0 });
  assert.equal(vezes, 1);
});
