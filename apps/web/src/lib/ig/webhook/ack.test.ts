import assert from "node:assert/strict";
import { test } from "node:test";
import { comAckAdiantado } from "./ack";

test("sem soltar, espera o resultado; um erro sobe para a rota", async () => {
  assert.deepEqual(await comAckAdiantado(async () => "pronto"), { adiantado: false, resultado: "pronto" });
  await assert.rejects(comAckAdiantado(async () => { throw new Error("banco"); }), /banco/);
});

test("ao soltar, devolve na hora e a tarefa continua até o fim", async () => {
  let terminar!: (v: string) => void;
  const r = await comAckAdiantado((soltar) => { soltar(); return new Promise<string>((ok) => { terminar = ok; }); });
  assert.ok(r.adiantado);
  terminar("vídeo e pergunta saíram");
  assert.equal(await r.tarefa, "vídeo e pergunta saíram");
});
