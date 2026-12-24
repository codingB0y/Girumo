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
    [`GET ${REDIRECIONAMENTOS}`]: [{ from_path: "/a", to_path: "/b" }],
    [`POST ${REDIRECIONAMENTOS}`]: [],
  };
});

const pedir = (corpo?: unknown) =>
  new Request("http://girumo.test/api/dominio/enderecos-antigos", {
    method: corpo === undefined ? "GET" : "POST",
    headers: { authorization: "Bearer token-falso", "x-tenant-id": "loja-a", "content-type": "application/json" },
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

test("lista com erro não grava nada e diz a linha", async () => {
  for (const [lista, linha] of [["/ok, /vip\n/x, https://outra.com.br/", 2], ["/e, /d\n/d, /e", 1], ["/vip, /", 1]] as const) {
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
  assert.equal((await POST(pedir({ lista: "/x, /vip" }))).status, 403);
  papel = "owner";
  tabelas[`POST ${REDIRECIONAMENTOS}`] = () => ({ status: 400, corpo: { message: "redirecionamento_em_circulo" } });
  assert.equal((await POST(pedir({ lista: "/x, /vip" }))).status, 422);
  tabelas["GET /rest/v1/custom_domains"] = [];
  assert.equal((await POST(pedir({ lista: "/x, /vip" }))).status, 409);
  tabelas["GET /rest/v1/tenant_settings"] = [{ site_enabled: false }];
  assert.equal((await POST(pedir({ lista: "/x, /vip" }))).status, 404);
  assert.equal((await GET(pedir())).status, 404);
});
