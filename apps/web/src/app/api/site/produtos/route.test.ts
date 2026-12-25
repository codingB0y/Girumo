import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { GET as CRON } from "@/app/api/cron/produtos/route";
import { GET as STATUS } from "@/app/api/site/status/route";
import { ENV, linhaDaConexao, servirYampi, type EstadoYampiFalso, type RespostaFalsa } from "@/test/yampi-falso";

import { PATCH } from "./[sku]/route";
import { PATCH as PATCH_ORDEM } from "./ordem/route";
import { POST } from "./atualizar/route";
import { GET } from "./route";

/** As rotas da tela Produtos e o cron, contra o PostgREST e a Yampi de mentira. */

let papel = "owner";
let banco: Record<string, RespostaFalsa | RespostaFalsa[]> = {};
let yampi: Record<string, RespostaFalsa | RespostaFalsa[]> = {};
const LOJA = "11111111-1111-4111-8111-111111111111";
const estado: EstadoYampiFalso = { papel: () => papel, tenant: () => LOJA, banco: () => banco, yampi: () => yampi, chamadas: [], chamadasYampi: [], linhaDoTempo: [] };
servirYampi(estado);

const CUSTO = 41.37;
const LINHA = {
  sku_id: 101, product_id: 11, name: "Conjunto Exemplo", slug: "conjunto-exemplo", category: null, price: 100, promo_price: null,
  cost: CUSTO, stock: 3, images: [], active: true, showcase: {}, synced_at: "2026-12-25T10:00:00Z",
};
const ESTADO = {
  tenant_id: LOJA, started_at: null, finished_at: null, completed_at: null, round_started_at: null, next_page: 1,
  read_count: 0, saved_count: 0, skipped_count: 0, odd_fields: [], last_error: null, events_after: null,
};

beforeEach(() => {
  Object.assign(process.env, ENV);
  papel = "owner";
  banco = {
    "GET /rest/v1/tenant_settings": [200, [{ tenant_id: LOJA, site_enabled: true }]],
    "GET /rest/v1/store_products": [200, [LINHA]],
    "POST /rest/v1/store_products": [201, []],
    "PATCH /rest/v1/store_products": [200, [{ sku_id: 101 }]],
    "GET /rest/v1/store_product_sync": [200, [ESTADO]],
    "POST /rest/v1/store_product_sync": [201, []],
    "PATCH /rest/v1/store_product_sync": [200, [ESTADO]],
    "GET /rest/v1/yampi_connections": [200, [linhaDaConexao({}, LOJA)]],
    "GET /rest/v1/yampi_events": [200, []],
    "GET /rest/v1/site_pages": [200, []],
  };
  yampi = {
    "GET /loja-exemplo/pricing/freebies": [200, { data: [] }],
    "GET /loja-exemplo/catalog/products": [200, {
      data: [{ id: 11, name: "Conjunto Exemplo", skus: { data: [{ id: 101, price_sale: 100, price_cost: CUSTO, quantity_managed: false }] } }],
      meta: { pagination: { total_pages: 1 } },
    }],
  };
  estado.chamadas.length = 0;
  estado.chamadasYampi.length = 0;
});

const pedir = (metodo: string, corpo?: unknown) =>
  new Request("http://girumo.test/api/site/produtos", {
    method: metodo,
    headers: { authorization: "Bearer token-falso", "x-tenant-id": LOJA, "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
const patch = (corpo: unknown, sku = "101") => PATCH(pedir("PATCH", corpo), { params: Promise.resolve({ sku }) });
const ordem = (corpo: unknown) => PATCH_ORDEM(pedir("PATCH", corpo));
const rpcs = (fn: string) => estado.chamadas.filter((c) => c.url.pathname === `/rest/v1/rpc/${fn}`);
const escritas = (tabela: string) => estado.chamadas.filter((c) => c.metodo !== "GET" && c.url.pathname === `/rest/v1/${tabela}`);

test("custo: dono e administrador veem; operador não, nem o banco é perguntado", async () => {
  for (const p of ["owner", "admin"]) {
    papel = p;
    const corpo = await (await GET(pedir("GET"))).json();
    assert.equal(corpo.produtos[0].custo, CUSTO, p);
  }
  estado.chamadas.length = 0;
  papel = "operator";
  const r = await GET(pedir("GET"));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.doesNotMatch(await r.text(), /41\.37|custo|cost/);
  const lida = estado.chamadas.find((c) => c.url.pathname === "/rest/v1/store_products")!;
  assert.doesNotMatch(lida.url.searchParams.get("select")!, /cost|\*/);
});

test("onde aparece: as páginas da loja da sessão que usam produtos", async () => {
  banco["GET /rest/v1/site_pages"] = [200, [{
    id: "pg-1", path: "/quiz", name: "Quiz de exemplo", model: "grupo-vip", status: "rascunho", draft: {}, published: null, hidden: [],
  }]];
  const r = await GET(pedir("GET"));
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).paginas, [], "página sem produto não entra");
  const lida = estado.chamadas.find((c) => c.url.pathname === "/rest/v1/site_pages")!;
  assert.equal(lida.url.searchParams.get("tenant_id"), `eq.${LOJA}`);
});

test("status das páginas prontas: ligado, desligado e vendedora", async () => {
  assert.deepEqual(await (await STATUS(pedir("GET"))).json(), { enabled: true });
  banco["GET /rest/v1/tenant_settings"] = [200, []];
  const r = await STATUS(pedir("GET"));
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { enabled: false });
  papel = "seller";
  assert.equal((await STATUS(pedir("GET"))).status, 403);
});

