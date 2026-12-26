// apps/web/src/lib/stores/tenant-settings-jornada.test.ts
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import type * as Store from "./tenant-settings";

/** PostgREST falso: a query é a de produção, só a rede é trocada. */

type Pedido = { metodo: string; url: URL; prefer: string; corpo: unknown };
const pedidos: Pedido[] = [];
let status = 200;
let linhas: unknown[] = [];

const postgrest = createServer((req, res) => {
  const partes: Buffer[] = [];
  req.on("data", (p: Buffer) => partes.push(p));
  req.on("end", () => {
    const texto = Buffer.concat(partes).toString();
    pedidos.push({
      metodo: req.method ?? "",
      url: new URL(req.url ?? "/", "http://postgrest.falso"),
      prefer: String(req.headers.prefer ?? ""),
      corpo: texto ? JSON.parse(texto) : undefined,
    });
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    if (status >= 400) res.end(JSON.stringify({ message: "banco fora" }));
    else res.end(req.method === "GET" ? JSON.stringify(linhas) : undefined);
  });
});

let store: typeof Store;

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  store = await import("./tenant-settings");
});

after(() => {
  postgrest.close();
});

beforeEach(() => {
  pedidos.length = 0;
  status = 200;
  linhas = [];
});

test("getJourneyEnabled lê a coluna da loja", async () => {
  linhas = [{ journey_enabled: true }];
  assert.equal(await store.getJourneyEnabled("loja-a"), true);
  const [p] = pedidos;
  assert.equal(p.url.pathname, "/rest/v1/tenant_settings");
  assert.equal(p.url.searchParams.get("select"), "journey_enabled");
  assert.equal(p.url.searchParams.get("tenant_id"), "eq.loja-a");
});

test("getJourneyEnabled: sem linha ou com false, desligado", async () => {
  assert.equal(await store.getJourneyEnabled("loja-a"), false);
  linhas = [{ journey_enabled: false }];
  assert.equal(await store.getJourneyEnabled("loja-a"), false);
});

test("setJourneyEnabled faz upsert por tenant_id (a linha pode não existir)", async () => {
  status = 201;
  await store.setJourneyEnabled("loja-a", true);
  const p = pedidos[1];
  assert.equal(p.metodo, "POST");
  assert.equal(p.url.pathname, "/rest/v1/tenant_settings");
  assert.equal(p.url.searchParams.get("on_conflict"), "tenant_id");
  assert.match(p.prefer, /resolution=merge-duplicates/);
  const corpo = p.corpo as Record<string, unknown>;
  assert.deepEqual(Object.keys(corpo).sort(), ["journey_enabled", "tenant_id", "updated_at"]);
  assert.equal(corpo.journey_enabled, true);
});

test("setJourneyEnabled tira o nome da lista do plano no mesmo upsert, e só ele", async () => {
  for (const enabled of [true, false]) {
    pedidos.length = 0;
    linhas = [{ plan_features: ["journey", "ads", "chat"] }];
    await store.setJourneyEnabled("loja-a", enabled);
    assert.equal(pedidos[0].url.searchParams.get("tenant_id"), "eq.loja-a");
    const corpo = pedidos[1].corpo as Record<string, unknown>;
    assert.deepEqual([corpo.journey_enabled, corpo.plan_features], [enabled, ["journey", "ads", "chat"].filter((f) => f !== "journey")]);
  }
  for (const lista of [null, [], ["ads"]]) {
    pedidos.length = 0;
    linhas = [{ plan_features: lista }];
    await store.setJourneyEnabled("loja-a", true);
    assert.ok(!("plan_features" in (pedidos[1].corpo as object)), "lista sem o nome não é regravada");
  }
});

test("erro do banco rejeita com a mensagem", async () => {
  status = 500;
  await assert.rejects(store.getJourneyEnabled("loja-a"), /banco fora/);
  await assert.rejects(store.setJourneyEnabled("loja-a", false), /banco fora/);
});
