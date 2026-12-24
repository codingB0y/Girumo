import assert from "node:assert/strict";
import { test } from "node:test";

import { emParalelo } from "./rodada";

test("no máximo N de cada vez, todas rodam e nenhuma é pulada", async () => {
  let agora = 0;
  let pico = 0;
  const feitas: number[] = [];
  const pulados = await emParalelo([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 4, () => true, async (n) => {
    pico = Math.max(pico, ++agora);
    await new Promise((ok) => setImmediate(ok));
    agora--;
    feitas.push(n);
  });
  assert.deepEqual([pulados, pico, feitas.length], [0, 4, 10]);
});

test("acabado o tempo, não começa outra e conta as que ficaram; a que falha não para as outras", async () => {
  const feitas: number[] = [];
  const pulados = await emParalelo([1, 2, 3, 4, 5, 6], 2, () => feitas.length < 3, async (n) => {
    feitas.push(n);
    if (n === 1) throw new Error("falhou");
  });
  assert.deepEqual([feitas, pulados], [[1, 2, 3], 3]);
});
