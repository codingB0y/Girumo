import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { vendasConhecidas, vendasSemDetalhe } from "./jornada-detalhe";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
let buscas: URLSearchParams[] = [];
let respostas: [number, unknown][] = [];
const servidor = createServer((req, res) => {
  buscas.push(new URL(req.url ?? "/", "http://x").searchParams);
  const [status, dados] = respostas.shift() ?? [500, {}];
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(dados));
});
before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
});
after(() => servidor.close());
beforeEach(() => {
  buscas = [];
  respostas = [];
});

test("à espera do detalhe: da loja, com pedido no Bling, sem as esquecidas, da mais nova para a mais antiga", async () => {
  const linha = { sold_at: "2026-12-20T15:00:00+00:00", yampi_number: "10", store_number: null };
  respostas = [[200, [{ ...linha, bling_order_id: "7", paid_at: "2026-12-20T14:30:00+00:00" }, { ...linha, bling_order_id: "6", paid_at: null }]]];
  const lida = { em: new Date("2026-12-20T15:00:00Z"), numeroNaYampi: "10", numeroNoBling: null, jaTinhaCodigo: false };
  assert.deepEqual(await vendasSemDetalhe(LOJA, 170), [{ pedido: 7, pagaEm: new Date("2026-12-20T14:30:00Z"), ...lida }, { pedido: 6, pagaEm: null, ...lida }]);
  const [b] = buscas;
  assert.ok(b.get("select")?.split(",").includes("paid_at"));
  assert.deepEqual(
    ["tenant_id", "detail_pending", "bling_order_id", "forgotten_at", "order", "limit"].map((c) => b.get(c)),
    [`eq.${LOJA}`, "is.true", "not.is.null", "is.null", "sold_at.desc,id.asc", "170"],
  );
});

test("conhecidas: em lotes, só da loja; sem ids, nenhuma leitura", async () => {
  assert.equal((await vendasConhecidas(LOJA, [])).size, 0);
  assert.equal(buscas.length, 0);
  respostas = [[200, [{ bling_order_id: 1, visitor_via: "codigo" }]], [200, [{ bling_order_id: 101, visitor_via: null }]]];
  const m = await vendasConhecidas(LOJA, Array.from({ length: 101 }, (_, i) => i + 1));
  assert.deepEqual([...m], [[1, { viaDoVisitante: "codigo" }], [101, { viaDoVisitante: null }]]);
  assert.deepEqual(buscas.map((b) => b.get("tenant_id")), [`eq.${LOJA}`, `eq.${LOJA}`]);
});

test("erro do banco sobe só com o código", async () => {
  for (const ler of [() => vendasSemDetalhe(LOJA, 1), () => vendasConhecidas(LOJA, [1])]) {
    respostas = [[400, { code: "57014", message: "linha com 11900000001" }]];
    await assert.rejects(ler, { message: "journey_sales: 57014" });
  }
});
