import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

import { lerProdutoDoBrinde } from "./store-products";

/** O cliente real do Supabase contra um PostgREST de mentira (mesmo molde de site-captures.test.ts). */

const FOTO = "11111111-2222-4333-8444-555555555555";
const linha = (sku: number, o: Record<string, unknown> = {}) => ({
  sku_id: sku, product_id: 7, name: `MEIA EXEMPLO - ${sku}`, stock: null, synced_at: "2026-12-01T00:00:00Z", active: true,
  images: [{ url: `https://images.yampi.me/exemplo/${sku}.jpg`, alt: "" }], showcase: {}, ...o,
});
let linhas: ReturnType<typeof linha>[] = [];

const postgrest = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://postgrest.falso");
  const um = /^eq\.(\d+)$/.exec(url.searchParams.get("sku_id") ?? "")?.[1];
  const soAtivos = url.searchParams.get("active") === "eq.true";
  const corpo = url.pathname.endsWith("/store_product_sync")
    ? []
    : linhas.filter((l) => (!um || l.sku_id === Number(um)) && (!soAtivos || l.active !== false));
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(corpo));
});

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  const { port } = postgrest.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => { postgrest.close(); });

test("sem nome nem foto da loja, o brinde usa os da Yampi", async () => {
  linhas = [linha(10)];
  assert.deepEqual(await lerProdutoDoBrinde("t", "product", 7), {
    sku: "10", nome: "MEIA EXEMPLO - 10", foto: "https://images.yampi.me/exemplo/10.jpg",
  });
});

test("o nome e a primeira foto da loja entram no lugar, mesmo com o produto escondido", async () => {
  linhas = [linha(10, { showcase: { nome: "Meia Lua", fotos: [FOTO], visivel: false } }), linha(11)];
  assert.deepEqual(await lerProdutoDoBrinde("t", "product", 7), { sku: "10", nome: "Meia Lua", foto: `/api/p/media/${FOTO}` });
});

test("nome e foto escritos em um irmão valem para o produto", async () => {
  linhas = [linha(10), linha(11, { showcase: { nome: "Meia Lua", fotos: [FOTO] } })];
  assert.deepEqual(await lerProdutoDoBrinde("t", "product", 7), { sku: "10", nome: "Meia Lua", foto: `/api/p/media/${FOTO}` });
});

test("brinde de uma variação: o nome próprio leva a variação", async () => {
  linhas = [linha(10, { name: "MEIA EXEMPLO - P", showcase: { nome: "Meia Lua" } }), linha(11, { name: "MEIA EXEMPLO - M" })];
  assert.equal((await lerProdutoDoBrinde("t", "sku", 10))?.nome, "Meia Lua · P");
});

test("brinde desativado na Yampi não perde a variação", async () => {
  linhas = [
    linha(10, { name: "MEIA EXEMPLO - P", showcase: { nome: "Meia Lua" }, active: false }),
    linha(11, { name: "MEIA EXEMPLO - M", active: false }),
  ];
  assert.equal((await lerProdutoDoBrinde("t", "sku", 10))?.nome, "Meia Lua · P");
});
