import test from "node:test";
import assert from "node:assert/strict";

import { limparRelatorio } from "./relatorio-limpo";

type Solto = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const limpar = (evento: unknown): Solto => limparRelatorio(evento) as Solto;

const quadro = { filename: "app:///_next/server/app/api/x/route.js", function: "findAuthUserByEmail", lineno: 10, colno: 5, in_app: true };

test("do pedido saem só método, endereço e poucos cabeçalhos", () => {
  const { request } = limpar({
    request: {
      method: "POST",
      url: "https://app.exemplo.test/api/x?email=abacaxi#abacaxi",
      query_string: "email=abacaxi",
      data: '{"legalVersion":"abacaxi"}',
      cookies: { s: "abacaxi" },
      env: { REMOTE_ADDR: "abacaxi" },
      headers: {
        "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 Chrome/131.0.0.0", host: "app.exemplo.test", "x-tenant-id": "abc",
        referer: "https://x.test/abacaxi", authorization: "abacaxi", cookie: "abacaxi", "x-hub-signature-256": "abacaxi",
        "x-vercel-ip-city": "abacaxi", "x-girumo-ip": "abacaxi", "x-forwarded-for": "abacaxi", "x-inventado": "abacaxi",
      },
    },
  });
  assert.deepEqual(request, {
    method: "POST",
    url: "https://app.exemplo.test/api/x",
    headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0 Chrome/131.0.0.0", host: "app.exemplo.test", "x-tenant-id": "abc" },
  });
});

test("campo que o SDK inventar não sai, nem user", () => {
  const limpo = limpar({ event_id: "e1", user: { email: "abacaxi" }, novidade: "abacaxi", spans: ["abacaxi"], sdkProcessingMetadata: { a: "abacaxi" } });
  assert.deepEqual(limpo, { event_id: "e1" });
});

test("o erro sai com tipo, pilha e texto mascarado, e a causa também", () => {
  const { exception } = limpar({
    exception: {
      values: [
        { type: "Error", value: "conta fulana@exemplo.com", mechanism: { type: "generic", handled: false, data: { x: "abacaxi" } }, stacktrace: { frames: [{ ...quadro, vars: { senha: "abacaxi" }, context_line: "  throw e;" }] } },
        { type: "PostgrestError", value: "Key (email)=(abacaxi) already exists.", stacktrace: { frames: [{ ...quadro, filename: "https://app.exemplo.test/login?e=abacaxi" }] } },
      ],
    },
  });
  assert.doesNotMatch(JSON.stringify(exception), /abacaxi|fulana/);
  assert.deepEqual(exception.values[0].stacktrace.frames, [{ ...quadro, context_line: "  throw e;" }]);
  assert.deepEqual(exception.values[0].mechanism, { type: "generic", handled: false });
  assert.equal(exception.values[1].type, "PostgrestError");
  assert.equal(exception.values[1].stacktrace.frames[0].filename, "https://app.exemplo.test/login");
});

