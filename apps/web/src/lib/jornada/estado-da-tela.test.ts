import assert from "node:assert/strict";
import { test } from "node:test";

import { ehEstadoDaJornada, perguntarEstado } from "./estado-da-tela";

const responde = (corpo: unknown, status = 200) => async () => Response.json(corpo, { status });

test("respostas tortas não viram estado", () => {
  assert.equal(ehEstadoDaJornada({ enabled: true, temVisita: false }), true);
  assert.equal(ehEstadoDaJornada({ enabled: false }), true);
  assert.equal(ehEstadoDaJornada({ enabled: "sim" }), false);
  assert.equal(ehEstadoDaJornada({ enabled: true }), false);
});

test("resposta boa não é falha", async () => {
  assert.deepEqual(await perguntarEstado(responde({ enabled: true, temVisita: true })), {
    estado: { enabled: true, temVisita: true }, falhou: false,
  });
});

test("erro, corpo torto e rede fora valem desligada, marcada como falha", async () => {
  const desligada = { estado: { enabled: false }, falhou: true };
  assert.deepEqual(await perguntarEstado(responde({ enabled: true, temVisita: true }, 500)), desligada);
  assert.deepEqual(await perguntarEstado(responde({ x: 1 })), desligada);
  assert.deepEqual(await perguntarEstado(async () => { throw new Error("rede"); }), desligada);
});

test("sem resposta no prazo vale desligada", async () => {
  const mudo = (_url: string, init?: RequestInit) =>
    new Promise<Response>((_ok, falha) => init?.signal?.addEventListener("abort", () => falha(new Error("abort"))));
  // O relógio do `AbortSignal.timeout` não segura o processo do teste: este segura.
  const vivo = setTimeout(() => {}, 2_000);
  assert.deepEqual(await perguntarEstado(mudo, 20), { estado: { enabled: false }, falhou: true });
  clearTimeout(vivo);
});
