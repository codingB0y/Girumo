import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

import { soAsPedidas } from "@/test/postgrest-filtrante";

import { creditarVendas, gravarVenda, vendasParaCreditar, vendasSemLinha } from "./jornada-vendas";

/** O cliente real do Supabase contra um PostgREST de mentira, que responde por tabela, só com as colunas pedidas, e corta em `range`. */

type Linha = Record<string, unknown>;
type Pedido = { caminho: string; url: URL; corpo: Record<string, unknown> | null };
const pedidos: Pedido[] = [];
let tabelas: Record<string, Linha[]> = {};
let rpcs: Record<string, unknown> = {};
let falha: string | null = null;

/** O bastante do PostgREST para estas consultas: `eq`, `in`, `is.null`, `order` ignorado, `offset` e `limit`. */
function responde(url: URL, linhas: Linha[]): Linha[] {
  const passa = (l: Linha) => [...url.searchParams].every(([k, v]) => {
    if (["select", "order", "offset", "limit"].includes(k)) return true;
    if (v.startsWith("eq.")) return String(l[k]) === v.slice(3);
    if (v.startsWith("in.(")) return v.slice(4, -1).split(",").includes(String(l[k]));
    if (v === "is.null") return (l[k] ?? null) === null;
    throw new Error(`filtro que o falso não conhece: ${k}=${v}`);
  });
  const de = Number(url.searchParams.get("offset") ?? 0);
  return linhas.filter(passa).slice(de, de + Math.min(Number(url.searchParams.get("limit") ?? 1000), 1000));
}

const postgrest = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://postgrest.falso");
  let bruto = "";
  req.on("data", (parte: Buffer) => { bruto += parte.toString("utf8"); });
  req.on("end", () => {
    const caminho = url.pathname.replace("/rest/v1/", "");
    pedidos.push({ caminho, url, corpo: bruto ? JSON.parse(bruto) : null });
    res.setHeader("Content-Type", "application/json");
    if (falha === caminho) {
      res.statusCode = 500;
      res.end(JSON.stringify({ code: "XX000", message: "banco fora do ar", details: null, hint: null }));
      return;
    }
    res.end(JSON.stringify(caminho.startsWith("rpc/") ? rpcs[caminho.slice(4)] ?? null : soAsPedidas(responde(url, tabelas[caminho] ?? []), url)));
  });
});

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  const { port } = postgrest.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => { postgrest.close(); });

function preparar(t: Record<string, Linha[]>, r: Record<string, unknown> = {}): void {
  pedidos.length = 0;
  tabelas = t;
  rpcs = r;
  falha = null;
}
const chamadas = (caminho: string) => pedidos.filter((p) => p.caminho === caminho);

const venda = (id: string, mais: Linha = {}): Linha => ({
  id, tenant_id: "loja-a", person_id: "p1", order_id: null, bling_order_id: 1, yampi_order_id: null, status: "paga",
  sold_at: "2026-12-10T15:00:00+00:00", visitor_id: null, visitor_via: null, declared: null, first_purchase: null,
  credited_at: null, forgotten_at: null, updated_at: "2026-12-10T15:00:00.123456+00:00", ...mais,
});
const visita = (id: string, mais: Linha = {}): Linha => ({
  id, tenant_id: "loja-a", visitor_id: "g1", person_id: "p1", person_via: "cadastro", started_at: "2026-12-01T15:00:00+00:00",
  kind: "pago", channel: "Instagram", campaign: "Verão", adset: null, ad: null, ad_id: null, keyword: null,
  landing_host: "loja-exemplo.com.br", landing_path: "/vip", ...mais,
});
type Gravado = { sale_id: string; updated_at: string; first_purchase: boolean | null; credits: Linha[] };
const gravados = () => chamadas("rpc/journey_credit_save").flatMap((p) => p.corpo?.p_creditos as Gravado[]);
const resumo = () => gravados().map((g) => [g.sale_id, g.first_purchase, ...g.credits.map((c) => `${c.model}:${c.via}:${c.certainty}:${c.visit_id}`)]);

