import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { AGENDA_DA_FAXINA } from "@/lib/jornada/vendas/rodada";

import { GET } from "./route";

const SEGREDO = "segredo-de-teste-com-24-caracteres";
const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
let chamadas: string[] = [];
let ligadas: string[] = [];
let foraDoAr: string[] = [];

/** PostgREST de mentira: nenhuma loja tem Bling nem venda; `foraDoAr` responde 500 com dado de pessoa na mensagem. */
const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const tabela = url.pathname.replace("/rest/v1/", "");
  chamadas.push(`${req.method} ${tabela}`);
  req.resume().on("end", () => {
    const responder = (status: number, dados: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(dados));
    if (foraDoAr.includes(tabela)) return responder(500, { message: "falhou para +5511900000000" });
    if (tabela === "tenant_settings") return responder(200, ligadas.map((tenant_id) => ({ tenant_id })));
    if (tabela === "journey_sources") return responder(200, [{ source: "x", cursor: null, state: {} }]);
    if (tabela === "rpc/journey_clean") return responder(200, { eventos: 4 });
    return responder(200, []);
  });
});

before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
});
after(() => servidor.close());
beforeEach(() => {
  process.env.CRON_SECRET = SEGREDO;
  chamadas = [];
  ligadas = [];
  foraDoAr = [];
});

const pedido = (cabecalhos: Record<string, string> = {}) =>
  new Request("https://app.girumo.test/api/cron/jornada", { headers: { authorization: `Bearer ${SEGREDO}`, ...cabecalhos } });

test("sem o segredo certo: 401 e nada é lido", async () => {
  for (const authorization of ["", "Bearer outro-segredo-com-mais-de-24-caracteres", SEGREDO]) {
    assert.equal((await GET(pedido({ authorization }))).status, 401);
  }
  delete process.env.CRON_SECRET;
  assert.equal((await GET(pedido({ authorization: "Bearer " }))).status, 401);
  assert.deepEqual(chamadas, []);
});

test("nenhuma loja ligada: uma leitura só", async () => {
  const r = await GET(pedido());
  assert.deepEqual([r.status, await r.json()], [200, { ok: true, lojas: 0, feitas: {}, limpos: null, erros: 0 }]);
  assert.deepEqual(chamadas, ["GET tenant_settings"]);
});

test("loja ligada: as seis tarefas rodam, e a resposta só conta", async () => {
  ligadas = [LOJA];
  const r = await GET(pedido({ "x-vercel-cron-schedule": "*/5 * * * *" }));
  const corpo = await r.text();
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(corpo), { ok: true, lojas: 1, feitas: { bling: 0, yampi: 0, vendas: 0, credito: 0, conversoes: 0, reprocessar: 0 }, limpos: null, erros: 0 });
  assert.doesNotMatch(corpo, new RegExp(LOJA));
  assert.ok(!chamadas.includes("POST rpc/journey_clean"));
});

test("a agenda da faxina, igual à do vercel.json, só limpa", async () => {
  const crons = JSON.parse(readFileSync(new URL("../../../../../vercel.json", import.meta.url), "utf8")).crons as { path: string; schedule: string }[];
  assert.deepEqual(crons.filter((c) => c.path === "/api/cron/jornada").map((c) => c.schedule), ["*/5 * * * *", AGENDA_DA_FAXINA]);
  ligadas = [LOJA];
  const r = await GET(pedido({ "x-vercel-cron-schedule": AGENDA_DA_FAXINA }));
  assert.deepEqual((await r.json()).limpos, { eventos: 4 });
  assert.deepEqual(chamadas, ["POST rpc/journey_clean"]);
});

test("uma tarefa fora do ar: as outras rodam, 500, e nada de pessoa no log nem na resposta", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  ligadas = [LOJA];
  foraDoAr = ["bling_connections"];
  const r = await GET(pedido());
  const corpo = await r.text();
  assert.equal(r.status, 500);
  assert.equal(JSON.parse(corpo).erros, 1);
  assert.deepEqual(JSON.parse(corpo).feitas, { yampi: 0, vendas: 0, credito: 0, conversoes: 0, reprocessar: 0 });
  assert.doesNotMatch(corpo + JSON.stringify(log.mock.calls.map((c) => c.arguments)), /5511900000000/);
});

test("a lista de lojas fora do ar: 500 sem detalhe", async (t) => {
  t.mock.method(console, "error", () => {});
  foraDoAr = ["tenant_settings"];
  const r = await GET(pedido());
  assert.deepEqual([r.status, await r.json()], [500, { error: "falhou" }]);
});