test("vendedora: 403 nas três rotas, sem tocar nos produtos", async () => {
  papel = "seller";
  for (const r of [await GET(pedir("GET")), await patch({}), await ordem({}), await POST(pedir("POST"))]) assert.equal(r.status, 403);
  assert.equal(rpcs("journey_product_order").length, 0);
  assert.equal(estado.chamadas.some((c) => c.url.pathname.startsWith("/rest/v1/store_")), false);
});

test("site desligado: 403 e nenhuma chamada à Yampi", async () => {
  banco["GET /rest/v1/tenant_settings"] = [200, []];
  for (const r of [await GET(pedir("GET")), await patch({}), await ordem({}), await POST(pedir("POST"))]) assert.equal(r.status, 403);
  assert.equal(estado.chamadasYampi.length, 0);
});

test("vitrine: preço, estoque, custo ou loja no corpo recusam o pedido inteiro", async () => {
  for (const extra of [{ preco: 1 }, { price: 1 }, { estoque: 9 }, { stock: 9 }, { custo: 1 }, { tenant_id: "outra" }, { active: false }]) {
    assert.equal((await patch({ selo: "novo", ...extra })).status, 400, JSON.stringify(extra));
  }
  assert.equal(escritas("store_products").length, 0);
  // Com `ordem` no corpo (aba aberta antes da troca de versão) grava a vitrine inteira, como sempre.
  const r = await patch({ selo: "novo", ordem: null });
  assert.equal(r.status, 200);
  const [gravada] = escritas("store_products");
  assert.deepEqual(Object.keys(gravada.corpo as object), ["showcase"]);
  assert.equal(gravada.url.searchParams.get("tenant_id"), `eq.${LOJA}`);
});

test("vitrine de SKU que não é da loja: 404", async () => {
  banco["PATCH /rest/v1/store_products"] = [200, []];
  assert.equal((await patch({ ordem: 1 })).status, 404);
  banco["POST /rest/v1/rpc/journey_product_showcase"] = [200, null];
  assert.equal((await patch({})).status, 404);
});

test("vitrine sem `ordem`: o banco guarda a dele e a resposta traz o que ficou", async () => {
  banco["POST /rest/v1/rpc/journey_product_showcase"] = [200, { resumo: null, selo: "novo", ordem: 30, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] }];
  const r = await patch({ selo: "novo" });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).vitrine.ordem, 30);
  assert.equal(escritas("store_products").length, 0);
  assert.deepEqual(rpcs("journey_product_showcase").map((c) => c.corpo), [
    { p_tenant: LOJA, p_sku: "101", p_vitrine: { resumo: null, selo: "novo", ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [], descricaoDasFotos: {}, tituloNaBusca: null } },
  ]);
});

test("ordem: só SKU e número, com a loja da sessão; responde os gravados", async () => {
  banco["POST /rest/v1/rpc/journey_product_order"] = [200, ["101"]];
  const r = await ordem({ ordens: [{ sku: "101", ordem: 10 }, { sku: "999", ordem: 20 }] });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { salvos: ["101"] });
  assert.deepEqual(rpcs("journey_product_order").map((c) => c.corpo), [
    { p_tenant: LOJA, p_ordens: [{ sku: "101", ordem: 10 }, { sku: "999", ordem: 20 }] },
  ]);
});

test("ordem: campo de fora, número torto, SKU repetido ou lista grande demais recusam o pedido inteiro", async () => {
  const um = { sku: "101", ordem: 10 };
  const corpos = [
    null, {}, { ordens: [] }, { ordens: [um], tenant_id: "outra" }, { ordens: [{ ...um, selo: "x" }] },
    { ordens: [{ ...um, ordem: -1 }] }, { ordens: [{ ...um, ordem: 10000 }] }, { ordens: [{ ...um, ordem: null }] },
    { ordens: [{ ...um, sku: "abc" }] }, { ordens: [um, um] },
    { ordens: Array.from({ length: 501 }, (_, i) => ({ sku: String(i + 1), ordem: 1 })) },
  ];
  for (const corpo of corpos) assert.equal((await ordem(corpo)).status, 400, JSON.stringify(corpo).slice(0, 80));
  assert.equal(rpcs("journey_product_order").length, 0);
});