test("gravarVenda manda o nome das colunas, a chave do telefone e nunca o número", async () => {
  preparar({}, { journey_sale_upsert: "v1" });
  const id = await gravarVenda("loja-a", {
    fonte: { blingOrderId: 7, orderId: "o1" }, situacao: "paga", em: new Date("2026-12-10T15:00:00Z"), valor: 99.9,
    telefone: "+5511900000000", pessoaId: "p1", itens: [{ nome: "Vestido", sku: "V1", quantidade: 1, preco: 99.9 }], detalhePendente: true,
  });
  assert.equal(id, "v1");
  assert.deepEqual(pedidos[0].corpo, {
    p_tenant: "loja-a",
    p_venda: {
      bling_order_id: 7, order_id: "o1", status: "paga", sold_at: "2026-12-10T15:00:00.000Z", value: 99.9, phone_key: "1100000000",
      person_id: "p1", items: [{ nome: "Vestido", sku: "V1", quantidade: 1, preco: 99.9 }], detail_pending: true,
    },
  });
  await gravarVenda("loja-a", { fonte: { yampiOrderId: "y1", numero: "501", em: new Date("2026-12-10T16:00:00Z") }, situacao: "aberta" });
  assert.deepEqual(pedidos[1].corpo?.p_venda, { yampi_order_id: "y1", yampi_number: "501", yampi_at: "2026-12-10T16:00:00.000Z", status: "aberta" });
  await gravarVenda("loja-a", { fonte: { blingOrderId: 7 }, semPessoa: true });
  assert.deepEqual(pedidos[2].corpo?.p_venda, { bling_order_id: 7, sem_pessoa: true });
});

test("vendasSemLinha chama a função da loja e lê o valor como número", async () => {
  preparar({}, { journey_orders_missing: [
    { order_id: "o1", bling_order_id: 7, phone: "11900000000", lead_id: null, value: "99.90", created_at: "2026-12-10T15:00:00+00:00", source: "bling" },
  ] });
  const r = await vendasSemLinha("loja-a", new Date("2026-12-01T00:00:00Z"), 50);
  assert.deepEqual(pedidos[0].corpo, { p_tenant: "loja-a", p_desde: "2026-12-01T00:00:00.000Z", p_limite: 50 });
  assert.deepEqual(r, [{ orderId: "o1", blingOrderId: 7, telefone: "11900000000", leadId: null, valor: 99.9, em: new Date("2026-12-10T15:00:00Z"), origem: "bling" }]);
});

test("vendasParaCreditar: sem crédito, menos as esquecidas, das mais antigas para as mais novas", async () => {
  preparar({ journey_sales: [venda("v1"), venda("v2", { credited_at: "2026-12-11T00:00:00Z" }), venda("v3", { forgotten_at: "2026-12-11T00:00:00Z" }), venda("v4", { tenant_id: "loja-b" })] });
  assert.deepEqual(await vendasParaCreditar("loja-a", 20), ["v1"]);
  assert.equal(pedidos[0].url.searchParams.get("order"), "sold_at.asc,id.asc");
});

test("creditarVendas refaz todas as vendas da pessoa, com a janela da loja, e grava numa chamada", async () => {
  preparar({
    journey_sites: [{ tenant_id: "loja-a", window_days: 7 }],
    journey_sales: [venda("v2", { sold_at: "2026-12-20T15:00:00+00:00" }), venda("v1", { sold_at: "2026-12-02T15:00:00+00:00" }), venda("x", { tenant_id: "loja-b" })],
    journey_visits: [visita("a"), visita("b", { tenant_id: "loja-b" })],
    journey_people: [{ id: "p1", tenant_id: "loja-a", lead_id: null }],
  }, { journey_credit_save: 2 });
  assert.equal(await creditarVendas("loja-a", ["v2"]), 2);
  assert.deepEqual(resumo(), [
    ["v1", true, "ultimo:visita:telefone:a", "primeiro:visita:telefone:a"],
    ["v2", false, "ultimo:recompra:telefone:null", "primeiro:visita:telefone:a"],
  ]);
  assert.equal(gravados()[0].updated_at, "2026-12-10T15:00:00.123456+00:00", "o updated_at volta como veio, com os microssegundos");
  assert.deepEqual(gravados()[0].credits[0], {
    model: "ultimo", via: "visita", certainty: "telefone", visit_id: "a", kind: "pago", channel: "Instagram", campaign: "Verão",
    adset: null, ad: null, ad_id: null, keyword: null, landing: "loja-exemplo.com.br/vip",
  });
});

test("creditarVendas: o que não mudou não é gravado de novo", async () => {
  const credito = (model: string) => ({
    tenant_id: "loja-a", sale_id: "v1", model, via: "nenhuma", certainty: "nenhuma", visit_id: null, kind: null, channel: null,
    campaign: null, adset: null, ad: null, ad_id: null, keyword: null, landing: null,
  });
  preparar({
    journey_sales: [venda("v1", { credited_at: "2026-12-11T00:00:00+00:00", first_purchase: true })],
    journey_sale_credits: [credito("ultimo"), credito("primeiro")],
  });
  assert.equal(await creditarVendas("loja-a", ["v1"]), 0);
  assert.equal(chamadas("rpc/journey_credit_save").length, 0);
});

