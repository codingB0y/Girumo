import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { GET as VENDAS } from "../vendas/route";
import { GET } from "./route";

/** Dono logado por Bearer contra um PostgREST falso (molde de ../anuncios/route.test.ts). Dado inventado. */

const LINHAS = [
  { whatsapp_group_id: null, group_name: null, total: "50.10", sales: 2, buyers: 1 },
  { whatsapp_group_id: "g2@g.us", group_name: null, total: 100.2, sales: 1, buyers: 1 },
  { whatsapp_group_id: "g1@g.us", group_name: "Grupo Exemplo", total: "300.30", sales: 3, buyers: 2 },
];
const chamadas: { url: URL; corpo: unknown }[] = [];
let papel = "owner";
let respostas: Record<string, { status: number; corpo: unknown }> = {};

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    chamadas.push({ url, corpo: bruto ? JSON.parse(bruto) : undefined });
    let { status, corpo } = respostas[url.pathname] ?? { status: 500, corpo: { message: `inesperado: ${url.pathname}` } };
    if (url.pathname === "/auth/v1/user") [status, corpo] = [200, { id: "usuario-1", email: "dono@loja-exemplo.com.br" }];
    if (url.pathname === "/rest/v1/memberships") [status, corpo] = [200, [{ tenant_id: "loja-b", role: papel, modules: [] }]];
    res.setHeader("Content-Type", "application/json");
    res.statusCode = status;
    res.end(JSON.stringify(corpo));
  });
});

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.SUPABASE_ANON_KEY = "chave-anon-falsa";
  process.env.HUBFLOW_USE_SUPABASE = "1";
});
after(() => {
  supabase.close();
});
beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  respostas = {
    "/rest/v1/rpc/sales_by_group": { status: 200, corpo: LINHAS },
    "/rest/v1/rpc/sales_months": { status: 200, corpo: ["2026-12", "2026-10"] },
    "/rest/v1/rpc/sales_by_campaign": { status: 200, corpo: [
      { campaign_id: "c1", total: "0.10", sales: 1200 }, { campaign_id: null, total: 0.2, sales: 1 },
    ] },
  };
});

const pedir = (rota: string) =>
  new Request(`http://girumo.test/api/resultados/${rota}`, { headers: { authorization: "Bearer token-falso", "x-tenant-id": "loja-b" } });
const rpc = (nome: string) => chamadas.filter((c) => c.url.pathname === `/rest/v1/rpc/${nome}`).map((c) => c.corpo);

test("o mês pedido vira o intervalo de Brasília, e a resposta sai do maior para o menor, com o que ficou fora à parte", async () => {
  const r = await GET(pedir("por-grupo?mes=2026-12&tenant=loja-a"));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), {
    mes: "2026-12", total: 450.6, vendas: 6,
    grupos: [
      { id: "g1@g.us", nome: "Grupo Exemplo", total: 300.3, vendas: 3, compradoras: 2 },
      { id: "g2@g.us", nome: null, total: 100.2, vendas: 1, compradoras: 1 },
    ],
    fora: { total: 50.1, vendas: 2 },
    meses: ["2026-12", "2026-10"],
  });
  assert.deepEqual(rpc("sales_by_group"), [{ p_tenant: "loja-b", p_from: "2026-12-01T03:00:00.000Z", p_to: "2027-01-01T03:00:00.000Z" }]);
  assert.deepEqual(rpc("sales_months"), [{ p_tenant: "loja-b" }]);
});

test("sem mês é o de agora em Brasília: às 22h do dia 31 ainda é o mês que acaba", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-01T01:00:00Z") });
  respostas["/rest/v1/rpc/sales_by_group"].corpo = [];
  const r = await GET(pedir("por-grupo"));
  assert.deepEqual(await r.json(), {
    mes: "2026-12", total: 0, vendas: 0, grupos: [], fora: { total: 0, vendas: 0 }, meses: ["2026-12", "2026-10"],
  });
});

test("mês torto é 400 sem ir ao banco, e falha do banco é 500 sem vazar o motivo", async () => {
  for (const mes of ["2026-13", "12/2026", "2026-1"]) assert.equal((await GET(pedir(`por-grupo?mes=${mes}`))).status, 400, mes);
  assert.equal(rpc("sales_by_group").length, 0);
  respostas["/rest/v1/rpc/sales_by_group"] = { status: 500, corpo: { message: "segredo", code: "57014" } };
  const r = await GET(pedir("por-grupo"));
  assert.equal(r.status, 500);
  assert.doesNotMatch(await r.text(), /segredo|57014/);
});

test("operador e admin veem; vendedora recebe 403 nas duas rotas", async () => {
  for (const [quem, status] of [["operator", 200], ["admin", 200], ["seller", 403]] as const) {
    papel = quem;
    assert.equal((await GET(pedir("por-grupo"))).status, status, quem);
    assert.equal((await VENDAS(pedir("vendas"))).status, status, quem);
  }
});

test("vendas desde o início: a soma e a contagem do banco, por campanha", async () => {
  const r = await VENDAS(pedir("vendas"));
  assert.deepEqual(await r.json(), { total: 0.3, vendas: 1201, campanhas: [{ id: "c1", total: 0.1 }, { id: null, total: 0.2 }] });
  assert.deepEqual(rpc("sales_by_campaign"), [{ p_tenant: "loja-b" }]);
});
