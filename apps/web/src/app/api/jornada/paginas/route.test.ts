import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import type { PaginasAchadas } from "@/lib/jornada/ajustes";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET, PATCH } from "./route";

/** As páginas achadas, contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const { doBanco, escritas } = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const PAGINA = {
  host: "loja-exemplo.com.br", path: "/oferta", funnel: "todos", source: "auto", ignored: false, form: "achado",
  last_seen_at: "2026-12-20T12:00:00+00:00",
};
const ALVO = { host: PAGINA.host, caminho: PAGINA.path };

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ journey_enabled: true }],
    "GET /rest/v1/journey_pages": [PAGINA],
    "GET /rest/v1/custom_domains": [],
    "PATCH /rest/v1/journey_pages": [{ path: PAGINA.path }],
  };
});

const pedir = (query: string, corpo?: unknown) =>
  new Request(`http://painel.test/api/jornada/paginas${query}`, {
    method: corpo === undefined ? "GET" : "PATCH",
    headers: { authorization: "Bearer sessao", "content-type": "application/json" },
    body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
const dePaginas = () => doBanco().filter((c) => c.url.pathname.endsWith("/journey_pages"));

test("lista 50 por vez, da loja da sessão, em ordem estável", async () => {
  papel = "operator";
  const r = await GET(pedir("?tenant_id=loja-x"));
  assert.equal(r.status, 200);
  const corpo = (await r.json()) as PaginasAchadas;
  assert.equal(corpo.total, 1);
  assert.equal(corpo.podeMudar, false);
  assert.equal(corpo.leFormulario, true);
  assert.deepEqual(corpo.paginas[0], {
    host: PAGINA.host, caminho: "/oferta", funil: "todos", fonte: "auto", ignorada: false, formulario: "achado", daGirumo: false, vistaEm: PAGINA.last_seen_at,
  });
  const q = dePaginas()[0].url.searchParams;
  assert.equal(q.get("tenant_id"), "eq.loja-b");
  assert.equal(q.get("ignored"), "eq.false");
  assert.equal(q.get("order"), "last_seen_at.desc,host.asc,path.asc");
  assert.equal(q.get("offset"), "0");
  assert.equal(q.get("limit"), "50");
});

test("busca não deixa o texto virar filtro", async () => {
  await GET(pedir(`?q=${encodeURIComponent("https://Loja),tenant_id.eq.x(*%of_erta")}&ignoradas=1&de=50`));
  const q = dePaginas()[0].url.searchParams;
  assert.equal(q.get("or"), "(path.ilike.*loja__tenant_id.eq.x___25of_erta*,host.ilike.*loja__tenant_id.eq.x___25of_erta*)");
  assert.equal(q.get("ignored"), "eq.true");
  assert.equal(q.get("offset"), "50");
});

test("busca acha endereço com acento e com `:id`", async () => {
  await GET(pedir(`?q=${encodeURIComponent("/promoção")}`));
  await GET(pedir(`?q=${encodeURIComponent("/pedido/:id")}`));
  await GET(pedir(`?q=${encodeURIComponent("/promo%c3%a7")}`));
  const filtros = dePaginas().map((c) => /path\.ilike\.\*(.*?)\*,/.exec(c.url.searchParams.get("or") ?? "")?.[1]);
  assert.deepEqual(filtros, ["/promo_c3_a7_c3_a3o", "/pedido/_id", "/promo_c3_a7"]);
});

test("corrigir o funil grava manual; só UPDATE, nunca cria", async () => {
  const r = await PATCH(pedir("", { ...ALVO, funil: "vip" }));
  assert.equal(r.status, 200);
  const e = escritas();
  assert.equal(e.length, 1);
  assert.equal(e[0].metodo, "PATCH");
  assert.deepEqual(e[0].corpo, { funnel: "vip", source: "manual" });
  assert.equal(e[0].url.searchParams.get("tenant_id"), "eq.loja-b");
  assert.equal(e[0].url.searchParams.get("host"), `eq.${PAGINA.host}`);
  assert.equal(e[0].url.searchParams.get("path"), "eq./oferta");
});

test("'não é da loja' ignora e para de ler o formulário dela", async () => {
  await PATCH(pedir("", { ...ALVO, ignorada: true }));
  const e = escritas();
  assert.deepEqual(e.map((c) => c.corpo), [{ ignored: true, source: "manual" }, { form: "desligado" }]);
  assert.equal(e[1].url.searchParams.get("form"), "eq.ligado");
  assert.equal(e[1].url.searchParams.get("tenant_id"), "eq.loja-b");
});

test("página de outra loja (ou que não existe): 404, sem criar", async () => {
  tabelas["PATCH /rest/v1/journey_pages"] = [];
  const r = await PATCH(pedir("", { ...ALVO, funil: "vip" }));
  assert.equal(r.status, 404);
  assert.ok(escritas().every((c) => c.metodo === "PATCH"));
});

test("formulário: liga e desliga só na página da loja da sessão, e só onde há formulário", async () => {
  for (const formulario of ["ligado", "desligado"]) {
    chamadas.length = 0;
    assert.equal((await PATCH(pedir("", { ...ALVO, formulario }))).status, 200);
    const e = escritas();
    assert.deepEqual(e.map((c) => c.corpo), [{ form: formulario }]);
    const q = e[0].url.searchParams;
    assert.deepEqual([q.get("tenant_id"), q.get("host"), q.get("path"), q.get("form")], ["eq.loja-b", `eq.${PAGINA.host}`, "eq./oferta", "neq.nenhum"]);
  }
});

test("página servida pela Girumo, até no domínio da loja: a tela sabe, e a leitura do formulário não liga", async () => {
  const dominio = (hostname: string, status: string) => ({ id: hostname, tenant_id: "loja-b", hostname, status, purpose: "links" });
  const hosts = ["www.girumo.com.br", "links.loja-exemplo.com.br", PAGINA.host];
  tabelas["GET /rest/v1/journey_pages"] = hosts.map((host) => ({ ...PAGINA, host }));
  tabelas["GET /rest/v1/custom_domains"] = [dominio("links.loja-exemplo.com.br", "active")];
  const { paginas } = (await (await GET(pedir(""))).json()) as PaginasAchadas;
  assert.deepEqual(paginas.map((p) => p.daGirumo), [true, true, false]);
  for (const host of hosts.slice(0, 2)) {
    assert.equal((await PATCH(pedir("", { ...ALVO, host, formulario: "ligado" }))).status, 400, host);
  }
  assert.deepEqual(escritas(), []);
  assert.equal((await PATCH(pedir("", { ...ALVO, host: hosts[1], formulario: "desligado" }))).status, 200);
  // Ainda não verificado: quem serve o endereço é o site da loja.
  tabelas["GET /rest/v1/custom_domains"] = [dominio("links.loja-exemplo.com.br", "pending")];
  assert.equal((await PATCH(pedir("", { ...ALVO, host: hosts[1], formulario: "ligado" }))).status, 200);
});

test("com o site da loja na frente sem nada buscado aqui, a página no domínio dele lê formulário", async () => {
  const doSite = (front_paths: string[] | null) => ({
    id: "s", tenant_id: "loja-b", hostname: PAGINA.host, status: "active", purpose: "site", alias_hostname: `www.${PAGINA.host}`, front_paths,
  });
  tabelas["GET /rest/v1/custom_domains"] = [doSite(null)];
  assert.equal((await PATCH(pedir("", { ...ALVO, formulario: "ligado" }))).status, 400);
  tabelas["GET /rest/v1/custom_domains"] = [doSite([])];
  assert.equal((await PATCH(pedir("", { ...ALVO, formulario: "ligado" }))).status, 200);
});

test("operador não muda: 403; campo a mais: 400; desligada: 403", async () => {
  papel = "operator";
  assert.equal((await PATCH(pedir("", { ...ALVO, funil: "vip" }))).status, 403);
  assert.equal((await PATCH(pedir("", { ...ALVO, formulario: "ligado" }))).status, 403);
  papel = "owner";
  for (const corpo of [{ ...ALVO, funil: "vip", tenant_id: "x" }, ALVO, "{", { ...ALVO, funil: "f_x" }]) {
    assert.equal((await PATCH(pedir("", corpo))).status, 400, JSON.stringify(corpo));
  }
  assert.deepEqual(escritas(), []);
  tabelas["GET /rest/v1/tenant_settings"] = [];
  assert.equal((await GET(pedir(""))).status, 403);
  assert.equal((await PATCH(pedir("", { ...ALVO, funil: "vip" }))).status, 403);
  assert.deepEqual(escritas(), []);
});
