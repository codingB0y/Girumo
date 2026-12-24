import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET as baixar } from "./pessoas/[id]/baixar/route";

/** "Baixar os dados" da Jornada (T3), contra um PostgREST de mentira que filtra e corta em 1.000. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const ID = "30a70000-0000-4000-8000-0000000000a1";
const SOBREVIVENTE = "30a70000-0000-4000-8000-0000000000a2";
const NAVEGADOR = "30a70000-0000-4000-8000-0000000000b1";
const EM = "2026-12-20T12:00:00+00:00";

type Linha = Record<string, unknown>;

/** Aplica `eq`, `in` e `is null`; `offset`/`limit` como o PostgREST, que nunca devolve mais de 1.000. */
function tabela(linhas: Linha[]): Resposta {
  return (c: Chamada) => {
    let r = linhas;
    for (const [nome, v] of c.url.searchParams) {
      if (["select", "order", "offset", "limit"].includes(nome)) continue;
      if (v.startsWith("eq.")) r = r.filter((l) => String(l[nome]) === v.slice(3));
      else if (v === "is.null") r = r.filter((l) => l[nome] == null);
      else if (v.startsWith("in.(")) {
        const lista = v.slice(4, -1).split(",").map((x) => x.replace(/^"|"$/g, ""));
        r = r.filter((l) => lista.includes(String(l[nome])));
      } else throw new Error(`filtro desconhecido: ${nome}=${v}`);
    }
    const de = Number(c.url.searchParams.get("offset") ?? 0);
    const limite = Math.min(1000, Number(c.url.searchParams.get("limit") ?? 1000));
    return { status: 200, corpo: r.slice(de, de + limite) };
  };
}

// Uma loja por teste: o teto de downloads é por loja e não zera entre os testes.
let n = 0;
let LOJA = "loja-b0";
const loja = { get tenant_id() { return LOJA; } };
const uuid = (n: number) => `40a70000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const visita = (n: number, muda: Linha = {}): Linha => ({
  ...loja, id: uuid(n), visitor_id: NAVEGADOR, person_id: ID, visit_key: "SEGREDO-DA-VISITA", started_at: EM, last_at: EM,
  surface: "site", origin: "etiqueta", kind: "pago", channel: "Instagram", did: ["pagina"], pages: [], products: [], ...muda,
});
const FICHA = {
  id: ID, anonima: false, nome: "Cliente Exemplo", telefone: "+5511900000000", temEmail: false, codigos: ["7K3F2"],
  aparelhos: ["celular"], desde: EM, visitas: [], grupos: [{ em: EM, grupo: "Grupo Exemplo" }], pedidos: [],
};
const venda = (): Linha => ({
  ...loja, id: uuid(9001), order_id: uuid(9002), bling_order_id: null, yampi_order_id: null, person_id: ID, visitor_id: NAVEGADOR,
  status: "paga", sold_at: EM, value: "1.00", items: null, forgotten_at: null, first_purchase: true, declared: null,
});

beforeEach(() => {
  LOJA = `loja-b${++n}`;
  const VENDA = venda();
  chamadas.length = 0;
  papel = "owner";
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ journey_enabled: true }],
    "POST /rest/v1/rpc/journey_person": FICHA,
    "GET /rest/v1/journey_visitors": tabela([
      { ...loja, id: NAVEGADOR, person_id: ID, code: "7K3F2", visitor_key: "SEGREDO-DO-NAVEGADOR", device: "celular" },
    ]),
    "GET /rest/v1/journey_visits": tabela([visita(1)]),
    "GET /rest/v1/journey_events": tabela([{ ...loja, id: 1, visit_id: uuid(1), kind: "pagina", at: EM, host: "loja-exemplo.com.br", path: "/" }]),
    "GET /rest/v1/journey_keys": tabela([{ ...loja, person_id: ID, kind: "telefone", value: "1100000000", shared: false, source: "cadastro" }]),
    "GET /rest/v1/journey_talks": tabela([]),
    "GET /rest/v1/journey_sales": tabela([
      VENDA,
      { ...VENDA, id: uuid(9003), order_id: null, bling_order_id: 55 },
      { ...VENDA, id: uuid(9004), forgotten_at: EM },
      { ...VENDA, id: uuid(9005), order_id: null },
      { ...VENDA, id: uuid(9006), order_id: null, yampi_order_id: "y1", person_id: null, value: 2 },
      { ...VENDA, id: uuid(9007), tenant_id: "loja-x", value: 7777 },
    ]),
    "GET /rest/v1/journey_sale_credits": tabela([{ ...loja, sale_id: VENDA.id, model: "ultimo", via: "visita", certainty: "confirmada", visit_id: uuid(1) }]),
    "GET /rest/v1/orders": tabela([{ ...loja, id: uuid(9002), value: "100.10", created_at: EM, source: "manual" }]),
    "GET /rest/v1/order_items": tabela([{ ...loja, id: uuid(9100), order_id: uuid(9002), name: "Kit Exemplo", quantity: 2, unit_price: "50.05", position: 0 }]),
    "GET /rest/v1/bling_connections": tabela([]),
  };
});

const pedir = () => new Request(`http://painel.test/api/jornada/pessoas/${ID}/baixar`, { headers: { authorization: "Bearer sessao", "x-tenant-id": LOJA } });
const chamar = (id: string = ID) => baixar(pedir(), { params: Promise.resolve({ id }) });
const dados = () => chamadas.filter((c) => !["/auth/v1/user", "/rest/v1/memberships", "/rest/v1/tenant_settings"].includes(c.url.pathname));

