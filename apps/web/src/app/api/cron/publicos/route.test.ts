import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { AGENDA_DA_FAXINA } from "@/lib/jornada/vendas/rodada";

import { GET } from "./route";

const SEGREDO = "segredo-de-teste-com-24-caracteres";
const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const DESLIGADA = "aaaaaaaa-0000-4000-8000-000000000002";
let chamadas: string[] = [];
let ligadas: string[] = [];
let comSaida: string[] = [];
let foraDoAr: string[] = [];

/** PostgREST de mentira: nenhuma lista ligada. `foraDoAr` responde 500 com dado de pessoa na mensagem. */
const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const tabela = url.pathname.replace("/rest/v1/", "");
  chamadas.push(`${req.method} ${tabela}`);
  req.resume().on("end", () => {
    const responder = (status: number, dados: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(dados));
    if (foraDoAr.includes(tabela)) return responder(500, { message: "falhou para +5511900000000" });
    if (tabela === "tenant_settings") {
      const uma = url.searchParams.get("tenant_id")?.replace("eq.", "");
      return responder(200, uma ? [{ journey_enabled: ligadas.includes(uma) }] : ligadas.map((tenant_id) => ({ tenant_id })));
    }
    if (tabela === "rpc/audience_stores") return responder(200, comSaida);
    if (tabela === "rpc/audience_clean") return responder(200, 0);
    if (tabela === "journey_sources") return responder(200, [{ source: "x", cursor: null, state: {} }]);
    if (tabela === "journey_sites") return responder(200, [{ tenant_id: LOJA, site_key: "gs_x", consent: {}, allowed_domains: [], checkout_hosts: [], own_keys: [], custom_funnels: [], muted_alerts: {}, window_days: 90 }]);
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
  [chamadas, ligadas, comSaida, foraDoAr] = [[], [], [], []];
});
const pedido = (authorization = `Bearer ${SEGREDO}`) => new Request("https://app.girumo.test/api/cron/publicos", { headers: { authorization } });

test("sem o segredo certo: 401 e nada é lido", async () => {
  for (const a of ["", "Bearer outro-segredo-com-mais-de-24-caracteres", SEGREDO]) assert.equal((await GET(pedido(a))).status, 401);
  assert.deepEqual(chamadas, []);
});

test("nenhuma loja: duas leituras e fim", async () => {
  const r = await GET(pedido());
  assert.deepEqual([r.status, await r.json()], [200, { ok: true, lojas: 0, feitas: {}, limpos: null, erros: 0 }]);
  assert.deepEqual(chamadas, ["GET tenant_settings", "POST rpc/audience_stores"]);
});

test("a loja que desligou a Jornada com saída pendente continua na rodada, e não é contada", async () => {
  comSaida = [DESLIGADA];
  const corpo = await (await GET(pedido())).text();
  assert.deepEqual(JSON.parse(corpo), { ok: true, lojas: 1, feitas: { publicos: 0 }, limpos: null, erros: 0 });
  assert.ok(!chamadas.includes("POST audiences") && !chamadas.includes("POST rpc/audience_page") && chamadas.includes("POST rpc/audience_clean"));
  assert.doesNotMatch(corpo, /aaaaaaaa/);
});

test("banco fora do ar: 500, e nada de pessoa no log nem na resposta", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  ligadas = [LOJA];
  foraDoAr = ["audiences"];
  const r = await GET(pedido());
  const corpo = await r.text();
  assert.deepEqual([r.status, JSON.parse(corpo).erros], [500, 1]);
  foraDoAr = ["tenant_settings"];
  assert.deepEqual(await (await GET(pedido())).json(), { error: "falhou" });
  assert.doesNotMatch(corpo + JSON.stringify(log.mock.calls.map((c) => c.arguments)), /5511900000000/);
});

test("de hora em hora, no vercel.json, e nunca na agenda que só faz a faxina", () => {
  const crons = JSON.parse(readFileSync(new URL("../../../../../vercel.json", import.meta.url), "utf8")).crons as { path: string; schedule: string }[];
  const [agenda, ...outras] = crons.filter((c) => c.path === "/api/cron/publicos").map((c) => c.schedule);
  assert.match(agenda, /^\d{1,2} \* \* \* \*$/);
  assert.notEqual(agenda, AGENDA_DA_FAXINA);
  assert.deepEqual(outras, []);
});
