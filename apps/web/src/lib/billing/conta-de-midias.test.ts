import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { filtrar, type Linha } from "@/test/postgrest-filtrante";

import { assertUploadLimit } from "./entitlements";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const OUTRA = "aaaaaaaa-0000-4000-8000-000000000002";
const MB = 1024 * 1024;
let uploads: Linha[] = [];
/** Página de `uploads` que responde 500, contando de 1; 0 = nenhuma. */
let paginaQueCai = 0;
let paginas = 0;

/** PostgREST de mentira com o teto de 1.000 linhas do de verdade; plano de 3 MB. */
const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const responder = (status: number, dados: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(dados));
  if (url.pathname === "/rest/v1/subscriptions") {
    return responder(200, [{ status: "active", metadata: {}, current_period_end: null, plans: { limits: { uploads_mb: 3 } } }]);
  }
  paginas += 1;
  if (paginas === paginaQueCai) return responder(500, { message: "caiu" });
  return responder(200, filtrar(uploads, url));
});
before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
});
after(() => {
  servidor.closeAllConnections();
  servidor.close();
});
beforeEach(() => {
  [uploads, paginaQueCai, paginas] = [[], 0, 0];
});

const midias = (tenant_id: string, quantas: number, size: number): Linha[] =>
  Array.from({ length: quantas }, (_, i) => ({ id: `${tenant_id.slice(-1)}-${String(i).padStart(6, "0")}`, tenant_id, size }));
const estourou = (e: unknown) => e instanceof Response && e.status === 402;

test("a conta soma as mídias depois da milésima", async () => {
  // 2.500 de 1 KB: ~2,4 MB dos 3. Só as 1.000 primeiras dariam ~1 MB, e 1 MB a mais passaria.
  uploads = [...midias(LOJA, 2500, 1024), ...midias(OUTRA, 2500, MB)];
  await assertUploadLimit(LOJA, 0.5 * MB);
  await assert.rejects(assertUploadLimit(LOJA, MB), estourou);
});

test("no limite exato cabe; um byte a mais, não", async () => {
  // 2.000 é múltiplo do tamanho da página: a última página vem vazia.
  uploads = midias(LOJA, 2000, 1024);
  await assertUploadLimit(LOJA, 3 * MB - 2000 * 1024);
  await assert.rejects(assertUploadLimit(LOJA, 3 * MB - 2000 * 1024 + 1), estourou);
});

test("uma página que não responde nega com 500, em vez de contar a menos", async () => {
  uploads = midias(LOJA, 1500, 1);
  paginaQueCai = 2;
  await assert.rejects(assertUploadLimit(LOJA, 1), (e: unknown) => e instanceof Response && e.status === 500);
});
