import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { GET } from "./route";

const SEGREDO = "segredo-de-teste-com-24-caracteres";
let chamadas: string[] = [];
let caiu = false;

/** PostgREST de mentira com a fila vazia. */
const servidor = createServer((req, res) => {
  chamadas.push(`${req.method} ${new URL(req.url ?? "/", "http://x").pathname.replace("/rest/v1/", "")}`);
  req.resume().on("end", () => {
    res.writeHead(caiu ? 500 : 200, { "content-type": "application/json" }).end(caiu ? '{"message":"falhou em https://loja-exemplo.com.br"}' : "[]");
  });
});
before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
});
after(() => {
  servidor.closeAllConnections();
  servidor.close();
});
beforeEach(() => {
  process.env.CRON_SECRET = SEGREDO;
  [chamadas, caiu] = [[], false];
});
const pedido = (authorization = `Bearer ${SEGREDO}`) => new Request("https://app.girumo.test/api/cron/fotos", { headers: { authorization } });

test("sem o segredo certo: 401 e nada é lido", async () => {
  for (const a of ["", "Bearer outro-segredo-com-mais-de-24-caracteres", SEGREDO]) assert.equal((await GET(pedido(a))).status, 401);
  assert.deepEqual(chamadas, []);
});

test("fila vazia: uma chamada só", async () => {
  const r = await GET(pedido());
  assert.deepEqual([r.status, await r.json()], [200, { prontas: 0, recusadas: 0, adiadas: 0, erros: 0 }]);
  assert.deepEqual(chamadas, ["POST rpc/site_photo_claim"]);
});

test("banco fora do ar: 500 sem a mensagem no log nem na resposta", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  caiu = true;
  const r = await GET(pedido());
  assert.deepEqual([r.status, await r.json()], [500, { error: "falhou" }]);
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map((c) => c.arguments)), /loja-exemplo/);
});

test("a cada 5 minutos, no vercel.json", () => {
  const crons = JSON.parse(readFileSync(new URL("../../../../../vercel.json", import.meta.url), "utf8")).crons as { path: string; schedule: string }[];
  assert.deepEqual(crons.filter((c) => c.path === "/api/cron/fotos").map((c) => c.schedule), ["*/5 * * * *"]);
});
