// apps/web/src/lib/stores/tenant-settings-site.test.ts
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import type * as Store from "./tenant-settings";

/** PostgREST falso: a query é a de produção, só a rede é trocada. */

type Pedido = { metodo: string; url: URL; prefer: string; corpo: unknown };
const pedidos: Pedido[] = [];
let status = 200;
let linhas: unknown[] = [];

const postgrest = createServer((req, res) => {
  const partes: Buffer[] = [];
  req.on("data", (p: Buffer) => partes.push(p));
  req.on("end", () => {
    const texto = Buffer.concat(partes).toString();
    pedidos.push({
      metodo: req.method ?? "",
      url: new URL(req.url ?? "/", "http://postgrest.falso"),
      prefer: String(req.headers.prefer ?? ""),
      corpo: texto ? JSON.parse(texto) : undefined,
    });
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    if (status >= 400) res.end(JSON.stringify({ message: "banco fora" }));
    else res.end(req.method === "GET" ? JSON.stringify(linhas) : undefined);
  });
});

let store: typeof Store;

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  store = await import("./tenant-settings");
});

after(() => {
  postgrest.close();
});

beforeEach(() => {
  pedidos.length = 0;
  status = 200;
  linhas = [];
});

test("getSiteEnabled lê a coluna da loja", async () => {
  linhas = [{ site_enabled: true }];
  assert.equal(await store.getSiteEnabled("loja-a"), true);
  const [p] = pedidos;
  assert.equal(p.url.pathname, "/rest/v1/tenant_settings");
  assert.equal(p.url.searchParams.get("select"), "site_enabled");
  assert.equal(p.url.searchParams.get("tenant_id"), "eq.loja-a");
});

test("getSiteEnabled: sem linha ou com false, desligado", async () => {
  assert.equal(await store.getSiteEnabled("loja-a"), false);
  linhas = [{ site_enabled: false }];
  assert.equal(await store.getSiteEnabled("loja-a"), false);
});

test("setSiteEnabled faz upsert por tenant_id (a linha pode não existir)", async () => {
  status = 201;
  await store.setSiteEnabled("loja-a", true);
  const [p] = pedidos;
  assert.equal(p.metodo, "POST");
  assert.equal(p.url.pathname, "/rest/v1/tenant_settings");
  assert.equal(p.url.searchParams.get("on_conflict"), "tenant_id");
  assert.match(p.prefer, /resolution=merge-duplicates/);
  const corpo = p.corpo as Record<string, unknown>;
  assert.deepEqual(Object.keys(corpo).sort(), ["site_enabled", "tenant_id", "updated_at"]);
  assert.equal(corpo.site_enabled, true);
});

test("loja nova nasce com as páginas ligadas, e o banco fora do ar não impede o cadastro", async (t) => {
  status = 201;
  await store.liberarPaginasDaLojaNova("loja-nova");
  assert.equal((pedidos[0].corpo as Record<string, unknown>).site_enabled, true);
  assert.equal((pedidos[0].corpo as Record<string, unknown>).tenant_id, "loja-nova");

  const avisos = t.mock.method(console, "error", () => {});
  status = 500;
  await store.liberarPaginasDaLojaNova("loja-nova");
  assert.equal(avisos.mock.callCount(), 1);
});

test("loja nova nasce no tamanho P: um upsert só, com a lista vazia; a liberação do admin não toca nela", async () => {
  status = 201;
  await store.liberarPaginasDaLojaNova("loja-nova");
  assert.equal(pedidos.length, 1);
  const corpo = pedidos[0].corpo as Record<string, unknown>;
  assert.deepEqual(Object.keys(corpo).sort(), ["plan_features", "site_enabled", "tenant_id", "updated_at"]);
  assert.deepEqual(corpo.plan_features, []);
  assert.equal(pedidos[0].url.searchParams.get("on_conflict"), "tenant_id");
});

test("nas portas que criam loja, nenhum plano é aplicado antes da lista vazia (ela apagaria o pago)", () => {
  for (const porta of ["auth/signup", "auth/oauth-complete", "admin/tenants/create"]) {
    const fonte = readFileSync(`src/app/api/${porta}/route.ts`, "utf8");
    const onde = fonte.indexOf("await liberarPaginasDaLojaNova(");
    assert.ok(onde > 0, porta);
    assert.doesNotMatch(fonte.slice(0, onde), /applyPlan(ById)?\(/, porta);
  }
  // A porta do admin aplica o plano escolhido: tem de ser depois.
  const admin = readFileSync("src/app/api/admin/tenants/create/route.ts", "utf8");
  assert.ok(admin.indexOf("await applyPlanById(") > admin.indexOf("await liberarPaginasDaLojaNova("));
});

test("loja nova: a primeira gravação falhou, tenta de novo (sem a lista ela nasceria com tudo aberto)", async (t) => {
  const avisos = t.mock.method(console, "error", () => {});
  status = 500;
  await store.liberarPaginasDaLojaNova("loja-nova");
  assert.equal(pedidos.length, 2);
  assert.equal(avisos.mock.callCount(), 1);
});

test("toda rota que cria loja liga as páginas prontas", () => {
  const criam = readdirSync("src/app/api", { recursive: true, encoding: "utf8" })
    // As sementes de teste escolhem o que ligar.
    .filter((f) => /[\\/]route\.ts$/.test(f) && !/[\\/]seed[\\/]/.test(f))
    .map((arquivo) => ({ arquivo, fonte: readFileSync(`src/app/api/${arquivo}`, "utf8") }))
    .filter(({ fonte }) => /from\("organizations"\)\s*\.insert\(/.test(fonte));
  assert.ok(criam.length >= 3, "o padrão deixou de achar as rotas que criam loja");
  for (const { arquivo, fonte } of criam) assert.match(fonte, /^\s*await liberarPaginasDaLojaNova\(/m, arquivo);
});

test("erro do banco rejeita com a mensagem", async () => {
  status = 500;
  await assert.rejects(store.getSiteEnabled("loja-a"), /banco fora/);
  await assert.rejects(store.setSiteEnabled("loja-a", false), /banco fora/);
});
