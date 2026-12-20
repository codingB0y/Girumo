import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { GET } from "./route";

/** Logado por Bearer contra um Supabase de mentira (molde: api/ig/contacts/route.test.ts). */
const ID = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const SOMA = { chamaram: 56, terminaram: 20, pararam: 34, andando: 2, interrompidos: 0, blocos: { p: { chegaram: 56, pararam: 21, andando: 0 } }, saidas: { "p:b0": 11 } };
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
    } else if (url.pathname === "/rest/v1/rpc/ig_flow_numbers") corpo = SOMA;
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

const pedir = (id: string, busca = "") =>
  GET(new Request(`http://girumo.test/api/ig/flows/${id}/numeros${busca}`, { headers: { authorization: "Bearer token-falso", "x-tenant-id": "loja-b" } }), { params: Promise.resolve({ id }) });
const contas = () => chamadas.filter((c) => c.url.pathname === "/rest/v1/rpc/ig_flow_numbers");

test("devolve a soma do banco, pedida com a loja da sessão e o período", async () => {
  const r = await pedir(ID, "?dias=7");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { dias: 7, ...SOMA });
  const corpo = contas()[0].corpo ?? {};
  assert.deepEqual([corpo.p_tenant, corpo.p_flow], ["loja-b", ID]);
  const diasAtras = (Date.now() - Date.parse(String(corpo.p_since))) / 86_400_000;
  assert.ok(Math.abs(diasAtras - 7) < 0.01, `p_since a ${diasAtras} dias`);
});

test("período desconhecido vira 30 dias", async () => {
  assert.equal((await (await pedir(ID, "?dias=9999")).json()).dias, 30);
});

test("fluxo de outra loja ou id inválido é 404, sem contar nada", async () => {
  donoDoFluxo = "loja-a";
  assert.equal((await pedir(ID)).status, 404);
  assert.equal((await pedir("x")).status, 404);
  assert.deepEqual(contas(), []);
});
