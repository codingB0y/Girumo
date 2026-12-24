import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { AGENDA_DA_FAXINA } from "@/lib/jornada/vendas/rodada";

import { GET } from "./route";

const SEGREDO = "segredo-de-teste-com-24-caracteres";
const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const AGENDA = "17 3,9,15,21 * * *";
let chamadas: string[] = [];
let ligadas: string[] = [];
let foraDoAr: string[] = [];

/** PostgREST de mentira: a loja escolheu a conta, e o Google já pediu para conectar de novo (nenhuma chamada a ele). */
const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const tabela = url.pathname.replace("/rest/v1/", "");
  chamadas.push(`${req.method} ${tabela}`);
  req.resume().on("end", () => {
    const responder = (status: number, dados: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(dados));
    if (foraDoAr.includes(tabela)) return responder(500, { message: "falhou para pessoa@exemplo.com.br" });
    if (tabela === "tenant_settings") return responder(200, ligadas.map((tenant_id) => ({ tenant_id })));
    if (tabela === "journey_sources") return responder(200, [{ source: "x", cursor: null, state: {} }]);
    if (tabela === "googleads_connections") {
      // A lista de lojas vem em vetor; a conexão de uma loja, em objeto (`maybeSingle`).
      return responder(200, [{ tenant_id: LOJA, status: "reautorizar", refresh_token_enc: "v1.selado", customer_id: "1000000001" }]);
    }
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
  process.env.INTEGRATIONS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  process.env.GOOGLE_OAUTH_CLIENT_ID = "cliente-exemplo.apps.googleusercontent.com";
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = "segredo-exemplo";
  delete process.env.ZERNIO_API_KEY;
  chamadas = [];
  ligadas = [];
  foraDoAr = [];
});

const pedido = (cabecalhos: Record<string, string> = {}) =>
  new Request("https://app.girumo.test/api/cron/anuncios", {
    headers: { authorization: `Bearer ${SEGREDO}`, "x-vercel-cron-schedule": AGENDA, ...cabecalhos },
  });

test("sem o segredo certo: 401 e nada é lido", async () => {
  for (const authorization of ["", "Bearer outro-segredo-com-mais-de-24-caracteres", SEGREDO]) {
    assert.equal((await GET(pedido({ authorization }))).status, 401);
  }
  delete process.env.CRON_SECRET;
  assert.equal((await GET(pedido({ authorization: "Bearer " }))).status, 401);
  assert.deepEqual(chamadas, []);
});

test("sem a chave ou sem as credenciais do Google: 200 e o banco não é lido", async () => {
  ligadas = [LOJA];
  for (const falta of ["INTEGRATIONS_ENCRYPTION_KEY", "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET"]) {
    const valor = process.env[falta];
    delete process.env[falta];
    const r = await GET(pedido());
    assert.deepEqual([r.status, await r.json()], [200, { ok: true, pulado: "indisponivel" }], falta);
    process.env[falta] = valor;
  }
  assert.deepEqual(chamadas, []);
});

test("nenhuma loja ligada: uma leitura só", async () => {
  const r = await GET(pedido());
  assert.deepEqual([r.status, await r.json()], [200, { ok: true, lojas: 0, feitas: {}, limpos: null, erros: 0 }]);
  assert.deepEqual(chamadas, ["GET tenant_settings"]);
});

test("loja ligada: as duas tarefas rodam, e a resposta só conta", async () => {
  ligadas = [LOJA];
  const r = await GET(pedido());
  const corpo = await r.text();
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(corpo), { ok: true, lojas: 1, feitas: { google_ads: 0, google_palavras: 0 }, limpos: null, erros: 0 });
  assert.doesNotMatch(corpo, new RegExp(LOJA));
  assert.ok(chamadas.includes("PATCH ad_accounts"), "a conta fica marcada para reautorizar");
});

test("vercel.json: uma agenda só, quatro vezes por dia, que não é a da faxina", () => {
  const crons = JSON.parse(readFileSync(new URL("../../../../../vercel.json", import.meta.url), "utf8")).crons as { path: string; schedule: string }[];
  assert.deepEqual(crons.filter((c) => c.path === "/api/cron/anuncios").map((c) => c.schedule), [AGENDA]);
  assert.notEqual(AGENDA, AGENDA_DA_FAXINA);
});

test("banco fora do ar: 500, sem dado de pessoa no log nem na resposta", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  ligadas = [LOJA];
  foraDoAr = ["ad_accounts"];
  const umaLoja = await GET(pedido());
  const corpo = await umaLoja.text();
  assert.equal(umaLoja.status, 500);
  assert.equal(JSON.parse(corpo).erros, 2);
  foraDoAr = ["tenant_settings"];
  const lista = await GET(pedido());
  assert.deepEqual([lista.status, await lista.json()], [500, { error: "falhou" }]);
  assert.doesNotMatch(corpo + JSON.stringify(log.mock.calls.map((c) => c.arguments)), /pessoa@exemplo/);
});

test("sem as credenciais do Google, a Meta roda assim mesmo; e nenhuma loja conectada responde 200", async () => {
  process.env.ZERNIO_API_KEY = "chave-de-teste";
  delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  delete process.env.INTEGRATIONS_ENCRYPTION_KEY;
  const r = await GET(pedido());
  assert.deepEqual([r.status, await r.json()], [200, { ok: true, lojas: 0, feitas: {}, limpos: null, erros: 0 }]);
  assert.deepEqual(chamadas, ["GET tenant_settings"]);
});

test("com as duas, cada uma lista as suas lojas; a da Meta falhar não segura o Google", async (t) => {
  t.mock.method(console, "error", () => {});
  process.env.ZERNIO_API_KEY = "chave-de-teste";
  ligadas = [LOJA];
  foraDoAr = ["meta_ads_connections"];
  const r = await GET(pedido());
  assert.equal(r.status, 500);
  assert.deepEqual((await r.json()).feitas, { google_ads: 0, google_palavras: 0 });
});
