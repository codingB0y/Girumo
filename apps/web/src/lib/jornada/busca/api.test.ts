import assert from "node:assert/strict";
import { test } from "node:test";

import { candidatas, consultar, ErroDaBusca, lerPropriedade, type TipoDeErroDaBusca } from "./api";

const PROP = "sc-domain:loja-exemplo.com.br";
const ENC = "sc-domain%3Aloja-exemplo.com.br";

function google(responder: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const pedidos: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    pedidos.push({ url, init });
    return responder(url, init);
  }) as unknown as typeof fetch;
  return { f, pedidos };
}
const linhas = (n: number) => ({ rows: Array.from({ length: n }, (_, i) => ({ keys: [`k${i}`], clicks: 1, impressions: 2, ctr: 0.5, position: 3 })) });
const erro = (status: number, corpo: object) => () => Response.json({ error: { message: "mensagem-do-google", ...corpo } }, { status });
const tipo = (t: TipoDeErroDaBusca) => (e: unknown) => e instanceof ErroDaBusca && e.tipo === t && !/mensagem-do-google|token-secreto/.test(`${e.message}${e.stack}`);

test("candidatas: domínio e os quatro prefixos, nunca o domínio acima", () => {
  assert.deepEqual(candidatas("shop.loja-exemplo.com.br"), [
    "sc-domain:shop.loja-exemplo.com.br",
    "https://www.shop.loja-exemplo.com.br/",
    "https://shop.loja-exemplo.com.br/",
    "http://www.shop.loja-exemplo.com.br/",
    "http://shop.loja-exemplo.com.br/",
  ]);
});

test("lerPropriedade: com permissão sim; sem usuário verificado, 403 ou 404 não", async () => {
  const g = google(() => Response.json({ siteUrl: PROP, permissionLevel: "siteRestrictedUser" }));
  assert.equal(await lerPropriedade("token-secreto", PROP, g.f), true);
  assert.equal(g.pedidos[0].url, `https://www.googleapis.com/webmasters/v3/sites/${ENC}`);
  assert.equal(new Headers(g.pedidos[0].init.headers).get("authorization"), "Bearer token-secreto");
  assert.ok(g.pedidos[0].init.signal);
  for (const r of [() => Response.json({ permissionLevel: "siteUnverifiedUser" }), erro(403, {}), erro(404, {})]) {
    assert.equal(await lerPropriedade("t", PROP, google(r).f), false);
  }
  await assert.rejects(lerPropriedade("t", PROP, google(erro(429, {})).f), tipo("limite"));
  await assert.rejects(lerPropriedade("t", PROP, google(() => new Response("lixo")).f), tipo("outro"));
});

test("cada falha do Google tem um tipo, e a mensagem dele não sai", async () => {
  const casos: [TipoDeErroDaBusca, () => Response | Promise<Response>][] = [
    ["limite", erro(429, {})],
    ...["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "dailyLimitExceeded"].map(
      (reason): [TipoDeErroDaBusca, () => Response] => ["limite", erro(403, { errors: [{ reason }] })],
    ),
    ["api_desligada", erro(403, { errors: [{ reason: "accessNotConfigured" }] })],
    ["api_desligada", erro(403, { details: [{ reason: "SERVICE_DISABLED" }] })],
    ["sem_acesso", erro(403, { errors: [{ reason: "forbidden" }] })],
    ["sem_acesso", () => new Response("html", { status: 403 })],
    ["sem_acesso", erro(404, {})],
    ["transitorio", erro(503, {})],
    ["transitorio", () => Promise.reject(new Error("rede token-secreto"))],
    ["transitorio", () => Promise.reject(new DOMException("tempo", "TimeoutError"))],
    ["outro", erro(401, {})],
    ["outro", erro(400, {})],
    ["outro", () => new Response("lixo", { status: 200 })],
    ["outro", () => Response.json({ rows: [{ keys: "x" }] })],
    ["outro", () => Response.json({ rows: [{ keys: ["a", "b"], clicks: 1, impressions: 1, position: 1 }] })],
  ];
  for (const [t, r] of casos) await assert.rejects(consultar("token-secreto", PROP, "2026-12-20", ["page"], google(r).f), tipo(t), t);
});

test("consultar: um dia, só web, dado final; sem rows é vazio", async () => {
  const g = google(() => Response.json({ responseAggregationType: "byPage" }));
  assert.deepEqual(await consultar("t", PROP, "2026-12-20", ["page", "query"], g.f), []);
  assert.equal(g.pedidos[0].url, `https://www.googleapis.com/webmasters/v3/sites/${ENC}/searchAnalytics/query`);
  assert.equal(g.pedidos[0].init.method, "POST");
  assert.deepEqual(JSON.parse(String(g.pedidos[0].init.body)), {
    startDate: "2026-12-20", endDate: "2026-12-20", dimensions: ["page", "query"], type: "web", rowLimit: 25000, startRow: 0,
  });
});

test("consultar: exatamente 25.000 linhas pede a página seguinte", async () => {
  let n = 0;
  const g = google(() => Response.json(n++ === 0 ? linhas(25000) : {}));
  assert.equal((await consultar("t", PROP, "2026-12-20", ["page"], g.f)).length, 25000);
  assert.deepEqual(g.pedidos.map((p) => JSON.parse(String(p.init.body)).startRow), [0, 25000]);
});

test("consultar: oito páginas cheias lançam, sem cortar em silêncio", async () => {
  const cheia = JSON.stringify(linhas(25000));
  const g = google(() => new Response(cheia));
  await assert.rejects(consultar("t", PROP, "2026-12-20", ["page"], g.f), tipo("outro"));
  assert.equal(g.pedidos.length, 8);
});
