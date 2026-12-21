import assert from "node:assert/strict";
import { test } from "node:test";

import { corpoDaConversao, enviarConversao } from "./data-manager";

const ENTRADA = {
  conta: "1234567890",
  conversao: "987654321",
  transactionId: "3f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b",
  quando: new Date("2026-12-15T12:00:00.500Z"),
  gclid: "Cj0KCQexemplo",
};

test("corpo: exatamente o contrato, só o id do clique, sem dado da pessoa", () => {
  assert.deepEqual(corpoDaConversao(ENTRADA, false), {
    destinations: [{ operatingAccount: { accountType: "GOOGLE_ADS", accountId: "1234567890" }, productDestinationId: "987654321" }],
    events: [
      {
        transactionId: ENTRADA.transactionId,
        eventTimestamp: "2026-12-15T12:00:00.500Z",
        eventSource: "WEB",
        adIdentifiers: { gclid: "Cj0KCQexemplo" },
      },
    ],
    validateOnly: false,
  });
  assert.equal(corpoDaConversao(ENTRADA, true).validateOnly, true);
});

function com(resposta: () => Response | Promise<Response>) {
  const pedidos: { url: string; init: RequestInit }[] = [];
  const fetchFalso = (async (url: string, init: RequestInit) => {
    pedidos.push({ url, init });
    return resposta();
  }) as unknown as typeof fetch;
  return { pedidos, deps: { fetch: fetchFalso, token: async () => "token-secreto" } };
}

test("envio: 200 devolve o requestId; Bearer, host fixo e tempo limite", async () => {
  const c = com(() => new Response(JSON.stringify({ requestId: "req-1" }), { status: 200 }));
  assert.deepEqual(await enviarConversao(ENTRADA, false, c.deps), { ok: true, requestId: "req-1" });
  assert.equal(c.pedidos[0].url, "https://datamanager.googleapis.com/v1/events:ingest");
  assert.equal(c.pedidos[0].init.method, "POST");
  const h = new Headers(c.pedidos[0].init.headers);
  assert.equal(h.get("authorization"), "Bearer token-secreto");
  assert.equal(h.get("content-type"), "application/json");
  assert.ok(c.pedidos[0].init.signal);
  assert.deepEqual(JSON.parse(String(c.pedidos[0].init.body)), corpoDaConversao(ENTRADA, false));
});

test("envio: 403 devolve status e a mensagem do Google cortada em 300 caracteres", async () => {
  const c = com(() => new Response(JSON.stringify({ error: { message: "x".repeat(500) } }), { status: 403 }));
  const r = await enviarConversao(ENTRADA, false, c.deps);
  assert.deepEqual(r, { ok: false, status: 403, erro: "x".repeat(300) });
});

test("envio: ids do pedido somem da mensagem antes do corte; corpo que não é JSON vira só o status", async () => {
  const msg = `${"y".repeat(290)} gclid ${ENTRADA.gclid} conta ${ENTRADA.conta} conv ${ENTRADA.conversao}`;
  const r = await enviarConversao(ENTRADA, false, com(() => new Response(JSON.stringify({ error: { message: msg } }), { status: 400 })).deps);
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(!r.erro.includes("Cj0K") && !r.erro.includes("1234567890") && !r.erro.includes("987654321"));
  const html = await enviarConversao(ENTRADA, false, com(() => new Response("<html>1234567890</html>", { status: 502 })).deps);
  assert.deepEqual(html, { ok: false, status: 502, erro: "HTTP 502" });
});

test("envio: rede caída, sem token e corpo ilegível não lançam", async () => {
  const rede = com(() => {
    throw new Error("ECONNRESET");
  });
  assert.deepEqual(await enviarConversao(ENTRADA, false, rede.deps), { ok: false, status: 0, erro: "ECONNRESET" });
  const semToken = com(() => new Response("{}"));
  const r = await enviarConversao(ENTRADA, false, { ...semToken.deps, token: async () => null });
  assert.deepEqual(r, { ok: false, status: 0, erro: "sem credencial do Google", semToken: true });
  assert.equal(semToken.pedidos.length, 0);
  const lixo = com(() => new Response("<html>", { status: 502 }));
  const r2 = await enviarConversao(ENTRADA, false, lixo.deps);
  assert.equal(r2.ok, false);
});

test("com conta gerente: loginAccount no destino; sem ela, o corpo não muda", () => {
  assert.deepEqual(corpoDaConversao({ ...ENTRADA, loginConta: "0987654321" }, false).destinations, [
    {
      operatingAccount: { accountType: "GOOGLE_ADS", accountId: "1234567890" },
      loginAccount: { accountType: "GOOGLE_ADS", accountId: "0987654321" },
      productDestinationId: "987654321",
    },
  ]);
  assert.ok(!("loginAccount" in corpoDaConversao({ ...ENTRADA, loginConta: null }, false).destinations[0]));
});

test("a conta gerente também some da mensagem de erro", async () => {
  const c = com(() => new Response(JSON.stringify({ error: { message: "gerente 0987654321 recusada" } }), { status: 403 }));
  const r = await enviarConversao({ ...ENTRADA, loginConta: "0987654321" }, false, c.deps);
  assert.deepEqual(r, { ok: false, status: 403, erro: "gerente [id] recusada" });
});
