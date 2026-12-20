import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { GET } from "./route";

/** Logado por Bearer contra um Supabase de mentira (molde: api/ig/contacts/route.test.ts). */
const ID = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const run = (extra: object) => ({ id: "r1", username: "ana", ig_user_id: "ig-1", source_kind: "dm", matched_keyword: null, status: "done", node_id: "kit", waiting: null, wake_at: null, clicked_at: null, error_code: null, started_at: "2026-12-20T12:00:00Z", finished_at: "2026-12-20T12:05:00Z", ...extra });
const RUNS = [run({ id: "r1", clicked_at: "2026-12-20T12:06:00Z" }), run({ id: "r2" }), run({ id: "r3", status: "active", waiting: "reply", wake_at: "2026-12-01T13:00:00Z" })];
const chamadas: Array<{ url: URL; corpo: Record<string, unknown> | undefined }> = [];
let donoDoFluxo = "loja-b";

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    chamadas.push({ url, corpo: bruto ? JSON.parse(bruto) : undefined });
    const objeto = String(req.headers.accept ?? "").includes("pgrst.object");
    let corpo: unknown = [];
    if (url.pathname === "/auth/v1/user") corpo = { id: "usuario-1", email: "dono@loja.test" };
    else if (url.pathname === "/rest/v1/memberships") corpo = [{ tenant_id: "loja-b", role: "operator", modules: [] }];
    else if (url.pathname === "/rest/v1/tenant_settings") corpo = { tenant_id: "loja-b", instagram_enabled: true };
    else if (url.pathname === "/rest/v1/ig_flows") {
      const lista = url.searchParams.get("tenant_id") === `eq.${donoDoFluxo}` ? [{ id: ID, tenant_id: donoDoFluxo }] : [];
      corpo = objeto ? (lista[0] ?? null) : lista;
    } else if (url.pathname === "/rest/v1/ig_runs") corpo = RUNS;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(corpo));
  });
});

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  const { port } = supabase.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.SUPABASE_ANON_KEY = "chave-anon-falsa";
  process.env.HUBFLOW_USE_SUPABASE = "1";
});
after(() => { supabase.close(); });
beforeEach(() => { chamadas.length = 0; donoDoFluxo = "loja-b"; });

const pedir = (id: string) => GET(new Request(`http://girumo.test/api/ig/flows/${id}/runs`, { headers: { authorization: "Bearer token-falso", "x-tenant-id": "loja-b" } }), { params: Promise.resolve({ id }) });
const leituras = () => chamadas.filter((c) => c.url.pathname === "/rest/v1/ig_runs");

test("atendimentos da loja da sessão, com quem clicou no link e quem não respondeu", async () => {
  const { runs } = (await (await pedir(ID)).json()) as { runs: Array<{ id: string; clicou: boolean; semResposta: boolean }> };
  assert.deepEqual(runs.map((r) => [r.id, r.clicou, r.semResposta]), [["r1", true, false], ["r2", false, false], ["r3", false, true]]);
  assert.equal(leituras()[0].url.searchParams.get("tenant_id"), "eq.loja-b");
});

test("fluxo de outra loja é 404, sem ler atendimento", async () => {
  donoDoFluxo = "loja-a";
  assert.equal((await pedir(ID)).status, 404);
  assert.deepEqual(leituras(), []);
});