test("dos passos de antes do erro ficam método, status e endereço sem busca", () => {
  const { breadcrumbs } = limpar({
    breadcrumbs: [
      { timestamp: 1, type: "http", category: "http", data: { url: "https://b.test/rest/v1/leads", "http.query": "?email=eq.abacaxi", "http.fragment": "#abacaxi", "http.method": "GET", status_code: 200 } },
      { category: "fetch", data: { method: "GET", url: "/api/x?abacaxi", status_code: 500, response_body_size: 3, __span: "abacaxi" } },
      { category: "console", level: "error", message: "falhou para fulana@exemplo.com", data: { logger: "console", arguments: ["abacaxi", { a: "abacaxi" }] } },
      { category: "navigation", data: { from: "/reset-password#token_hash=abacaxi", to: "/login?x=abacaxi" } },
      { category: "ui.click", message: 'div.h-[44px] > button#abrir.btn[aria-label="Abrir conversa com Abacaxi > "x""][type="button"] > svg' },
      { category: "ui.click", message: 'button.btn[type="button"][aria-label="Abrir conversa com Abaca' },
      "torto",
      null,
    ],
  });
  assert.doesNotMatch(JSON.stringify(breadcrumbs), /abaca|fulana/i);
  assert.deepEqual(breadcrumbs[0], { timestamp: 1, type: "http", category: "http", data: { url: "https://b.test/rest/v1/leads", "http.method": "GET", status_code: 200 } });
  assert.deepEqual(breadcrumbs[1].data, { method: "GET", url: "/api/x", status_code: 500, response_body_size: 3 });
  assert.equal(breadcrumbs[2].message, "falhou para [Filtrado]");
  assert.deepEqual(breadcrumbs[3].data, { from: "/reset-password", to: "/login" });
  assert.match(breadcrumbs[4].message, /^div\.h-\[44px\] > button#abrir\.btn/);
});

test("extra: o que foi lançado sem ser Error sai mascarado, e campo desconhecido só com o nome", () => {
  const { extra } = limpar({
    extra: {
      __serialized__: { code: "23505", message: "duplicate key", details: "Key (email)=(abacaxi) already exists.", hint: null, status: 409, cliente: "Abacaxi", lista: ["abacaxi", { apelido: "abacaxi" }, 3], telefone: 11988880001, senha: 123, "Fulana Tal": 1 },
      "fulana@exemplo.com": 1,
    },
  });
  assert.doesNotMatch(JSON.stringify(extra), /abacaxi|fulana|98888|123\b/i);
  assert.equal(extra.__serialized__.code, "23505");
  assert.equal(extra.__serialized__.status, 409);
  assert.equal(extra.__serialized__.message, "duplicate key");
  assert.deepEqual(extra.__serialized__.lista, ["[Filtrado]", { apelido: "[Filtrado]" }, 3]);
});

test("contextos: só os conhecidos, com a rota e sem a busca", () => {
  const { contexts, transaction, tags } = limpar({
    transaction: "GET /rastreio/loja/abacaxi",
    tags: { runtime: "node", context: "worker", quem: "fulana@exemplo.com" },
    contexts: {
      trace: { trace_id: "0123456789abcdef0123456789abcdef", span_id: "0123456789abcdef", data: { "http.url": "abacaxi" } },
      nextjs: { request_path: "/api/x?email=abacaxi", router_path: "/api/x", router_kind: "App Router", route_type: "route" },
      runtime: { name: "node", version: "v22.24.0" },
      device: { memory_size: 16868573184 },
      react: { componentStack: "at Page (https://app.exemplo.test/p?x=abacaxi)" },
      inventado: { a: "abacaxi" },
    },
  });
  assert.doesNotMatch(JSON.stringify([contexts, transaction, tags]), /abacaxi|fulana/);
  assert.deepEqual(contexts.trace, { trace_id: "0123456789abcdef0123456789abcdef", span_id: "0123456789abcdef" });
  assert.deepEqual(contexts.nextjs, { request_path: "/api/x", router_path: "/api/x", router_kind: "App Router", route_type: "route" });
  assert.deepEqual(contexts.runtime, { name: "node", version: "v22.24.0" });
  assert.equal(contexts.device.memory_size, 16868573184);
  assert.equal(contexts.inventado, undefined);
  assert.equal(tags.runtime, "node");
  assert.equal(tags.context, "worker");
});

test("relatório torto não lança, e sai sempre um objeto", () => {
  const volta: Solto = {};
  volta.extra = { volta };
  for (const torto of [null, undefined, "abacaxi", 3, [], {}, volta, { request: null, exception: 3, breadcrumbs: {}, contexts: [], extra: "abacaxi" }, { request: { url: 3, headers: null, data: "abacaxi" } }, { exception: { values: [null, 3, { stacktrace: 3 }, { stacktrace: { frames: [null] } }] } }]) {
    const limpo = limpar(torto);
    assert.equal(typeof limpo, "object");
    assert.ok(limpo);
    assert.doesNotMatch(JSON.stringify(limpo), /abacaxi/);
  }
});

test("filtro que quebra manda o mínimo: tipo, pilha e rota, e nunca o relatório inteiro", () => {
  const evento: Solto = {
    event_id: "e1", level: "error", platform: "node", environment: "production", transaction: "POST /api/x", message: "abacaxi",
    exception: { values: [{ type: "TypeError", value: "abacaxi", stacktrace: { frames: [{ ...quadro, vars: { a: "abacaxi" } }] } }] },
    extra: { a: "abacaxi" }, request: { data: "abacaxi" },
  };
  Object.defineProperty(evento.request, "headers", { enumerable: true, get() { throw new Error("abacaxi"); } });
  const limpo = limpar(evento);
  assert.doesNotMatch(JSON.stringify(limpo), /abacaxi/);
  assert.equal(limpo.exception.values[0].type, "TypeError");
  assert.deepEqual(limpo.exception.values[0].stacktrace.frames, [quadro]);
  assert.equal(limpo.transaction, "POST /api/x");
  assert.deepEqual(limpo.tags, { filtro: "quebrou" });

  const hostil = new Proxy({}, { get() { throw new Error("abacaxi"); }, ownKeys() { throw new Error("abacaxi"); } });
  assert.deepEqual(limpar(hostil), { tags: { filtro: "quebrou" } });
});
