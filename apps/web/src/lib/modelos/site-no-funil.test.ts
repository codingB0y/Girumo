import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { registrarSiteNoFunil } from "./site-no-funil";

/** O domínio do site ativou: que páginas entram no funil com ele. PostgREST de mentira; dados inventados. */

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const HOST = "loja-exemplo.com.br";
const gravadas: string[] = [];

const pagina = (path: string, model: string, status = "no_ar") => ({ id: path, path, name: "Página", model, status, seo: {} });
const PAGINAS = [pagina("/comprar", "loja"), pagina("/vip", "grupo-vip"), pagina("/parada", "grupo-vip", "pausada")];

const postgrest = createServer((req, res) => {
  let bruto = "";
  req.on("data", (p: Buffer) => (bruto += p));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://postgrest.falso");
    if (req.method === "POST") {
      const linhas = [JSON.parse(bruto)].flat() as { tenant_id: string; host: string; path: string }[];
      gravadas.push(...linhas.map((l) => `${l.tenant_id} ${l.host}${l.path}`));
    }
    const doDono = url.pathname.endsWith("/site_pages") && url.searchParams.get("tenant_id") === `eq.${LOJA}`;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(req.method === "GET" && doDono ? PAGINAS : []));
  });
});

before(async () => {
  await new Promise<void>((ok) => postgrest.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => postgrest.close());
beforeEach(() => {
  gravadas.length = 0;
});

const registrar = async (frente: string[] | null) => {
  gravadas.length = 0;
  await registrarSiteNoFunil(LOJA, HOST, frente);
  return gravadas.sort();
};
const da = (...caminhos: string[]) => caminhos.map((c) => `${LOJA} ${HOST}${c}`);

test("sem site na frente, entram as páginas no ar", async () => {
  assert.deepEqual(await registrar(null), da("/comprar", "/vip"));
});

test("com o site da loja na frente, só as que ele busca; sem nada escolhido, nenhuma", async () => {
  assert.deepEqual(await registrar(["/comprar", "/comprar/*", "/parada"]), da("/comprar"));
  assert.deepEqual(await registrar(["/*"]), da("/comprar", "/vip"));
  assert.deepEqual(await registrar([]), []);
});
