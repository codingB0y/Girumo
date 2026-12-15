import assert from "node:assert/strict";
import { test } from "node:test";

import type { ConversaoDoGoogle, ResultadoDoEnvio } from "@/lib/google/data-manager";

import { enviarConversaoDoChat, type DepsDaConversao, type ConversaoDoChat } from "./lead-google";

const L: ConversaoDoChat = {
  tenantId: "loja-a",
  sessaoId: "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d",
  eventId: "3f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b",
  quando: new Date("2026-12-15T12:00:00.000Z"),
  conta: "1234567890",
  conversao: "987654321",
  gclid: "Cj0KCQexemplo",
};

function cenario(o: { resposta?: ResultadoDoEnvio | Error; credencial?: boolean; marcar?: Error } = {}) {
  const envios: [ConversaoDoGoogle, boolean][] = [];
  const marcados: [string, string, string][] = [];
  const deps: DepsDaConversao = {
    temCredencial: () => o.credencial ?? true,
    enviar: async (c, validar) => {
      envios.push([c, validar]);
      if (o.resposta instanceof Error) throw o.resposta;
      return o.resposta ?? { ok: true, requestId: "r1" };
    },
    marcar: async (t, id, e) => {
      marcados.push([t, id, e]);
      if (o.marcar) throw o.marcar;
    },
  };
  return { deps, envios, marcados };
}

function sobLog<T>(f: () => Promise<T>): Promise<{ r: T; logs: string[] }> {
  const logs: string[] = [];
  const antes = console.warn;
  console.warn = (...a: unknown[]) => void logs.push(a.join(" "));
  return f().then((r) => ({ r, logs })).finally(() => (console.warn = antes));
}

test("enviado: manda o evento da sessão e carimba gads", async () => {
  const c = cenario();
  assert.equal(await enviarConversaoDoChat(L, c.deps), "enviado");
  assert.deepEqual(c.envios, [[{ conta: L.conta, conversao: L.conversao, transactionId: L.eventId, quando: L.quando, gclid: L.gclid }, false]]);
  assert.deepEqual(c.marcados, [[L.tenantId, L.sessaoId, "gads"]]);
});

test("sem conta, sem clique, sem credencial: nada sai, nada é carimbado", async () => {
  for (const [l, esperado, cred] of [
    [{ ...L, conta: null }, "sem_conta", true],
    [{ ...L, conversao: null }, "sem_conta", true],
    [{ ...L, gclid: null }, "sem_clique", true],
    [{ ...L, gclid: "  " }, "sem_clique", true],
    [L, "sem_credencial", false],
  ] as const) {
    const c = cenario({ credencial: cred });
    assert.equal(await enviarConversaoDoChat(l, c.deps), esperado);
    assert.deepEqual(c.envios, []);
    assert.deepEqual(c.marcados, []);
  }
});

test("falhou: recusa do Google ou erro lançado, sem carimbo, log sem o clique", async () => {
  for (const resposta of [{ ok: false, status: 403, erro: "sem permissão" } as const, new Error("boom")]) {
    const c = cenario({ resposta });
    const { r, logs } = await sobLog(() => enviarConversaoDoChat(L, c.deps));
    assert.equal(r, "falhou");
    assert.deepEqual(c.marcados, []);
    assert.ok(logs.length >= 1 && logs.every((x) => x.startsWith("[chat/gads] loja-a:")));
    assert.ok(logs.every((x) => !x.includes(L.gclid ?? "") && !x.includes("1234567890")));
  }
});

test("falha no carimbo não vira falhou", async () => {
  const c = cenario({ marcar: new Error("banco fora") });
  const { r, logs } = await sobLog(() => enviarConversaoDoChat(L, c.deps));
  assert.equal(r, "enviado");
  assert.ok(logs[0].startsWith("[chat/gads] loja-a:"));
});

test("aceita: loga o pedido do Google, sem clique nem conta", async () => {
  const c = cenario({ resposta: { ok: true, requestId: "req-abc" } });
  const originalLog = console.log;
  const logs: string[] = [];
  console.log = (...a: unknown[]) => void logs.push(a.join(" "));
  try {
    assert.equal(await enviarConversaoDoChat(L, c.deps), "enviado");
  } finally {
    console.log = originalLog;
  }
  assert.deepEqual(logs, ["[chat/gads] loja-a: conversão aceita (pedido req-abc)"]);
});