test("vendedora e operação: 403, sem consultar dado nenhum", async () => {
  for (const quem of ["seller", "operator"]) {
    papel = quem;
    assert.equal((await chamar()).status, 403, quem);
  }
  assert.equal(dados().length, 0);
});

test("id torto: 404 sem consultar; de outra loja: 404 só com a ficha", async () => {
  assert.equal((await chamar("torto")).status, 404);
  assert.equal(dados().length, 0);
  tabelas["POST /rest/v1/rpc/journey_person"] = () => ({ status: 200, corpo: null });
  const r = await chamar();
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: "Pessoa não encontrada." });
  assert.equal(dados().length, 1);
});

test("anexo sem cache, com nome sem dado pessoal, e só o que é da pessoa nesta loja", async () => {
  const r = await chamar();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.match(r.headers.get("content-type") ?? "", /^application\/json/);
  assert.match(r.headers.get("content-disposition") ?? "", /^attachment; filename="dados-da-pessoa-\d{4}-\d{2}-\d{2}\.json"$/);
  const texto = await r.text();
  assert.doesNotMatch(texto, /SEGREDO|loja-b|loja-x|7777|tenant|visitor_key|visit_key/);
  const corpo = JSON.parse(texto);
  assert.equal(corpo.pessoa.nome, "Cliente Exemplo");
  assert.equal(corpo.navegadores[0].codigo, "7K3F2");
  assert.equal(corpo.visitas.length, 1);
  assert.equal(corpo.eventos[0].visita, uuid(1));
  assert.equal(corpo.chaves[0].valor, "1100000000");
  assert.deepEqual(corpo.grupos, FICHA.grupos);
  assert.deepEqual(corpo.pedidos.map((p: { id: string }) => p.id).sort(), [uuid(9001), uuid(9003)]);
  // Comprada num navegador dela, mas sem pessoa: vai à parte, com o aviso.
  assert.deepEqual(corpo.pedidosSoPeloNavegador.pedidos.map((p: { id: string }) => p.id), [uuid(9006)]);
  assert.match(corpo.pedidosSoPeloNavegador.aviso, /outra pessoa que usa o mesmo aparelho.*Confira antes de entregar/);
  const pedido = corpo.pedidos.find((p: { id: string }) => p.id === uuid(9001));
  assert.deepEqual([pedido.valor, pedido.situacao, pedido.origem, pedido.creditos[0].certeza], [100.1, "paga", "manual", "confirmada"]);
  assert.deepEqual(pedido.itens, [{ nome: "Kit Exemplo", sku: null, quantidade: 2, preco: 50.05 }]);
  for (const c of dados()) {
    if (c.url.pathname.includes("/rpc/")) assert.equal((c.corpo as Linha).p_tenant, LOJA);
    else assert.equal(c.url.searchParams.get("tenant_id"), `eq.${LOJA}`, c.url.pathname);
  }
});

