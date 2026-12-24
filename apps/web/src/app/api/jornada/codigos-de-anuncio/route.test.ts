import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { PATCH } from "./[codigo]/route";
import { GET, POST } from "./route";

/** Os códigos de anúncio, com a sessão por Bearer contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const CODIGO = "7K3F2";
const LINHA = {
  code: CODIGO, platform: "meta", campaign: "Inverno", adset: null, ad: "Vídeo", ad_id: "123", message: "Oi!",
  created_at: "2026-12-01T12:00:00+00:00", archived_at: null,
};
const agoraMenos = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ journey_enabled: true }],
    "GET /rest/v1/journey_ad_codes": [],
    "GET /rest/v1/journey_visitors": [],
    "GET /rest/v1/journey_sales": [],
    "GET /rest/v1/bling_connections": [],
    "GET /rest/v1/ad_entities": [],
    "POST /rest/v1/journey_ad_codes": [],
    "PATCH /rest/v1/journey_ad_codes": [{ code: CODIGO }],
    "PATCH /rest/v1/journey_sales": [],
  };
});

function pedir(caminho: string, metodo: string, corpo?: unknown): Request {
  return new Request(`http://painel.test/api/jornada/codigos-de-anuncio${caminho}`, {
    method: metodo,
    headers: { authorization: "Bearer sessao", "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
}
const com = (codigo: string) => ({ params: Promise.resolve({ codigo }) });
const escritas = () => chamadas.filter((c) => c.metodo !== "GET" && c.url.pathname.startsWith("/rest/v1/journey_"));

const TODAS: [string, () => Promise<Response>][] = [
  ["GET", () => GET(pedir("", "GET"))],
  ["POST", () => POST(pedir("", "POST", { plataforma: "meta", campanha: "Inverno" }))],
  ["PATCH", () => PATCH(pedir(`/${CODIGO}`, "PATCH", { arquivado: true }), com(CODIGO))],
];

test("Jornada desligada: 404 'Não encontrado.' em todas, sem escrever", async () => {
  tabelas["GET /rest/v1/tenant_settings"] = [{ journey_enabled: false }];
  for (const [nome, faz] of TODAS) {
    const r = await faz();
    assert.deepEqual([nome, r.status, await r.json()], [nome, 404, { error: "Não encontrado." }]);
  }
  assert.deepEqual(escritas(), []);
});

test("sem ads:manage (operação e vendedora): 403", async () => {
  for (const p of ["operator", "seller"]) {
    papel = p;
    for (const [nome, faz] of TODAS) assert.equal((await faz()).status, 403, `${p} ${nome}`);
  }
  assert.deepEqual(escritas(), []);
});

test("cria com a loja da sessão, um código de 5 com letra e número, e os vazios viram nulo", async () => {
  const r = await POST(pedir("", "POST", { plataforma: "meta", campanha: "  Coleção “Verão” <3 ", conjunto: "", mensagem: "Oi!" }));
  assert.equal(r.status, 201);
  const { codigo } = await r.json();
  assert.match(codigo, /^(?=.*[0-9])(?=.*[A-Z])[0-9A-HJKMNP-TV-Z]{5}$/);
  const [gravado] = escritas();
  assert.deepEqual(gravado.corpo, {
    tenant_id: "loja-b", code: codigo, created_by: (gravado.corpo as { created_by: unknown }).created_by,
    platform: "meta", campaign: "Coleção “Verão” <3", adset: null, ad: null, ad_id: null, message: "Oi!",
  });
});

test("corpo torto: 400 sem escrever", async () => {
  for (const corpo of [
    {}, { plataforma: "orkut", campanha: "x" }, { plataforma: "meta", campanha: "   " }, { plataforma: "meta", campanha: "x".repeat(201) },
    { plataforma: "meta", campanha: "x", anuncioId: "12a" }, { plataforma: "meta", campanha: "x", mensagem: "m".repeat(301) },
    { plataforma: "meta", campanha: "x", tenant_id: "loja-x" },
  ]) assert.equal((await POST(pedir("", "POST", corpo))).status, 400, JSON.stringify(corpo).slice(0, 60));
  assert.deepEqual(escritas(), []);
});

test("200 letras com emoji passam: o banco conta letras, não unidades", async () => {
  assert.equal((await POST(pedir("", "POST", { plataforma: "meta", campanha: "🧥".repeat(200) }))).status, 201);
});

test("teto de 200 códigos por loja", async () => {
  tabelas["GET /rest/v1/journey_ad_codes"] = Array.from({ length: 200 }, () => LINHA);
  assert.equal((await POST(pedir("", "POST", { plataforma: "meta", campanha: "x" }))).status, 409);
  assert.deepEqual(escritas(), []);
});

test("a lista conta só venda paga, em 30 e 90 dias, com o valor de orders", async () => {
  tabelas["GET /rest/v1/journey_ad_codes"] = [LINHA];
  const venda = (id: string, dias: number, extra: object) => ({
    id, ad_code: CODIGO, status: "paga", sold_at: agoraMenos(dias), value: 999, bling_order_id: null, orders: null, ...extra,
  });
  tabelas["GET /rest/v1/journey_sales"] = [
    venda("a", 2, { orders: { value: "100.50", created_at: agoraMenos(2) } }),
    venda("b", 45, { orders: { value: 50, created_at: agoraMenos(45) } }),
    venda("c", 100, { orders: { value: 7, created_at: agoraMenos(100) } }),
    venda("d", 3, { status: "aberta" }),
    venda("e", 3, { bling_order_id: 9 }),
  ];
  const r = await GET(pedir("", "GET"));
  assert.equal(r.status, 200);
  const { codigos } = await r.json();
  assert.deepEqual([codigos[0].vendas30, codigos[0].valor30, codigos[0].vendas90, codigos[0].valor90], [1, 100.5, 2, 150.5]);
});

test("código de outra loja (a consulta filtra a loja) responde como o que não existe", async () => {
  const r = await PATCH(pedir("/8N5Q2", "PATCH", { arquivado: true }), com("8N5Q2"));
  assert.deepEqual([r.status, await r.json()], [404, { error: "Não encontrado." }]);
  const leitura = chamadas.find((c) => c.url.pathname === "/rest/v1/journey_ad_codes")!;
  assert.equal(leitura.url.searchParams.get("tenant_id"), "eq.loja-b");
  assert.deepEqual(escritas(), []);
});

test("trocar o anúncio devolve as vendas à fila; arquivar e mudar a mensagem, não", async () => {
  tabelas["GET /rest/v1/journey_ad_codes"] = [LINHA];
  assert.equal((await PATCH(pedir(`/${CODIGO}`, "PATCH", { arquivado: true, mensagem: "" }), com(CODIGO))).status, 200);
  assert.deepEqual(escritas().map((c) => c.url.pathname), ["/rest/v1/journey_ad_codes"]);
  assert.equal((escritas()[0].corpo as { message: unknown }).message, null);
  chamadas.length = 0;
  const troca = { anuncioDoCodigo: { plataforma: "google", campanha: "Outra" } };
  assert.equal((await PATCH(pedir(`/${CODIGO}`, "PATCH", troca), com(CODIGO))).status, 200);
  const [codigo, vendas] = escritas();
  assert.deepEqual(vendas.url.pathname, "/rest/v1/journey_sales");
  assert.equal((vendas.corpo as { credited_at: unknown }).credited_at, null);
  assert.equal(vendas.url.searchParams.get("ad_code"), `eq.${CODIGO}`);
  assert.equal(vendas.url.searchParams.get("tenant_id"), "eq.loja-b");
  assert.equal((codigo.corpo as { code?: unknown }).code, undefined, "o código não muda");
});

test("anúncio escolhido da lista com nome maior que 200: corta (o id casa com o gasto); digitado, recusa", async () => {
  const longo = "🧥".repeat(230);
  const r = await POST(pedir("", "POST", { plataforma: "meta", campanha: longo, anuncio: longo, anuncioId: "123" }));
  assert.equal(r.status, 201);
  const corpo = escritas()[0].corpo as { campaign: string; ad: string };
  assert.deepEqual([[...corpo.campaign].length, [...corpo.ad].length], [200, 200]);
  assert.equal((await POST(pedir("", "POST", { plataforma: "meta", campanha: longo }))).status, 400);
});

test("venda à mão apagada (linha sem pedido nenhum) não conta; a paga na Yampi sem Bling conta", async () => {
  tabelas["GET /rest/v1/journey_ad_codes"] = [LINHA];
  const base = { ad_code: CODIGO, status: "paga", sold_at: agoraMenos(2), value: 100, bling_order_id: null, orders: null };
  tabelas["GET /rest/v1/journey_sales"] = [{ ...base, id: "a", yampi_order_id: null }, { ...base, id: "b", yampi_order_id: "y1", value: 40 }];
  const { codigos } = await (await GET(pedir("", "GET"))).json();
  assert.deepEqual([codigos[0].vendas30, codigos[0].valor30], [1, 40]);
});

test("anúncios lidos: os mais novos primeiro pelo número do id, não pelo texto", async () => {
  const ads = ["712345678901", "120231234567890123", "23851234567890123"].map((id) => ({
    platform: "meta", external_id: id, parent_id: "s1", name: `a-${id.length}`,
  }));
  tabelas["GET /rest/v1/ad_entities"] = ((c: Chamada) => ({
    status: 200,
    corpo: c.url.searchParams.get("kind") === "eq.anuncio" ? ads
      : c.url.searchParams.get("kind") === "eq.conjunto" ? [{ platform: "meta", external_id: "s1", parent_id: "c1", name: "Conj" }]
      : [{ platform: "meta", external_id: "c1", parent_id: null, name: "Camp" }],
  })) as never;
  const { anuncios } = await (await GET(pedir("", "GET"))).json();
  assert.deepEqual(anuncios.map((a: { anuncio: string }) => a.anuncio), ["a-18", "a-17", "a-12"]);
});
