import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { motivoDeOutroSite, recusarOutroSite } from "./outro-site";

const HOST = "app.exemplo.test";
const pedido = (headers: Record<string, string>) => new Request(`https://${HOST}/api/x`, { method: "POST", headers: { host: HOST, ...headers }, body: "{}" });

test("do próprio site, ou sem cabeçalho nenhum, passa", () => {
  for (const headers of [
    {},
    { "sec-fetch-site": "same-origin" },
    { origin: `https://${HOST}` },
    { "sec-fetch-site": "same-origin", origin: `https://${HOST}` },
    { host: "APP.exemplo.test", origin: `https://${HOST}` },
    { host: "localhost:3000", origin: "http://localhost:3000" },
  ] as Record<string, string>[]) assert.equal(motivoDeOutroSite(pedido(headers)), null, JSON.stringify(headers));
});

test("de outro site é recusado, e o motivo diz qual cabeçalho contou", () => {
  for (const [headers, motivo] of [
    [{ "sec-fetch-site": "cross-site" }, "sec-fetch-site"],
    [{ "sec-fetch-site": "same-site", origin: `https://${HOST}` }, "sec-fetch-site"],
    [{ "sec-fetch-site": "none" }, "sec-fetch-site"],
    [{ origin: "https://outro.test" }, "origin"],
    [{ origin: "https://www.exemplo.test" }, "origin"],
    [{ origin: `https://${HOST}:8443` }, "origin"],
    [{ origin: "null" }, "origin"],
    [{ "sec-fetch-site": "same-origin", origin: "https://outro.test" }, "origin"],
  ] as const) assert.equal(motivoDeOutroSite(pedido(headers)), motivo, JSON.stringify(headers));
});

test("a recusa é 403 com frase para a tela, e o log leva só a rota, o motivo e o host do Origin", async (t: TestContext) => {
  const avisos = t.mock.method(console, "warn", () => {});
  const pessoa = { "x-forwarded-for": "203.0.113.9" };
  const recusa = recusarOutroSite(pedido({ ...pessoa, "sec-fetch-site": "cross-site", origin: "https://outro.test/caminho?email=a@b.test" }), "login");
  assert.equal(recusa?.status, 403);
  assert.deepEqual(await recusa?.json(), { error: "Este pedido veio de outro site. Abra a página da Girumo e tente de novo." });
  recusarOutroSite(pedido({ ...pessoa, origin: "null" }), "cadastro");
  recusarOutroSite(pedido({ ...pessoa, "sec-fetch-site": "cross-site" }), "login");
  assert.equal(recusarOutroSite(pedido(pessoa), "login"), null);
  assert.deepEqual(avisos.mock.calls.map((c) => c.arguments), [
    ["[auth] login recusado: pedido de outro site (sec-fetch-site), origem outro.test"],
    ["[auth] cadastro recusado: pedido de outro site (origin), origem ilegível"],
    ["[auth] login recusado: pedido de outro site (sec-fetch-site), origem ausente"],
  ]);
});