test("pessoa unida: o id antigo baixa a que ficou", async () => {
  tabelas["POST /rest/v1/rpc/journey_person"] = { ...FICHA, id: SOBREVIVENTE };
  tabelas["GET /rest/v1/journey_visits"] = tabela([visita(1), visita(2, { person_id: SOBREVIVENTE })]);
  const corpo = await (await chamar()).json();
  assert.deepEqual(corpo.visitas.map((v: { id: string }) => v.id), [uuid(2)]);
});

test("visitante sem pessoa: visitas e vendas dele, sem chaves", async () => {
  tabelas["POST /rest/v1/rpc/journey_person"] = { ...FICHA, id: NAVEGADOR, anonima: true, nome: null, telefone: null, grupos: [] };
  tabelas["GET /rest/v1/journey_visits"] = tabela([visita(1, { person_id: null }), visita(2)]);
  const corpo = await (await chamar()).json();
  assert.deepEqual(corpo.visitas.map((v: { id: string }) => v.id), [uuid(1)]);
  assert.deepEqual(corpo.pedidos.map((p: { id: string }) => p.id), [uuid(9006)]);
  assert.deepEqual(corpo.chaves, []);
  assert.equal(corpo.pedidosSoPeloNavegador, undefined);
});

test("mais de 1.000 visitas e eventos saem todos, em páginas com ordem estável e listas em pedaços", async () => {
  tabelas["GET /rest/v1/journey_visits"] = tabela(Array.from({ length: 2300 }, (_, i) => visita(i)));
  tabelas["GET /rest/v1/journey_events"] = tabela(
    Array.from({ length: 1500 }, (_, i) => ({ ...loja, id: i, visit_id: uuid(0), kind: "pagina", at: EM })),
  );
  const corpo = await (await chamar()).json();
  assert.equal(corpo.visitas.length, 2300);
  assert.equal(corpo.eventos.length, 1500);
  for (const c of dados()) {
    if (c.url.pathname.includes("/rpc/") || c.url.pathname.endsWith("bling_connections")) continue;
    assert.ok(c.url.searchParams.get("order"), c.url.pathname);
    assert.ok((c.url.searchParams.get("visit_id") ?? "").split(",").length <= 100);
  }
});

test("chave compartilhada sai sem o valor: ela também é de outra pessoa", async () => {
  tabelas["GET /rest/v1/journey_keys"] = tabela([
    { ...loja, person_id: ID, kind: "email", value: "casal@exemplo.test", shared: true, source: "cadastro" },
  ]);
  const texto = await (await chamar()).text();
  assert.doesNotMatch(texto, /casal@/);
  const [chave] = JSON.parse(texto).chaves;
  assert.deepEqual([chave.tipo, chave.valor, chave.compartilhada], ["email", null, true]);
});

test("passou do teto de linhas: erro dizendo por quê, nunca um arquivo cortado", async () => {
  tabelas["GET /rest/v1/journey_events"] = tabela(
    Array.from({ length: 50_001 }, (_, i) => ({ ...loja, id: i, visit_id: uuid(1), kind: "pagina", at: EM })),
  );
  const r = await chamar();
  assert.equal(r.status, 422);
  assert.equal(r.headers.get("content-disposition"), null);
  assert.match((await r.json()).error, /50\.000 linhas/);
});

test("seis downloads por minuto por loja: o sétimo é 429 sem ler dado", async () => {
  for (let i = 0; i < 6; i++) assert.equal((await chamar()).status, 200, String(i));
  chamadas.length = 0;
  assert.equal((await chamar()).status, 429);
  assert.equal(dados().length, 0);
});

test("erro do banco: 500 sem dado pessoal na resposta nem no log", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  tabelas["GET /rest/v1/journey_keys"] = () => ({ status: 500, corpo: { code: "XX000", message: "falhou com Cliente Exemplo" } });
  const r = await chamar();
  assert.equal(r.status, 500);
  assert.doesNotMatch(await r.text(), /Cliente/);
  const saiu = JSON.stringify(log.mock.calls.map((c) => c.arguments));
  assert.match(saiu, /XX000/);
  assert.doesNotMatch(saiu, /Cliente/);
});
