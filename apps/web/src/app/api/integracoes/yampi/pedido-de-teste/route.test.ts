import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

import { ENV, linhaDaConexao, servirYampi, type EstadoYampiFalso, type RespostaFalsa } from "@/test/yampi-falso";

import { POST } from "./route";

/** Cada teste usa uma loja própria: o teto do cartão vive o arquivo inteiro (20/min somando todas). */
let papel = "owner";
let loja = "loja-b";
let banco: Record<string, RespostaFalsa | RespostaFalsa[]> = {};
let yampi: Record<string, RespostaFalsa | RespostaFalsa[]> = {};
const estado: EstadoYampiFalso = { papel: () => papel, tenant: () => loja, banco: () => banco, yampi: () => yampi, chamadas: [], chamadasYampi: [], linhaDoTempo: [] };
servirYampi(estado);

const ID = 760528335;
const NUMERO = 3939242869975355;
const CLIENTE = "Fulana Inventada";
const RUA = "Rua que nao pode vazar";

const pedido = (o: Record<string, unknown> = {}) => ({
  id: ID, number: NUMERO, value_total: 120, value_shipment: 20,
  updated_at: { date: "2026-08-24 18:47:32.000000" },
  status: { data: { alias: "cancelled" } },
  items: { data: [{ sku_id: 101, quantity: 1 }] },
  shipping_address: { data: { zipcode: "17229485", street: RUA, receiver: CLIENTE } },
  customer: { data: { name: CLIENTE } },
  ...o,
});
const produto = (o: Record<string, unknown> = {}) => ({
  sku_id: 101, product_id: 1, name: "Produto", slug: "produto", category: null, price: 59.9, promo_price: 49.9, stock: 3, images: [], active: true, showcase: {}, ...o,
});
const FRETE: RespostaFalsa = [200, { data: { service_name: "PAC", price: 21.5, delivery_time: 5 } }];
const LOJA = "/loja-exemplo";

let sequencia = 0;
let linhas: string[] = [];
beforeEach(() => {
  mock.restoreAll();
  Object.assign(process.env, ENV);
  papel = "owner";
  loja = `loja-frete-${++sequencia}`;
  banco = {
    "GET /rest/v1/yampi_connections": [200, [linhaDaConexao({}, loja)]],
    "PATCH /rest/v1/yampi_connections": [200, [{ tenant_id: loja }]],
    "GET /rest/v1/store_products": [200, [produto({ sku_id: 100, stock: 0 }), produto()]],
  };
  yampi = {
    [`GET ${LOJA}/orders`]: [200, { data: [pedido({ id: 1, number: 2 }), pedido()] }],
    [`GET ${LOJA}/orders/${ID}`]: [200, { data: pedido() }],
    [`POST ${LOJA}/logistics/shipping-costs`]: FRETE,
  };
  estado.chamadas.length = 0;
  estado.chamadasYampi.length = 0;
  linhas = [];
  const guardar = (...a: unknown[]) => void linhas.push(a.join(" "));
  for (const nivel of ["log", "warn", "error"] as const) mock.method(console, nivel, guardar);
});