test("Atualizar agora: lê a Yampi, grava com a loja da sessão e responde sem custo", async () => {
  const r = await POST(pedir("POST", { tenantId: "outra" }));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { parcial: false, lidos: 1, pulados: 0 });
  const [chamada] = estado.chamadasYampi;
  assert.equal(chamada.consulta.get("include"), "skus,images,categories");
  assert.equal(chamada.consulta.get("limit"), "50");
  const [gravada] = escritas("store_products").filter((c) => c.metodo === "POST");
  assert.equal((gravada.corpo as Array<{ tenant_id: string }>)[0].tenant_id, LOJA);
  assert.ok(!("showcase" in (gravada.corpo as object[])[0]));
});

test("Atualizar agora com a trava ocupada: 429 sem chamar a Yampi", async () => {
  banco["PATCH /rest/v1/store_product_sync"] = [200, []];
  assert.equal((await POST(pedir("POST"))).status, 429);
  assert.equal(estado.chamadasYampi.length, 0);
});

const cron = (authorization = `Bearer ${ENV.CRON_SECRET}`) =>
  CRON(new Request("https://app.girumo.test/api/cron/produtos", { headers: { authorization } }));

test("cron sem o secret certo: 401 e nada roda", async () => {
  assert.equal((await cron("Bearer outro")).status, 401);
  assert.equal(estado.chamadas.length, 0);
});

test("cron sem loja com site ligado: não consulta conexão nem chama a Yampi", async () => {
  banco["GET /rest/v1/tenant_settings"] = [200, []];
  const r = await cron();
  const brindes = { lidos: 0, comBrinde: 0, falhas: 0, ignorados: {} };
  assert.deepEqual(await r.json(), { ok: true, atualizadas: 0, baixas: 0, erros: 0, brindes });
  assert.deepEqual(estado.chamadas.map((c) => c.url.pathname), ["/rest/v1/tenant_settings"]);
  assert.equal(estado.chamadasYampi.length, 0);
});

test("cron: atualiza a loja ligada e a resposta só conta", async () => {
  banco["GET /rest/v1/store_product_sync"] = [200, []];
  const r = await cron();
  const corpo = await r.json();
  const brindes = { lidos: 1, comBrinde: 0, falhas: 0, ignorados: {} };
  assert.deepEqual(corpo, { ok: true, atualizadas: 1, baixas: 0, erros: 0, brindes });
  assert.equal(estado.chamadasYampi.length, 2);
});

test("cron: brinde que a Yampi recusa não marca erro no catálogo nem grava brinde", async () => {
  yampi["GET /loja-exemplo/pricing/freebies"] = [403, { message: "sem permissão" }];
  const r = await cron();
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).brindes, { lidos: 0, comBrinde: 0, falhas: 1, ignorados: {} });
  const gravados = escritas("store_product_sync").map((c) => JSON.stringify(c.corpo));
  assert.equal(gravados.some((g) => g.includes('"gift_read_at"')), false);
});

test("em andamento só enquanto a rodada não falhou", async () => {
  banco["GET /rest/v1/store_product_sync"] = [200, [{ ...ESTADO, round_started_at: "2026-12-25T10:00:00Z" }]];
  assert.equal((await (await GET(pedir("GET"))).json()).atualizacao.emAndamento, true);
  banco["GET /rest/v1/store_product_sync"] = [200, [{ ...ESTADO, round_started_at: "2026-12-25T10:00:00Z", last_error: "x" }]];
  assert.equal((await (await GET(pedir("GET"))).json()).atualizacao.emAndamento, false);
});

test("link de pagamento: a tela só sabe se existe, nunca o host ou o token", async () => {
  banco["GET /rest/v1/store_products"] = [200, [
    { ...LINHA, checkout_host: "seguro.loja-exemplo.com.br", checkout_token: "TOKENSECRETO" },
    { ...LINHA, sku_id: 102, checkout_host: null, checkout_token: null },
  ]];
  const texto = await (await GET(pedir("GET"))).text();
  assert.doesNotMatch(texto, /TOKENSECRETO|seguro\.loja-exemplo|checkout/);
  assert.deepEqual(JSON.parse(texto).produtos.map((p: { temLink: boolean }) => p.temLink), [true, false]);
});

const midia = (nome: string) => Buffer.from(`${LOJA}/media/${nome}.jpg`).toString("base64url");