test("venda com visitante achado pelo código: as visitas dele, menos as de outra pessoa, com a certeza do código", async () => {
  const cenario = (pessoa: string | null) => ({
    journey_sales: [venda("v1", { person_id: pessoa, visitor_id: "g9", visitor_via: "codigo" })],
    journey_visits: [
      visita("sem-dona", { visitor_id: "g9", person_id: null, person_via: null }),
      visita("de-outra", { visitor_id: "g9", person_id: "p2", started_at: "2026-12-05T15:00:00+00:00" }),
    ],
  });
  preparar(cenario("p1"), { journey_credit_save: 1 });
  await creditarVendas("loja-a", ["v1"]);
  assert.deepEqual(resumo(), [["v1", true, "ultimo:visita:confirmada:sem-dona", "primeiro:visita:confirmada:sem-dona"]]);
  // Venda sem pessoa ("Consumidor final"): o código é a única prova, e a primeira compra não dá para saber.
  preparar(cenario(null), { journey_credit_save: 1 });
  await creditarVendas("loja-a", ["v1"]);
  assert.deepEqual(resumo(), [["v1", null, "ultimo:visita:confirmada:de-outra", "primeiro:visita:confirmada:sem-dona"]]);
});

test("a visita feita depois de pagar não toma o crédito, mesmo antes da hora em que o Bling viu o pedido", async () => {
  const visitas = [visita("comprou", { started_at: "2026-12-10T16:19:00+00:00" }), visita("voltou", { started_at: "2026-12-10T16:53:00+00:00" })];
  const ultimo = async (paid_at: string | null) => {
    preparar({ journey_sales: [venda("v1", { sold_at: "2026-12-10T18:00:00.5+00:00", paid_at })], journey_visits: visitas }, { journey_credit_save: 1 });
    await creditarVendas("loja-a", ["v1"]);
    return gravados()[0].credits[0].visit_id;
  };
  assert.deepEqual([await ultimo("2026-12-10T16:31:15+00:00"), await ultimo(null)], ["comprou", "voltou"]);
});

test("a ligação fraca da venda não rebaixa a visita que já era confirmada", async () => {
  preparar({
    journey_sales: [venda("v1", { visitor_id: "g1", visitor_via: "retroativo" })], journey_visits: [visita("a", { person_via: "codigo" })],
  }, { journey_credit_save: 1 });
  await creditarVendas("loja-a", ["v1"]);
  assert.equal(gravados()[0].credits[0].certainty, "confirmada");
});

test("entrada no grupo: pelo lead da pessoa ou pelo da venda; lead sem grupo não conta", async () => {
  const leads = [
    { id: "l1", tenant_id: "loja-a", entered_at: "2026-11-01T00:00:00+00:00", source_group_id: "g", source_group_name: "Grupo Exemplo" },
    { id: "l2", tenant_id: "loja-a", entered_at: "2026-11-01T00:00:00+00:00", source_group_id: null, source_group_name: null },
  ];
  const ultimo = async (daPessoa: string | null, daVenda: string | null) => {
    preparar({
      leads,
      journey_sales: [venda("v1", { order_id: "o1" })],
      journey_people: [{ id: "p1", tenant_id: "loja-a", lead_id: daPessoa }],
      orders: [{ id: "o1", tenant_id: "loja-a", lead_id: daVenda }],
    }, { journey_credit_save: 1 });
    await creditarVendas("loja-a", ["v1"]);
    return gravados()[0].credits[0].via;
  };
  assert.deepEqual([await ultimo("l1", null), await ultimo(null, "l1"), await ultimo("l2", null), await ultimo("l2", "l1")], ["grupo", "grupo", "nenhuma", "grupo"]);
});

test("já estava no grupo: pergunta por todas as vendas do lote, e só vale na que a função devolveu", async () => {
  preparar({ journey_sales: [venda("v1"), venda("v2", { person_id: "p2" }), venda("v3", { person_id: "p3", declared: "google" })] },
    { journey_credit_save: 3, journey_sales_in_group: ["v1", "v3"] });
  await creditarVendas("loja-a", ["v1", "v2", "v3"]);
  assert.deepEqual(chamadas("rpc/journey_sales_in_group").map((p) => p.corpo), [{ p_tenant: "loja-a", p_vendas: ["v1", "v2", "v3"] }]);
  assert.deepEqual(gravados().map((g) => [g.sale_id, g.credits[0].via, g.credits[0].kind, g.credits[0].channel]), [
    ["v1", "grupo", "grupo", "WhatsApp"], ["v2", "nenhuma", null, null], ["v3", "declarada", "indefinido", "Google"],
  ]);
});

