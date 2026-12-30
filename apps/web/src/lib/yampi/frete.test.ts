import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { ALIAS, CONEXAO_ID, ENV, TENANT, linhaDaConexao, servirYampi, type EstadoYampiFalso, type RespostaFalsa } from "@/test/yampi-falso";

import { YampiErro } from "./api";
import { cotarFreteYampi, NAO_ENTENDIDA } from "./frete";
import type { ConexaoYampi } from "./tipos";

let banco: Record<string, RespostaFalsa | RespostaFalsa[]> = {};
let yampi: Record<string, RespostaFalsa | RespostaFalsa[]> = {};
const estado: EstadoYampiFalso = { papel: () => "owner", banco: () => banco, yampi: () => yampi, chamadas: [], chamadasYampi: [], linhaDoTempo: [] };
servirYampi(estado);

beforeEach(() => {
  Object.assign(process.env, ENV);
  banco = {};
  yampi = {};
  estado.chamadas.length = 0;
  estado.chamadasYampi.length = 0;
});

function conexao(): ConexaoYampi {
  const l = linhaDaConexao();
  return {
    id: CONEXAO_ID, tenantId: TENANT, alias: ALIAS, status: "ativa",
    userTokenSelado: l.user_token as string, userSecretKeySelado: l.user_secret_key as string,
    webhookId: null, webhookSecretSelado: null, lastEventAt: null, lastCheckAt: null, lastError: null,
  };
}

const ROTA = "POST /loja-exemplo/logistics/shipping-costs";
const PEDIDO = { pedidoId: 760000001, cep: "01001000", itens: [{ sku: "101", quantidade: 2, preco: 19.9 }, { sku: "102", quantidade: 1, preco: 0.1 }] };
const cotar = () => cotarFreteYampi(conexao(), PEDIDO);

test("manda só os cinco campos, com o total em reais e os SKUs como número", async () => {
  yampi = { [ROTA]: [200, { data: [] }] };
  assert.deepEqual(await cotar(), []);
  assert.deepEqual(estado.chamadasYampi[0].corpo, { order_id: 760000001, zipcode: "01001000", total: 39.9, skus_ids: [101, 102], quantities: [2, 1] });
});

test("data em objeto ou lista, preço em número ou texto; só nome, preço e prazo saem", async () => {
  yampi = {
    [ROTA]: [
      [200, { data: { service_name: "PAC", price: 23.5, delivery_time: 7, quote_id: 99, real_price: 30, formated_price: "R$ 23,50", email: "x@y.test" } }],
      [200, { data: [{ service_name: " SEDEX ", price: "31.90", delivery_time: "1" }, { service_name: "Retirar", price: "12", free_shipment: true, delivery_time: "3 a 5 dias úteis" }] }],
    ],
  };
  assert.deepEqual(await cotar(), [{ nome: "PAC", preco: 23.5, prazo: "7 dias" }]);
  assert.deepEqual(await cotar(), [{ nome: "Retirar", preco: 0, prazo: "3 a 5 dias úteis" }, { nome: "SEDEX", preco: 31.9, prazo: "1 dia" }]);
});

test("a transportadora no lugar do código, e da mais barata para a mais cara", async () => {
  const servico = (service_name: string, price: string, delivery_time: number) => ({ service_name, price, delivery_time });
  yampi = { [ROTA]: [200, { data: [servico("ME_PAC_1", "137.11", 9), servico("ME_STANDARD_33", "48.75", 5), servico("Motoboy", "60", 1), servico("ME_STANDARD_35", "48.75", 9)] }] };
  assert.deepEqual((await cotar()).map((o) => [o.nome, o.preco]), [
    // Mesmo preço: fica a ordem da Yampi.
    ["J&T Express Standard", 48.75], ["Total Express Standard", 48.75], ["Motoboy", 60], ["Correios PAC", 137.11],
  ]);
});