test("vitrine: aba antiga sem `nome`, `fotos` e `tituloNaBusca` não apaga o que está salvo", async () => {
  banco["GET /rest/v1/store_products"] = [200, [{ ...LINHA, showcase: { nome: "Lua", fotos: [midia("a")], tituloNaBusca: "Lua no atacado" } }]];
  banco["POST /rest/v1/rpc/journey_product_showcase"] = [200, {}];
  assert.equal((await patch({ selo: "novo" })).status, 200);
  // A de antes do título mandava os outros dois.
  assert.equal((await patch({ nome: null, fotos: [] })).status, 200);
  // Quem manda a chave vazia apaga.
  assert.equal((await patch({ nome: null, fotos: [], tituloNaBusca: "" })).status, 200);
  const gravadas = rpcs("journey_product_showcase").map((c) => (c.corpo as { p_vitrine: Record<string, unknown> }).p_vitrine);
  assert.deepEqual(gravadas.map((v) => [v.nome, v.fotos, v.tituloNaBusca]), [
    ["Lua", [midia("a")], "Lua no atacado"], [null, [], "Lua no atacado"], [null, [], null],
  ]);
});

test("vitrine: a descrição da foto fica quando a aba antiga não a manda, e sai junto com a foto", async () => {
  const descricaoDasFotos = { [midia("a")]: "Vestido azul", [midia("b")]: "Vestido rosa" };
  banco["GET /rest/v1/store_products"] = [200, [{ ...LINHA, showcase: { fotos: [midia("a"), midia("b")], descricaoDasFotos } }]];
  banco["POST /rest/v1/rpc/journey_product_showcase"] = [200, {}];
  assert.equal((await patch({ selo: "novo" })).status, 200);
  assert.equal((await patch({ nome: null, fotos: [midia("b")], tituloNaBusca: null })).status, 200);
  assert.equal((await patch({ nome: null, fotos: [midia("b")], tituloNaBusca: null, descricaoDasFotos: { [midia("a")]: "x", [midia("b")]: " De costas " } })).status, 200);
  assert.equal((await patch({ nome: null, fotos: [midia("b")], tituloNaBusca: null, descricaoDasFotos: {} })).status, 200);
  const gravadas = rpcs("journey_product_showcase").map((c) => (c.corpo as { p_vitrine: Record<string, unknown> }).p_vitrine);
  assert.deepEqual(gravadas.map((v) => v.descricaoDasFotos), [descricaoDasFotos, { [midia("b")]: "Vestido rosa" }, { [midia("b")]: "De costas" }, {}]);
});

test("vitrine: foto nova só entra se for da biblioteca da loja; a que já estava não é conferida de novo", async () => {
  banco["GET /rest/v1/store_products"] = [200, [{ ...LINHA, showcase: { fotos: [midia("a")] } }]];
  banco["POST /rest/v1/rpc/journey_product_showcase"] = [200, {}];
  banco["GET /rest/v1/uploads"] = [200, []];
  assert.equal((await patch({ nome: null, fotos: [midia("a"), midia("alheia")] })).status, 400);
  assert.equal(rpcs("journey_product_showcase").length, 0);
  banco["GET /rest/v1/uploads"] = [200, [{ path: `uploads/${LOJA}/media/b.jpg` }]];
  assert.equal((await patch({ nome: null, fotos: [midia("a"), midia("b")] })).status, 200);
  const lida = estado.chamadas.find((c) => c.url.pathname === "/rest/v1/uploads")!;
  assert.equal(lida.url.searchParams.get("tenant_id"), `eq.${LOJA}`);
});

test("vitrine: nome, título ou descrição longa, foto repetida, foto demais ou endereço no lugar do id recusam o pedido", async () => {
  const nove = Array.from({ length: 9 }, (_, i) => midia(String(i)));
  const descricoes = [{ [midia("a")]: "x".repeat(501) }, { "https://evil.example/a.jpg": "x" }, Object.fromEntries(nove.map((id) => [id, "x"]))];
  for (const corpo of [
    { nome: "x".repeat(61) }, { tituloNaBusca: "x".repeat(121) }, { fotos: [midia("a"), midia("a")] }, { fotos: nove }, { fotos: ["https://evil.example/a.jpg"] },
    ...descricoes.map((descricaoDasFotos) => ({ descricaoDasFotos })),
  ]) {
    assert.equal((await patch(corpo)).status, 400, JSON.stringify(corpo));
  }
  assert.equal(escritas("store_products").length, 0);
});

test("vitrine: selo de 40 letras passa e de 41 é recusado", async () => {
  banco["POST /rest/v1/rpc/journey_product_showcase"] = [200, {}];
  assert.equal((await patch({ selo: "x".repeat(40) })).status, 200);
  assert.equal((await patch({ selo: "x".repeat(41) })).status, 400);
});
