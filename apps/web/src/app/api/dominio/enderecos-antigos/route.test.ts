import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

process.env.HUBFLOW_USE_SUPABASE = "1";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET, POST } from "./route";

/** A lista de endereços antigos contra um banco de mentira. Dados inventados (repo público). */

const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
let papel = "owner";
const { escritas, doBanco } = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const REDIRECIONAMENTOS = "/rest/v1/site_redirects";
beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ site_enabled: true }],
    "GET /rest/v1/custom_domains": [{ id: "d", tenant_id: "loja-a", hostname: "loja-exemplo.com.br", purpose: "site", status: "pending" }],
    "GET /rest/v1/site_pages": [{ path: "/vip", status: "no_ar" }, { path: "/rascunho", status: "rascunho" }],
    "GET /rest/v1/tracked_links": [{ slug: "promo" }],
    [`DELETE ${REDIRECIONAMENTOS}`]: [],
    [`GET ${REDIRECIONAMENTOS}`]: [{ from_path: "/a", to_path: "/b" }],
    [`POST ${REDIRECIONAMENTOS}`]: [],
  };
});

const pedir = (corpo?: unknown, loja = "loja-a") =>
  new Request("http://girumo.test/api/dominio/enderecos-antigos", {
    method: corpo === undefined ? "GET" : "POST",
    headers: { authorization: "Bearer token-falso", "x-tenant-id": loja, "content-type": "application/json" },
    body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });

test("lê os da loja", async () => {
  assert.deepEqual(await (await GET(pedir())).json(), { enderecos: [{ de: "/a", para: "/b" }] });
  for (const c of doBanco()) assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-a");
});

test("grava a lista de uma vez, só na loja da sessão, e corrige a corrente que já existia", async () => {
  const res = await POST(pedir({ lista: "/b, /vip\n/x.html, /vip", tenant_id: "loja-b" }));
  // Fora do servidor do Next não há cache para invalidar: a lista gravada vale assim mesmo.
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { gravados: 3 });
  assert.equal(escritas().length, 1);
  assert.deepEqual(escritas()[0].corpo, [["/b", "/vip"], ["/x.html", "/vip"], ["/a", "/vip"]].map(([from_path, to_path]) => ({ tenant_id: "loja-a", from_path, to_path })));
});

test("endereço que uma página no ar encobre sai antes de a lista entrar, só na loja", async () => {
  tabelas[`GET ${REDIRECIONAMENTOS}`] = [{ from_path: "/vip", to_path: "/velha" }];
  assert.equal((await POST(pedir({ lista: "/velha, /vip" }))).status, 200);
  assert.deepEqual(escritas().map((c) => c.metodo), ["DELETE", "POST"]);
  const filtros = escritas()[0].url.searchParams;
  assert.deepEqual([filtros.get("tenant_id"), filtros.get("from_path")], ["eq.loja-a", "eq./vip"]);
});

test("lista com erro não grava nada e diz a linha", async () => {
  for (const [lista, linha] of [["/ok, /vip\n/x, https://outra.com.br/", 2], ["/e, /d\n/d, /e", 1], ["/vip, /", 1], ["/promo, /vip", 1]] as const) {
    const res = await POST(pedir({ lista }));
    assert.equal(res.status, 422, lista);
    assert.equal(((await res.json()) as { linha: number }).linha, linha, lista);
  }
  assert.equal((await POST(pedir("{"))).status, 400);
  assert.equal((await POST(pedir({ lista: 3 }))).status, 400);
  assert.equal((await POST(pedir({ lista: "/a, /b\n".repeat(40_000) }))).status, 413);
  assert.deepEqual(escritas(), []);
});

test("só dono e admin gravam; site desligado é 404; sem domínio é 409; recusa do banco vira motivo", async () => {
  papel = "operator";
  assert.equal((await POST(pedir({ lista: "/x, /vip" }, "loja-c"))).status, 403);
  papel = "owner";
  tabelas[`POST ${REDIRECIONAMENTOS}`] = () => ({ status: 400, corpo: { message: "redirecionamento_em_circulo" } });
  assert.equal((await POST(pedir({ lista: "/x, /vip" }, "loja-c"))).status, 422);
  tabelas["GET /rest/v1/custom_domains"] = [];
  assert.equal((await POST(pedir({ lista: "/x, /vip" }, "loja-c"))).status, 409);
  tabelas["GET /rest/v1/tenant_settings"] = [{ site_enabled: false }];
  assert.equal((await POST(pedir({ lista: "/x, /vip" }, "loja-c"))).status, 404);
  assert.equal((await GET(pedir())).status, 404);
});

test("teto por loja: a 11ª lista no minuto é 429, e a outra loja não é afetada", async () => {
  const status: number[] = [];
  for (let i = 0; i < 11; i++) status.push((await POST(pedir({ lista: "/vip, /" }, "loja-do-teto"))).status);
  assert.deepEqual([status.slice(0, 10).every((s) => s === 422), status[10]], [true, 429]);
  assert.equal((await POST(pedir({ lista: "/vip, /" }, "loja-vizinha"))).status, 422);
});

test("a linha mantida não aparece entre as que redirecionam, não se regrava nem se apaga", async () => {
  const mantida = { from_path: "/comprar/kit-exemplo", to_path: "/produto/kit-exemplo", keep: true };
  tabelas[`GET ${REDIRECIONAMENTOS}`] = [{ from_path: "/a", to_path: "/b", keep: false }, mantida];
  assert.deepEqual(await (await GET(pedir(undefined, "loja-m"))).json(), { enderecos: [{ de: "/a", para: "/b" }] });
  assert.equal((await POST(pedir({ lista: "/comprar/kit-exemplo, /vip" }, "loja-m"))).status, 422);
  assert.deepEqual(escritas(), []);
  assert.equal((await POST(pedir({ lista: "/velho, /comprar/kit-exemplo" }, "loja-m"))).status, 200);
  assert.deepEqual(escritas().map((c) => [c.metodo, c.corpo]), [["POST", [{ tenant_id: "loja-m", from_path: "/velho", to_path: "/comprar/kit-exemplo" }]]]);
});