test("com mais opções do que cabem, ficam as mais baratas", async () => {
  yampi = { [ROTA]: [200, { data: Array.from({ length: 12 }, (_, i) => ({ service_name: `S${12 - i}`, price: 12 - i, delivery_time: 1 })) }] };
  assert.deepEqual((await cotar()).map((o) => o.preco), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test("dias úteis só quando o texto pronto da Yampi diz", async () => {
  const casos: [prazo: unknown, escrito: unknown, sai: string | null][] = [
    [18, "até 18 dias úteis", "18 dias úteis"],
    ["1", "Até 1 dia útil", "1 dia útil"],
    [7, "até 7 dias", "7 dias"],
    [5, undefined, "5 dias"],
    [5, 5, "5 dias"],
    [0, "até 0 dias úteis", null],
    ["3 a 5 dias", "3 a 5 dias úteis", "3 a 5 dias"],
  ];
  yampi = { [ROTA]: [200, { data: casos.map(([delivery_time, formated_delivery_time]) => ({ service_name: "PAC", price: 1, delivery_time, formated_delivery_time })) }] };
  assert.deepEqual((await cotar()).map((o) => o.prazo), casos.map((c) => c[2]));
});

test("opção torta sai; nome e prazo têm teto; no máximo oito", async () => {
  const boa = { service_name: "n".repeat(200), price: 1, delivery_time: "p".repeat(200) };
  yampi = {
    [ROTA]: [
      [200, { data: [{ price: 1 }, { service_name: "x", price: "grátis" }, { service_name: "x", price: -1 }, { service_name: "x" }, null, "texto", { service_name: "Sem prazo", price: 0 }] }],
      [200, { data: Array.from({ length: 30 }, () => boa) }],
      [200, {}],
      [200, { data: null }],
      [200, { data: {} }],
      [200, []],
    ],
  };
  assert.deepEqual(await cotar(), [{ nome: "Sem prazo", preco: 0, prazo: null }]);
  const muitas = await cotar();
  assert.equal(muitas.length, 8);
  assert.ok(muitas[0].nome.length <= 60 && (muitas[0].prazo ?? "").length <= 40);
  for (let i = 0; i < 4; i++) assert.deepEqual(await cotar(), []);
});

test("sem o `data` em volta, vale a resposta inteira", async () => {
  yampi = { [ROTA]: [200, [{ service_name: "PAC", price: 23.5, delivery_time: 7 }]] };
  assert.deepEqual(await cotar(), [{ nome: "PAC", preco: 23.5, prazo: "7 dias" }]);
});

test("a Yampi aceitou e nada se lê: não vira \"sem frete\", e o motivo é a forma, sem valor nenhum", async () => {
  const casos: Array<[corpo: unknown, forma: string]> = [
    [{ data: [{ service: "PAC", price: 23.5, cep: PEDIDO.cep }] }, "[{service:string,price:number,cep:string}]"],
    [{ data: { quotes: [{ price: 1 }] } }, "{quotes:[{price:number}]}"],
    [{ message: `CEP ${PEDIDO.cep}` }, "{message:string}"],
    [{ data: "x" }, "string"],
  ];
  for (const [corpo, forma] of casos) {
    yampi = { [ROTA]: [200, corpo] };
    const e = await cotar().then(() => null, (erro: unknown) => erro);
    assert.ok(e instanceof YampiErro);
    assert.deepEqual([e.status, e.motivo], [NAO_ENTENDIDA, forma]);
    assert.equal(e.message.includes(PEDIDO.cep), false);
  }
});

test("recusas e falhas: YampiErro com o status, uma chamada só, sem CEP nem pedido na mensagem nem no motivo", async () => {
  for (const status of [404, 422, 500]) {
    estado.chamadasYampi.length = 0;
    yampi = { [ROTA]: [status, { message: `CEP ${PEDIDO.cep} pedido ${PEDIDO.pedidoId}` }] };
    const e = await cotar().then(() => null, (erro: unknown) => erro);
    assert.ok(e instanceof YampiErro && e.status === status, String(status));
    assert.equal(/01001000|760000001/.test(`${e.message} ${e.motivo}`), false);
    assert.equal(e.motivo, status === 500 ? null : "CEP … pedido …");
    assert.equal(estado.chamadasYampi.length, 1);
  }
});

test("resposta gigante: recusada", async () => {
  yampi = { [ROTA]: [200, { data: [], lixo: "x".repeat(6 * 1024 * 1024) }] };
  await assert.rejects(cotar(), (e: unknown) => e instanceof YampiErro && e.status === 502);
});

test("401 marca a conexão como credencial inválida", async () => {
  banco = {
    "PATCH /rest/v1/yampi_connections": [200, [{ tenant_id: TENANT }]],
    "GET /rest/v1/notifications": [200, []],
    "POST /rest/v1/notifications": [201, []],
  };
  yampi = { [ROTA]: [401, {}] };
  await assert.rejects(cotar(), (e: unknown) => e instanceof YampiErro && e.status === 401);
  const patch = estado.chamadas.find((c) => c.metodo === "PATCH");
  assert.equal((patch?.corpo as { status: string }).status, "credencial_invalida");
});

// Por último: o 429 deixa a rota `logistics` bloqueada no cliente, para todas as lojas.
test("429: não espera nem repete, nem na chamada seguinte", async () => {
  yampi = { [ROTA]: [429, {}, { "retry-after": "5" }] };
  const inicio = Date.now();
  for (let i = 0; i < 2; i++) await assert.rejects(cotar(), (e: unknown) => e instanceof YampiErro && e.status === 429);
  assert.equal(estado.chamadasYampi.length, 1);
  assert.ok(Date.now() - inicio < 2000);
});
