import assert from "node:assert/strict";
import { test } from "node:test";

import * as concluir from "./concluir/route";
import * as passo from "./passo/route";
import * as sessao from "./sessao/route";

// As três rotas são cascas: o que se prova aqui é que cada arquivo chama a função certa, sem banco.
// Cada corpo abaixo só é válido na rota dele, e a resposta sai antes de qualquer leitura:
// campo-isca (sessao), sessão de teste (passo) e teste sem token (concluir).

function pedido(rota: string, corpo: unknown, origem = "https://app.exemplo.test"): Request {
  return new Request(`https://app.exemplo.test/api/chat/${rota}`, {
    method: "POST",
    headers: { host: "app.exemplo.test", origin: origem, "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
}

const VISITA = {
  pagina: null,
  entrada: null,
  referrer: null,
  utm: { source: null, medium: null, campaign: null, content: null, term: null },
  fbclid: null,
  gclid: null,
  fbc: null,
  fbp: null,
};
const ISCA = { chat: "gw_abcdefgh12345678", token: "qualquer", escolhas: {}, campos: [], origem: VISITA, hp: "preenchido por robô" };
const PASSO_DE_TESTE = { sessao: "teste", escolhas: {}, campos: [] };
const CONCLUIR_DE_TESTE = { sessao: "teste", escolhas: {}, campos: {} };

test("as três rotas do chat são POST em Node, dinâmicas, e mais nada", () => {
  for (const rota of [sessao, passo, concluir]) {
    assert.deepEqual(Object.keys(rota).sort(), ["POST", "dynamic", "runtime"]);
    assert.equal(rota.runtime, "nodejs");
    assert.equal(rota.dynamic, "force-dynamic");
  }
});

test("POST /api/chat/sessao chama abrir", async () => {
  const r = await sessao.POST(pedido("sessao", ISCA));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const corpo = (await r.json()) as Record<string, string>;
  assert.equal(corpo.estado, "aberta");
  assert.match(corpo.sessao, /^[0-9a-f-]{36}$/);
  for (const outro of [PASSO_DE_TESTE, CONCLUIR_DE_TESTE]) assert.equal((await sessao.POST(pedido("sessao", outro))).status, 400);
});

test("POST /api/chat/passo chama passo", async () => {
  const r = await passo.POST(pedido("passo", PASSO_DE_TESTE));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { estado: "aberta" });
  for (const outro of [ISCA, CONCLUIR_DE_TESTE]) assert.equal((await passo.POST(pedido("passo", outro))).status, 400);
});

test("POST /api/chat/concluir chama concluir", async () => {
  const r = await concluir.POST(pedido("concluir", CONCLUIR_DE_TESTE));
  assert.equal(r.status, 401);
  assert.deepEqual(await r.json(), { error: "token" });
  for (const outro of [ISCA, PASSO_DE_TESTE]) assert.equal((await concluir.POST(pedido("concluir", outro))).status, 400);
});

test("as três recusam pedido de outra origem", async () => {
  const deFora = "https://loja-exemplo.com.br";
  for (const [nome, rota, corpo] of [
    ["sessao", sessao, ISCA],
    ["passo", passo, PASSO_DE_TESTE],
    ["concluir", concluir, CONCLUIR_DE_TESTE],
  ] as const) {
    const r = await rota.POST(pedido(nome, corpo, deFora));
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { error: "origem" });
  }
});
