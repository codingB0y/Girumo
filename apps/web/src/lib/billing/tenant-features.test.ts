import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

/** PostgREST falso: a query é a de produção, só a rede é trocada. `tenantHasFeature` é provada em apply-plan.test.ts. */

const STORE = "loja-exemplo";
const FUTURE = "2099-01-01T00:00:00Z";
const tables: Record<string, Record<string, unknown> | null> = {};
let down = "";
const postgrest = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://postgrest.falso");
  const table = url.pathname.replace("/rest/v1/", "");
  assert.equal(url.searchParams.get("tenant_id"), `eq.${STORE}`);
  res.setHeader("Content-Type", "application/json");
  if (table === down) return void res.writeHead(500).end(JSON.stringify({ message: "banco fora" }));
  res.end(JSON.stringify(tables[table] ? [tables[table]] : []));
});

let planGivesInstagram: typeof import("./tenant-features").planGivesInstagram;
before(async () => {
  await new Promise<void>((ready) => postgrest.listen(0, "127.0.0.1", ready));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  ({ planGivesInstagram } = await import("./tenant-features"));
});
after(() => void postgrest.close());
beforeEach(() => {
  down = "";
  tables.tenant_settings = { plan_features: null };
});

const subscribe = (code: string, status: string, metadata: Record<string, unknown> = {}, current_period_end = FUTURE) =>
  void (tables.subscriptions = { status, metadata, current_period_end, plans: { code } });

test("loja de antes: responde o plano que está dando acesso", async () => {
  subscribe("PERFORMANCE_MAX", "active");
  assert.equal(await planGivesInstagram(STORE), true);
  tables.tenant_settings = null;
  assert.equal(await planGivesInstagram(STORE), true, "sem linha em tenant_settings também é loja de antes");
  subscribe("PERFORMANCE_MAX", "trialing", { courtesy_until: FUTURE });
  assert.equal(await planGivesInstagram(STORE), true, "meses grátis pelo Stripe");
  subscribe("PERFORMANCE_MAX", "active", { manual_grant: { granted_at: "2026-12-01T00:00:00Z" } });
  assert.equal(await planGivesInstagram(STORE), true, "plano dado à mão");

  for (const code of ["GROWTH", "ESSENCIAL", "FREE"]) {
    subscribe(code, "active");
    assert.equal(await planGivesInstagram(STORE), false, code);
  }
  for (const status of ["canceled", "past_due", "unpaid"]) {
    subscribe("PERFORMANCE_MAX", status);
    assert.equal(await planGivesInstagram(STORE), false, status);
  }
  tables.subscriptions = null;
  assert.equal(await planGivesInstagram(STORE), false, "sem assinatura");
});

test("lista preenchida: vale ela, seja qual for a assinatura", async () => {
  subscribe("PERFORMANCE_MAX", "active");
  for (const [plan_features, gives] of [[[], false], [["bling"], false], [["instagram"], true]] as const) {
    tables.tenant_settings = { plan_features };
    assert.equal(await planGivesInstagram(STORE), gives);
  }
  subscribe("ESSENCIAL", "canceled");
  assert.equal(await planGivesInstagram(STORE), true);
});

test("não deu para ler: lança, nas duas leituras", async () => {
  subscribe("PERFORMANCE_MAX", "active");
  for (const table of ["tenant_settings", "subscriptions"]) {
    down = table;
    await assert.rejects(planGivesInstagram(STORE), /banco fora/);
  }
});
