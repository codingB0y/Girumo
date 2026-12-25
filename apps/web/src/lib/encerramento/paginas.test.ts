import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";

import { filtrar, type Linha } from "@/test/postgrest-filtrante";

// O Next lê este global uma vez, quando carrega: quem o importa entra por `import()`.
(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;

const LOJA = "11111111-1111-4111-8111-111111111111";
let paginas: Linha[] | null = [{ tenant_id: LOJA, slug: "promo" }, { tenant_id: LOJA, slug: "vip" }, { tenant_id: "outra", slug: "da-vizinha" }];
let m: typeof import("./paginas");

const servidor = createServer((req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.statusCode = paginas ? 200 : 500;
  res.end(JSON.stringify(paginas ? filtrar(paginas, new URL(req.url ?? "/", "http://falso")) : { message: "fora" }));
});
before(async () => {
  await new Promise<void>((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave";
  m = await import("./paginas");
});
after(() => void servidor.close());

test("as páginas públicas da loja saem do cache: as da bio, as do site e cada página antiga dela, e nenhuma da vizinha", async () => {
  const etiquetas = await m.paginasNoCache(LOJA);
  assert.deepEqual(etiquetas, [`bio-loja:${LOJA}`, `site-loja:${LOJA}`, "lp:promo", "lp:vip"]);

  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const pedido = { route: "/api", incrementalCache: {} } as unknown as WorkStore;
  workAsyncStorage.run(pedido, () => m.tirarDoCache(etiquetas));
  assert.deepEqual(pedido.pendingRevalidatedTags, etiquetas);

  paginas = null;
  await assert.rejects(m.paginasNoCache(LOJA), /landing_pages: fora/);
});

test("fora de um pedido do Next não há cache: registra e segue, porque a loja já saiu", (t) => {
  const erros = t.mock.method(console, "error", () => {});
  m.tirarDoCache(["lp:promo"]);
  assert.match(String(erros.mock.calls[0].arguments[0]), /cache das páginas/);
});
