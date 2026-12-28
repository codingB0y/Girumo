import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";

import { nomesDosAnuncios } from "./jornada-nomes-dos-anuncios";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const numero = (n: number) => `12021${String(n).padStart(13, "0")}`;

let status = 200;
const pedidos: URLSearchParams[] = [];
/** Devolve um nome por número pedido; o 2 veio sem nome e o 3, só com espaço. */
const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  pedidos.push(url.searchParams);
  const ids = (url.searchParams.get("external_id") ?? "").slice(4, -1).split(",");
  const linhas = ids.map((id) => ({ external_id: id, name: id === numero(2) ? null : id === numero(3) ? "  " : ` Nome ${Number(id.slice(5))} ` }));
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(status === 200 ? linhas : { message: "fora do ar" }));
});
before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
});
after(() => servidor.close());
beforeEach(() => {
  status = 200;
  pedidos.length = 0;
});

test("nomes de conjunto e de anúncio, só da loja; sem nome na conta, fica de fora", async () => {
  assert.deepEqual([...(await nomesDosAnuncios(LOJA, [numero(1), numero(2), numero(3)]))], [[numero(1), "Nome 1"]]);
  assert.deepEqual(pedidos.map((p) => [p.get("tenant_id"), p.get("kind"), p.get("external_id")]), [
    [`eq.${LOJA}`, "in.(conjunto,anuncio)", `in.(${numero(1)},${numero(2)},${numero(3)})`],
  ]);
});

test("loja com muitos conjuntos: pergunta em lotes de 200 e junta tudo", async () => {
  const muitos = Array.from({ length: 401 }, (_, i) => numero(10 + i));
  const nomes = await nomesDosAnuncios(LOJA, muitos);
  assert.equal(nomes.size, 401);
  assert.equal(nomes.get(numero(410)), "Nome 410");
  assert.deepEqual(pedidos.map((p) => p.get("external_id")!.split(",").length).sort((a, b) => a - b), [1, 200, 200]);
});

test("sem número, nada é perguntado; e a falha vira lista vazia, com o motivo no log", async (t) => {
  assert.equal((await nomesDosAnuncios(LOJA, [])).size, 0);
  assert.equal(pedidos.length, 0);

  status = 400;
  const log = mock.method(console, "error", () => {});
  t.after(() => log.mock.restore());
  assert.equal((await nomesDosAnuncios(LOJA, [numero(1)])).size, 0);
  assert.match(String(log.mock.calls[0]?.arguments[0]), /jornada-nomes-dos-anuncios.*fora do ar/);
});
