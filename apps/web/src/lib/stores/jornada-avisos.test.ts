import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { avisosDepois, esquecidosDaYampi, hostDaPagina, visitanteDoLink } from "./jornada-avisos";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const EM = "2026-12-24T10:00:00.123456+00:00";
const ATE = new Date("2026-12-24T12:00:00Z");

let chamadas: { caminho: string; busca: URLSearchParams }[] = [];
let respostas: [number, unknown][] = [];
const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  chamadas.push({ caminho: url.pathname, busca: url.searchParams });
  const [status, dados] = respostas.shift() ?? [500, { message: "sem resposta combinada" }];
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(dados));
});
before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
});
after(() => servidor.close());
beforeEach(() => {
  chamadas = [];
  respostas = [];
});

test("avisos: da loja, em ordem de chegada, desempate por id, com a hora exata do banco", async () => {
  respostas = [[200, [{ id: "a1", event: "order.paid", payload: { x: 1 }, received_at: EM }]]];
  assert.deepEqual(await avisosDepois(LOJA, { em: EM, id: "a0" }, ATE, 50), [{ id: "a1", evento: "order.paid", payload: { x: 1 }, chegouEm: EM }]);
  const { caminho, busca } = chamadas[0];
  assert.match(caminho, /yampi_events$/);
  assert.deepEqual([busca.get("tenant_id"), busca.get("received_at"), busca.get("order"), busca.get("limit")],
    [`eq.${LOJA}`, `lte.${ATE.toISOString()}`, "received_at.asc,id.asc", "50"]);
  assert.equal(busca.get("or"), `(received_at.gt."${EM}",and(received_at.eq."${EM}",id.gt.a0))`);
});

test("visitante do link: o da loja, com a visita mais nova até a hora do carrinho", async () => {
  respostas = [[200, [{ id: "g1" }]], [200, [{ visit_key: "v1", landing_host: "loja-exemplo.com.br", landing_path: "/" }]]];
  assert.deepEqual(await visitanteDoLink(LOJA, "k", ATE), { visitanteId: "g1", visita: { chave: "v1", host: "loja-exemplo.com.br", caminho: "/" } });
  assert.deepEqual(chamadas.map((c) => c.busca.get("tenant_id")), [`eq.${LOJA}`, `eq.${LOJA}`]);
  assert.equal(chamadas[1].busca.get("started_at"), "lte.2026-12-24T12:05:00.000Z");
  respostas = [[200, []]];
  assert.equal(await visitanteDoLink(LOJA, "k", ATE), null);
  respostas = [[200, [{ id: "g1" }]], [200, []]];
  assert.deepEqual(await visitanteDoLink(LOJA, "k", ATE), { visitanteId: "g1", visita: null });
});

test("esquecidos: os pedidos e as clientes deles, com a hora do último esquecimento; sem nenhum, uma leitura só", async () => {
  respostas = [[200, []]];
  assert.deepEqual(await esquecidosDaYampi(LOJA), { pedidos: new Set(), clientes: new Map() });
  assert.equal(chamadas.length, 1);
  respostas = [
    [200, [{ yampi_order_id: "1", forgotten_at: "2026-12-20T10:00:00+00:00" }, { yampi_order_id: "2", forgotten_at: "2026-12-22T10:00:00+00:00" }]],
    [200, [{ resource_id: "2", cliente: "9" }, { resource_id: "1", cliente: "9" }, { resource_id: "1", cliente: null }]],
  ];
  assert.deepEqual(await esquecidosDaYampi(LOJA), { pedidos: new Set(["1", "2"]), clientes: new Map([["9", "2026-12-22T10:00:00+00:00"]]) });
  assert.ok(chamadas.every((c) => c.busca.get("tenant_id") === `eq.${LOJA}`));
  assert.equal(chamadas[2].busca.get("resource_id"), "in.(1,2)");
  assert.equal(chamadas[2].busca.get("event"), "like.order.%", "carrinho com o mesmo número é outra coisa");
});

test("host da página: só da loja", async () => {
  respostas = [[200, [{ host: "loja-exemplo.com.br" }]], [200, []]];
  assert.equal(await hostDaPagina(LOJA, "/kit"), "loja-exemplo.com.br");
  assert.equal(await hostDaPagina(LOJA, "/kit"), null);
  assert.ok(chamadas.every((c) => c.busca.get("tenant_id") === `eq.${LOJA}`));
});

test("erro do banco sobe só com o código", async () => {
  for (const [tabela, ler] of [
    ["yampi_events", () => avisosDepois(LOJA, null, ATE, 1)], ["journey_visitors", () => visitanteDoLink(LOJA, "k", ATE)],
    ["journey_sales", () => esquecidosDaYampi(LOJA)], ["journey_pages", () => hostDaPagina(LOJA, "/")],
  ] as const) {
    respostas = [[400, { code: "57014", message: "linha com 11900000000" }]];
    await assert.rejects(ler, { message: `${tabela}: 57014` });
  }
});