test("venda cancelada ou que perdeu os três ids não é a primeira compra; esquecida não é tocada", async () => {
  preparar({
    journey_sales: [
      venda("cancelada", { sold_at: "2026-12-01T15:00:00+00:00", status: "cancelada" }), venda("solta", { sold_at: "2026-12-02T15:00:00+00:00", bling_order_id: null }),
      venda("boa"), venda("esquecida", { person_id: null, forgotten_at: "2026-12-11T00:00:00+00:00" }),
    ],
  }, { journey_credit_save: 3 });
  await creditarVendas("loja-a", ["boa", "esquecida"]);
  assert.deepEqual(gravados().map((g) => [g.sale_id, g.first_purchase]), [["cancelada", true], ["solta", true], ["boa", true]]);
});

test("primeira compra é a primeira paga: pedido aberto e nunca pago não faz recompra; pago depois, vira a primeira", async () => {
  const cenario = (status: string) => ({
    journey_sales: [venda("antes", { sold_at: "2026-12-02T15:00:00+00:00", status, declared: "google" }), venda("depois")],
  });
  const lido = () => gravados().map((g) => [g.sale_id, g.first_purchase, g.credits[0].via]);
  preparar(cenario("aberta"), { journey_credit_save: 2 });
  await creditarVendas("loja-a", ["depois"]);
  assert.deepEqual(lido(), [["antes", true, "declarada"], ["depois", true, "nenhuma"]]);
  preparar(cenario("paga"), { journey_credit_save: 2 });
  await creditarVendas("loja-a", ["antes"]);
  assert.deepEqual(lido(), [["antes", true, "declarada"], ["depois", false, "recompra"]]);
});

test("mais de 1.000 visitas: lê todas, em páginas de ordem estável", async () => {
  const muitas = Array.from({ length: 1500 }, (_, i) => visita(`d${i}`, { kind: "direto", channel: "Direto" }));
  preparar({ journey_sales: [venda("v1")], journey_visits: [...muitas, visita("anuncio")] }, { journey_credit_save: 1 });
  await creditarVendas("loja-a", ["v1"]);
  assert.equal(gravados()[0].credits[0].visit_id, "anuncio");
  assert.ok(chamadas("journey_visits").every((p) => p.url.searchParams.get("order") === "id.asc"));
});

test("visita sem entrada lida vale como direta", async () => {
  preparar({ journey_sales: [venda("v1")], journey_visits: [visita("vazia", { kind: null, channel: null, started_at: "2026-12-05T15:00:00+00:00" }), visita("anuncio")] }, { journey_credit_save: 1 });
  await creditarVendas("loja-a", ["v1"]);
  assert.equal(gravados()[0].credits[0].visit_id, "anuncio");
});

test("toda leitura filtra pela loja, e erro do banco vira exceção", async () => {
  preparar({
    journey_sales: [venda("v1", { order_id: "o1", visitor_id: "g1" })], journey_visits: [visita("a")],
    journey_people: [{ id: "p1", tenant_id: "loja-a", lead_id: "l1" }], orders: [{ id: "o1", tenant_id: "loja-a", lead_id: null }],
  }, { journey_credit_save: 1 });
  await creditarVendas("loja-a", ["v1"]);
  const tabelasLidas = new Set(pedidos.map((p) => p.caminho));
  for (const t of ["journey_sites", "journey_sales", "journey_sale_credits", "journey_visits", "journey_people", "orders", "leads"]) assert.ok(tabelasLidas.has(t), t);
  for (const p of pedidos) {
    if (p.caminho.startsWith("rpc/")) assert.equal(p.corpo?.p_tenant, "loja-a");
    else assert.equal(p.url.searchParams.get("tenant_id"), "eq.loja-a", p.caminho);
  }
  falha = "journey_visits";
  await assert.rejects(creditarVendas("loja-a", ["v1"]), /banco fora do ar/);
  // Sem a lista de membros o crédito sairia "sem origem" e ficaria gravado: melhor esperar a próxima rodada.
  falha = "rpc/journey_sales_in_group";
  await assert.rejects(creditarVendas("loja-a", ["v1"]), /banco fora do ar/);
});