function pedir(corpo: unknown): Request {
  return new Request("http://girumo.test/api/integracoes/yampi/pedido-de-teste", {
    method: "POST",
    headers: { authorization: "Bearer token-falso", "x-tenant-id": loja, "content-type": "application/json" },
    body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}
const gravado = () => estado.chamadas.find((c) => c.metodo === "PATCH")?.corpo as Record<string, unknown> | undefined;
async function enviar(numero: unknown) {
  const res = await POST(pedir({ numero }));
  const bruto = await res.text();
  for (const segredo of [CLIENTE, RUA, "17229485"]) {
    assert.equal(`${bruto}\n${linhas.join("\n")}\n${JSON.stringify(gravado() ?? {})}`.includes(segredo), false, segredo);
  }
  return { status: res.status, corpo: JSON.parse(bruto) as { error?: string; salvo?: boolean; opcoes?: number } };
}

test("pelo número do painel: confere que está cancelado, cota, lê de novo e grava o id", async () => {
  const r = await enviar(`#${NUMERO}`);
  assert.deepEqual([r.status, r.corpo], [200, { salvo: true, opcoes: 1 }]);
  assert.equal(gravado()?.quote_order_id, ID);
  assert.ok(gravado()?.quote_checked_at);
  const cota = estado.chamadasYampi.find((c) => c.metodo === "POST");
  assert.deepEqual(cota?.corpo, { order_id: ID, zipcode: "01001000", total: 49.9, skus_ids: [101], quantities: [1] });
  assert.equal(estado.chamadasYampi.filter((c) => c.caminho === `${LOJA}/orders/${ID}`).length, 2);
  assert.equal(linhas.length, 1);
  assert.match(linhas[0], new RegExp(`^\\[frete/pedido\\] loja=${loja} resultado=ok opcoes=1 mudou=nada ms=\\d+$`));
});

test("número igual vale mais que código interno igual", async () => {
  yampi[`GET ${LOJA}/orders`] = [200, { data: [pedido({ id: NUMERO, number: 5 }), pedido()] }];
  assert.equal((await enviar(String(NUMERO))).status, 200);
  assert.equal(gravado()?.quote_order_id, ID);
});

test("pelo código interno, e com o CEP do pedido igual ao de referência usa outro", async () => {
  yampi[`GET ${LOJA}/orders`] = [200, { data: [] }];
  yampi[`GET ${LOJA}/orders/${ID}`] = [200, { data: pedido({ shipping_address: { data: { zipcode: "01001-000" } } }) }];
  assert.equal((await enviar(String(ID))).status, 200);
  const cota = estado.chamadasYampi.find((c) => c.metodo === "POST")?.corpo as { zipcode: string };
  assert.notEqual(cota.zipcode, "01001000");
});

test("a consulta mudou o pedido: salva assim mesmo e a linha diz o que mudou", async () => {
  yampi[`GET ${LOJA}/orders/${ID}`] = [
    [200, { data: pedido() }],
    [200, { data: pedido({ value_shipment: 21.5, value_total: 121.5, shipping_address: { data: { zipcode: "01001000", street: RUA } }, updated_at: { date: "2026-12-24 10:00:00.000000" } }) }],
  ];
  assert.equal((await enviar(NUMERO.toString())).status, 200);
  assert.ok(gravado());
  assert.match(linhas[0], / mudou=total,frete,endereco,atualizado_em /);
});

test("não salva: pedido não cancelado, inexistente, sem produto, sem frete, Yampi recusando ou fora", async () => {
  const casos: [() => void, number, RegExp][] = [
    [() => (yampi[`GET ${LOJA}/orders/${ID}`] = [200, { data: pedido({ status: { data: { alias: "paid" } } }) }]), 400, /cancelado/i],
    [() => { yampi[`GET ${LOJA}/orders`] = [200, { data: [] }]; }, 404, /Não achamos/],
    [() => (banco["GET /rest/v1/store_products"] = [200, [produto({ showcase: { visivel: false } })]]), 409, /Produtos/],
    [() => (yampi[`POST ${LOJA}/logistics/shipping-costs`] = [200, { data: [] }]), 409, /nenhuma opção/i],
    [() => (yampi[`POST ${LOJA}/logistics/shipping-costs`] = [200, { data: [{ outro: "formato" }] }]), 409, /nenhuma opção/i],
    [() => (yampi[`POST ${LOJA}/logistics/shipping-costs`] = [422, { message: "erro interno do provedor" }]), 409, /não aceitou/],
    [() => (yampi[`POST ${LOJA}/logistics/shipping-costs`] = [500, {}]), 502, /não respondeu/],
  ];
  for (const [preparar, status, frase] of casos) {
    loja = `loja-frete-nao-${++sequencia}`;
    banco["GET /rest/v1/yampi_connections"] = [200, [linhaDaConexao({}, loja)]];
    yampi = {
      [`GET ${LOJA}/orders`]: [200, { data: [pedido()] }],
      [`GET ${LOJA}/orders/${ID}`]: [200, { data: pedido() }],
      [`POST ${LOJA}/logistics/shipping-costs`]: FRETE,
    };
    banco["GET /rest/v1/store_products"] = [200, [produto()]];
    preparar();
    estado.chamadas.length = 0;
    const r = await enviar(String(NUMERO));
    assert.equal(r.status, status, String(frase));
    assert.match(r.corpo.error ?? "", frase);
    assert.doesNotMatch(r.corpo.error ?? "", /provedor|422|500|HTTP/);
    assert.equal(gravado(), undefined, String(frase));
  }
});

test("vazio limpa sem chamar a Yampi", async () => {
  const r = await enviar("  ");
  assert.deepEqual([r.status, r.corpo], [200, { salvo: false }]);
  assert.deepEqual([gravado()?.quote_order_id, gravado()?.quote_checked_at], [null, null]);
  assert.equal(estado.chamadasYampi.length, 0);
});

test("sem conexão, número torto, corpo torto e papel sem permissão: nada vai à Yampi", async () => {
  assert.equal((await enviar("abc")).status, 400);
  assert.equal((await POST(pedir({ numero: "1", outra: 1 }))).status, 400);
  assert.equal((await POST(pedir("{"))).status, 400);
  banco["GET /rest/v1/yampi_connections"] = [200, []];
  assert.equal((await enviar(String(NUMERO))).status, 404);
  papel = "operator";
  assert.equal((await POST(pedir({ numero: String(NUMERO) }))).status, 403);
  assert.equal(estado.chamadasYampi.length, 0);
});
