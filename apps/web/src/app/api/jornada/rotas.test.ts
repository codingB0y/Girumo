// apps/web/src/app/api/jornada/rotas.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET as cortes } from "./cortes/route";
import { POST as esquecer } from "./pessoas/[id]/esquecer/route";
import { GET as ficha } from "./pessoas/[id]/route";
import { POST as unir } from "./pessoas/[id]/unir/route";
import { GET as pessoas, POST as buscar } from "./pessoas/route";
import { GET as planilha } from "./planilha/route";
import { GET as relatorio } from "./relatorio/route";

/** As rotas do T1 da Jornada, com a sessão por Bearer contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const ID = "30a70000-0000-4000-8000-0000000000a1";
const OUTRA = "30a70000-0000-4000-8000-0000000000a2";
const RELATORIO = {
  vendido: 300.5, pagos: 3, abertos: 1, gasto: 123.45, anterior: { vendido: 0, pagos: 0 },
  certeza: { confirmada: 300.5, telefone: 0, declarada: 0, nenhuma: 0 },
  tipos: [{ tipo: "pago", valor: 300.5, pedidos: 4 }], dias: [], funis: [{ chave: "vip", nome: null, vendido: 9 }],
  anuncios: {
    google: { conta: true, gasto: 45.67, vendido: 0, pedidos: 0, visitas: 0 },
    meta: { conta: null, gasto: 0, vendido: 300.5, pedidos: 4, visitas: 5 }, outra: { conta: null, gasto: 0, vendido: 0, pedidos: 0, visitas: 0 },
  },
  doFunil: { vendido: 9, pedidos: 1, gasto: 67.89 }, faixas: [5, 4, 3, 2, 1], fora: null,
};
const LINHA = {
  chave: "=1+1", nome: "=HYPERLINK(\"x\")", detalhe: "Instagram", tipo: "pago", estimado: false, visitas: 9, contatos: 3, pedidos: 2,
  vendido: 1234.5, viram: null, naSacola: null, gasto: 123.45, retorno: 10,
};
const PESSOA = {
  id: ID, anonima: false, nome: "Cliente Exemplo", telefone: "+5511900000000", codigo: "7K3F2", tipo: "pago", canal: "Instagram",
  campanha: null, via: "codigo", faixa: 5, visitas: 1, primeira: null, ultima: "2026-12-20T12:00:00+00:00", pedidos: 1, vendido: 10,
};
const FICHA = {
  id: ID, anonima: false, nome: "Cliente Exemplo", telefone: null, temEmail: false, codigos: [], aparelhos: [],
  desde: "2026-12-20T12:00:00+00:00", visitas: [], grupos: [], pedidos: [],
};

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ journey_enabled: true }],
    "GET /rest/v1/journey_visits": [{ started_at: "2026-12-03T01:30:00+00:00" }],
    "POST /rest/v1/rpc/journey_report": RELATORIO,
    "POST /rest/v1/rpc/journey_breakdown": { linhas: [LINHA], total: 1 },
    "POST /rest/v1/rpc/journey_people_page": { pessoas: [PESSOA], proxima: null },
    "POST /rest/v1/rpc/journey_person": FICHA,
    "POST /rest/v1/rpc/journey_forget": true,
    "POST /rest/v1/rpc/journey_merge": ID,
  };
});

function pedir(caminho: string, corpo?: unknown, loja?: string): Request {
  return new Request(`http://painel.test/api/jornada/${caminho}`, {
    method: corpo === undefined ? "GET" : "POST",
    headers: { authorization: "Bearer sessao", "content-type": "application/json", ...(loja ? { "x-tenant-id": loja } : {}) },
    body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}
const com = (id: string) => ({ params: Promise.resolve({ id }) });
const rpc = (nome: string) => chamadas.filter((c) => c.url.pathname === `/rest/v1/rpc/${nome}`).map((c) => c.corpo as Record<string, unknown>);
const PERIODO = "de=2026-12-01&ate=2026-12-20";

const TODAS: [string, () => Promise<Response>][] = [
  ["relatorio", () => relatorio(pedir("relatorio"))],
  ["cortes", () => cortes(pedir("cortes?por=origem"))],
  ["pessoas", () => pessoas(pedir("pessoas"))],
  ["busca", () => buscar(pedir("pessoas", { q: "Ana" }))],
  ["ficha", () => ficha(pedir(`pessoas/${ID}`), com(ID))],
  ["planilha", () => planilha(pedir("planilha?por=origem"))],
  ["esquecer", () => esquecer(pedir(`pessoas/${ID}/esquecer`, {}), com(ID))],
  ["unir", () => unir(pedir(`pessoas/${ID}/unir`, { com: OUTRA }), com(ID))],
];

test("a loja é a da sessão, nunca a da URL, e as faixas saem do servidor", async () => {
  const r = await relatorio(pedir(`relatorio?${PERIODO}&funil=vip&tenant_id=loja-x&p_tenant=loja-x&credito=primeiro`));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(rpc("journey_report")[0], {
    p_tenant: "loja-b", p_de: "2026-12-01", p_ate: "2026-12-20", p_funil: "vip",
    p_faixas: ["visita", "contato", "grupo", "grupo_entrada", "pago"], p_credito: "primeiro", p_compras: "todas",
  });
  const corpo = await r.json();
  assert.deepEqual(corpo.periodo, { de: "2026-12-01", ate: "2026-12-20" });
  assert.deepEqual(corpo.relatorio.faixas[0], { nome: "abriram a página", pessoas: 5 });
  assert.equal(corpo.relatorio.gasto, 123.45);
  assert.deepEqual(corpo.relatorio.anuncios, RELATORIO.anuncios);
  // 22h30 do dia 2 em São Paulo. A visita montada depois não conta como medida.
  assert.equal(corpo.medidaDesde, "2026-12-02");
  const [visita] = chamadas.filter((c) => c.url.pathname === "/rest/v1/journey_visits").map((c) => Object.fromEntries(c.url.searchParams));
  assert.deepEqual(visita, { select: "started_at", tenant_id: "eq.loja-b", origin: "neq.retroativo", order: "started_at.asc", limit: "1" });
});

test("operador: gasto e retorno saem nulos do servidor, na tela e na planilha", async () => {
  papel = "operator";
  for (const r of [await relatorio(pedir("relatorio?funil=vip")), await cortes(pedir("cortes?por=campanha")), await planilha(pedir("planilha?por=campanha"))]) {
    assert.equal(r.status, 200);
    const texto = await r.text();
    assert.doesNotMatch(texto, /123[.,]45|67[.,]89|45[.,]67|"conta"|Gasto|Retorno/);
    assert.match(texto, /vendido|Vendido/);
  }
});

test("planilha: quem veio pelo WhatsApp sai com o nome que a tela usa, sem dizer que foi num grupo", async () => {
  tabelas["POST /rest/v1/rpc/journey_breakdown"] = { linhas: [{ ...LINHA, nome: "WhatsApp", detalhe: null, tipo: "grupo" }], total: 1 };
  assert.match(await (await planilha(pedir("planilha?por=origem"))).text(), /\r\n"WhatsApp";"";"grupo e WhatsApp";"9";/);
});

test("vendedora: 403 em todas, sem nenhuma função chamada", async () => {
  papel = "seller";
  for (const [nome, chamar] of TODAS) assert.equal((await chamar()).status, 403, nome);
  assert.equal(chamadas.filter((c) => c.url.pathname.includes("/rpc/")).length, 0);
});

test("loja com a Jornada desligada: 403 com o código, sem nenhuma função chamada", async () => {
  tabelas["GET /rest/v1/tenant_settings"] = [{ journey_enabled: false }];
  for (const [nome, chamar] of TODAS) {
    const r = await chamar();
    assert.equal(r.status, 403, nome);
    assert.equal((await r.json()).code, "jornada_desligada", nome);
  }
  assert.equal(chamadas.filter((c) => c.url.pathname.includes("/rpc/")).length, 0);
});

test("unir e esquecer são só de quem tem settings:connection", async () => {
  papel = "operator";
  assert.equal((await esquecer(pedir("x", {}), com(ID))).status, 403);
  assert.equal((await unir(pedir("x", { com: OUTRA }), com(ID))).status, 403);
  assert.equal(chamadas.filter((c) => c.url.pathname.includes("/rpc/")).length, 0);
});

test("parâmetro errado: 400 com mensagem, sem ir ao banco", async () => {
  const ruins: Promise<Response>[] = [
    relatorio(pedir("relatorio?funil=xis")), relatorio(pedir("relatorio?de=2024-01-01&ate=2026-01-01")),
    cortes(pedir("cortes")), cortes(pedir("cortes?por=xis")), planilha(pedir("planilha?por=xis")),
    pessoas(pedir("pessoas?filtro=xis")), pessoas(pedir("pessoas?q=Ana")), buscar(pedir("pessoas", "{")), buscar(pedir("pessoas", {})),
    unir(pedir("x", { com: ID }), com(ID)), unir(pedir("x", { com: "torto" }), com(ID)), unir(pedir("x", "{"), com(ID)),
  ];
  for (const r of await Promise.all(ruins)) {
    assert.equal(r.status, 400);
    assert.equal(typeof (await r.json()).error, "string");
  }
  assert.equal(chamadas.filter((c) => c.url.pathname.includes("/rpc/")).length, 0);
});

test("pessoas: a busca vai no corpo e a certeza sai da via", async () => {
  const r = await buscar(pedir("pessoas", { q: " (11) 90000-0000 ", filtro: "comprou", limite: 10 }));
  assert.equal(r.status, 200);
  const corpo = await r.json();
  assert.equal(corpo.pessoas[0].certeza, "confirmada");
  const [p] = rpc("journey_people_page");
  assert.deepEqual([p.p_tenant, p.p_busca, p.p_filtro, p.p_limite, p.p_depois], ["loja-b", "(11) 90000-0000", "comprou", 10, null]);
});

test("ficha, unir e esquecer: id torto ou de outra loja é 404 igual", async () => {
  assert.equal((await ficha(pedir("x"), com("torto"))).status, 404);
  assert.equal((await esquecer(pedir("x", {}), com("torto"))).status, 404);
  assert.equal(chamadas.filter((c) => c.url.pathname.includes("/rpc/")).length, 0);

  assert.equal((await ficha(pedir("x"), com(ID))).status, 200);
  assert.deepEqual(rpc("journey_person")[0], { p_tenant: "loja-b", p_pessoa: ID });
  const unida = await unir(pedir("x", { com: OUTRA }), com(ID));
  assert.deepEqual(await unida.json(), { id: ID });
  assert.deepEqual(rpc("journey_merge")[0], { p_tenant: "loja-b", p_fica: ID, p_sai: OUTRA });
  assert.deepEqual(await (await esquecer(pedir("x", {}), com(ID))).json(), { ok: true });

  tabelas["POST /rest/v1/rpc/journey_person"] = () => ({ status: 200, corpo: null });
  tabelas["POST /rest/v1/rpc/journey_forget"] = false;
  tabelas["POST /rest/v1/rpc/journey_merge"] = () => ({ status: 400, corpo: { code: "P0001", message: "pessoa_nao_encontrada" } });
  for (const r of [await ficha(pedir("x"), com(ID)), await esquecer(pedir("x", {}), com(ID)), await unir(pedir("x", { com: OUTRA }), com(ID))]) {
    assert.equal(r.status, 404);
    assert.deepEqual(await r.json(), { error: "Pessoa não encontrada." });
  }
});

test("funil que a loja apagou: 400; erro do banco: 500 sem a mensagem dele na resposta nem no log", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  tabelas["POST /rest/v1/rpc/journey_report"] = () => ({ status: 400, corpo: { code: "22023", message: "funil invalido" } });
  assert.equal((await relatorio(pedir("relatorio?funil=f_velho"))).status, 400);
  tabelas["POST /rest/v1/rpc/journey_people_page"] = () => ({ status: 500, corpo: { code: "XX000", message: "falhou com Ana Exemplo" } });
  const r = await buscar(pedir("pessoas", { q: "Ana Exemplo" }));
  assert.equal(r.status, 500);
  assert.doesNotMatch(await r.text(), /Ana/);
  assert.match(JSON.stringify(log.mock.calls.map((c) => c.arguments)), /XX000/);
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map((c) => c.arguments)), /Ana/);
});

test("passou do tempo do banco: 503 com o que fazer, em todas as leituras", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const f of ["report", "breakdown", "people_page", "person"]) {
    tabelas[`POST /rest/v1/rpc/journey_${f}`] = () => ({ status: 500, corpo: { code: "57014", message: "canceling statement due to statement timeout" } });
  }
  for (const [nome, chamar] of TODAS.slice(0, 6)) {
    const r = await chamar();
    assert.equal(r.status, 503, nome);
    assert.match((await r.json()).error, /demorou demais/, nome);
  }
});

test("planilha: célula que vira fórmula é neutralizada, e o nome do arquivo não tem nada da loja", async () => {
  const r = await planilha(pedir(`planilha?por=origem&${PERIODO}`));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-disposition"), 'attachment; filename="jornada-origem-2026-12-01-a-2026-12-20.csv"');
  const linhas = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await r.arrayBuffer()).split("\r\n");
  assert.equal(linhas[0], '\uFEFF"Origem";"Detalhe";"Tipo";"Visitas";"Contatos";"Pedidos";"Vendido";"Gasto";"Retorno"');
  assert.equal(linhas[1], `"'=HYPERLINK(""x"")";"Instagram";"pago";"9";"3";"2";"1234,50";"123,45";"10,00"`);
});

test("as leituras repartem um teto por loja: passou dele, 429 sem ir à função, e a outra loja segue", async () => {
  const loja = "loja-do-teto";
  const rotas = [() => relatorio(pedir("relatorio", undefined, loja)), () => cortes(pedir("cortes?por=pagina", undefined, loja)),
    () => pessoas(pedir("pessoas", undefined, loja)), () => ficha(pedir("x", undefined, loja), com(ID))];
  for (let i = 0; i < 120; i++) assert.equal((await rotas[i % 4]()).status, 200, String(i));
  chamadas.length = 0;
  for (const chamar of rotas) assert.equal((await chamar()).status, 429);
  assert.equal(chamadas.filter((c) => c.url.pathname.includes("/rpc/journey")).length, 0);
  assert.equal((await relatorio(pedir("relatorio", undefined, "loja-vizinha"))).status, 200);
});
