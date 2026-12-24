import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET } from "./route";

/** Se a Jornada está ligada para a loja da sessão, com um PostgREST de mentira e duas lojas. */

const chamadas: Chamada[] = [];
let papel = "owner";

const LIGADAS = new Set(["loja-a", "loja-c"]);
const COM_VISITA = new Set(["loja-a"]);
const lojaDe = (c: Chamada) => c.url.searchParams.get("tenant_id")?.replace(/^eq\./, "") ?? "";

const tabelas: Record<string, Resposta> = {
  "GET /rest/v1/tenant_settings": (c: Chamada) => ({
    status: 200,
    corpo: LIGADAS.has(lojaDe(c)) ? [{ journey_enabled: true }] : [],
  }),
  "GET /rest/v1/journey_visits": (c: Chamada) => ({ status: 200, corpo: COM_VISITA.has(lojaDe(c)) ? [{ id: "v-1" }] : [] }),
};

const { doBanco, escritas } = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
});

const pedir = (loja: string) =>
  GET(new Request("http://girumo.test/api/jornada/status", { headers: { authorization: "Bearer token-falso", "x-tenant-id": loja } }));

test("loja ligada com visita medida", async () => {
  const r = await pedir("loja-a");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { enabled: true, temVisita: true });
  assert.equal(escritas().length, 0);
});

test("loja ligada sem visita medida não enxerga a visita da outra", async () => {
  assert.deepEqual(await (await pedir("loja-c")).json(), { enabled: true, temVisita: false });
  const visitas = doBanco().filter((c) => c.url.pathname.endsWith("/journey_visits"));
  assert.equal(visitas.length, 1);
  assert.equal(lojaDe(visitas[0]), "loja-c");
  assert.equal(visitas[0].url.searchParams.get("origin"), "in.(etiqueta,servidor)");
  assert.equal(visitas[0].url.searchParams.get("limit"), "1");
});

test("loja desligada: só a flag, nenhuma consulta às visitas", async () => {
  assert.deepEqual(await (await pedir("loja-b")).json(), { enabled: false });
  assert.equal(doBanco().length, 1);
});

test("operador pode perguntar", async () => {
  papel = "operator";
  assert.equal((await pedir("loja-a")).status, 200);
});

test("vendedora recebe o 403 do mapa", async () => {
  papel = "seller";
  const r = await pedir("loja-a");
  assert.equal(r.status, 403);
  assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
});
