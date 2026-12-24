import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL } from "./caminhos";

/**
 * `POST /api/p/site/sacola` de verdade, com banco (Jornada, M9a). Duas lojas FIXAS próprias, com uma página "Grupo VIP" no
 * ar (nenhum modelo com sacola está no registro ainda) e produtos inventados. A gaveta está em `modelos-sacola.spec.ts`.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const PAGINA_A = `${BASE_URL}/s/e2e-sacola-a/vip`;
const CUSTO = 41.37;
const SKU = { normal: "990101", poucos: "990102", escondido: "990103", apagado: "990104", daOutra: "990201", inventado: "999999" };

test.use({ storageState: { cookies: [], origins: [] } });

let banco: SupabaseClient;
function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

type Produto = { sku: string; preco?: number; promo?: number; estoque?: number | null; ativo?: boolean; vitrine?: object };

async function semear(endereco: string, produtos: Produto[]): Promise<void> {
  const slug = `${endereco}-fixa`;
  const existente = ok(await banco.from("organizations").select("id").eq("slug", slug).limit(1));
  const loja: string = existente[0]?.id ?? randomUUID();
  if (!existente[0]) ok(await banco.from("organizations").insert({ id: loja, tenant_id: loja, name: "Loja Exemplo E2E", slug, status: "active" }).select("id"));
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  ok(await banco.from("site_settings").upsert({ tenant_id: loja, slug: endereco, brand: { nome: "Loja Exemplo" } }, { onConflict: "tenant_id" }).select("tenant_id"));
  const paginas = ok(await banco.from("site_pages").select("id, status, rev").eq("tenant_id", loja).eq("path", "/vip").limit(1));
  const pagina =
    paginas[0] ??
    ok(await banco.from("site_pages").insert({ tenant_id: loja, path: "/vip", name: "Grupo VIP", model: "grupo-vip", model_version: 1 }).select("id, status, rev").single());
  if (pagina.status !== "no_ar") ok(await banco.rpc("site_publish", { p_tenant: loja, p_page: pagina.id, p_rev: pagina.rev, p_por: null }));
  ok(
    await banco
      .from("store_products")
      .upsert(
        produtos.map((p) => ({
          tenant_id: loja, sku_id: Number(p.sku), product_id: Number(p.sku), name: `Produto ${p.sku}`, slug: `produto-${p.sku}`, price: p.preco ?? 50, promo_price: p.promo ?? null, cost: CUSTO,
          stock: p.estoque === undefined ? 10 : p.estoque, images: [], checkout_host: "pagar.loja-exemplo.com.br", checkout_token: `TOKE${p.sku}`, active: p.ativo ?? true, showcase: p.vitrine ?? {},
          synced_at: new Date().toISOString(),
        })),
        { onConflict: "tenant_id,sku_id" },
      )
      .select("sku_id"),
  );
}

test.beforeAll(async () => {
  if (!TEM_BANCO) return;
  banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
  await semear("e2e-sacola-a", [
    { sku: SKU.normal, preco: 80, promo: 59.9, estoque: null }, { sku: SKU.poucos, estoque: 2 },
    { sku: SKU.escondido, vitrine: { visivel: false } }, { sku: SKU.apagado, ativo: false },
  ]);
  await semear("e2e-sacola-b", [{ sku: SKU.daOutra }]);
});
test.beforeEach(() => test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)"));

const conferir = (page: Page, itens: object[], pagina = PAGINA_A) => page.request.post("/api/p/site/sacola", { data: { pagina, itens } });

test("preço, estoque e link saem da tabela da loja da página, sem custo", async ({ page }) => {
  const res = await conferir(page, [{ sku: SKU.normal, quantidade: 3 }, { sku: SKU.poucos, quantidade: 9 }]);
  const texto = await res.text();
  expect(res.status()).toBe(200);
  expect(res.headers()["cache-control"]).toContain("no-store");
  expect(texto).not.toMatch(/41[.,]37|cost|custo/i);
  const r = JSON.parse(texto);
  expect(r.itens.map((i: { situacao: string; quantidade: number; preco: number }) => [i.situacao, i.quantidade, i.preco])).toEqual([["ok", 3, 59.9], ["menos", 2, 50]]);
  expect(r.total).toBe(279.7);
  expect(new URL(r.pagamentos[0].url).pathname).toBe(`/r/TOKE${SKU.normal}:3,TOKE${SKU.poucos}:2`);
});

test("escondido, apagado, de outra loja e inventado: a mesma resposta", async ({ page }) => {
  const skus = [SKU.escondido, SKU.apagado, SKU.daOutra, SKU.inventado];
  const r = await (await conferir(page, skus.map((sku) => ({ sku, quantidade: 1 })))).json();
  expect(r).toEqual({ itens: skus.map((sku) => ({ sku, situacao: "saiu" })), pagamentos: [], total: 0 });
});

test("sem página publicada ou com preço no corpo: recusado", async ({ page }) => {
  const itens = [{ sku: SKU.normal, quantidade: 1 }];
  for (const caminho of ["/s/e2e-sacola-a/nada", "/s/nao-existe/x", "/painel"]) expect((await conferir(page, itens, BASE_URL + caminho)).status()).toBe(404);
  expect((await conferir(page, [{ ...itens[0], preco: 0.01 }])).status()).toBe(400);
  expect((await page.request.get("/api/p/site/sacola")).status()).toBe(405);
});
