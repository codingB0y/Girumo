import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { listarItensDoCarrinho } from "@/lib/stores/store-products";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { fonteDoSite } from "../leitura";
import { modeloDaSacola } from "../teste/modelo-da-sacola";
import { receberSacola, type DepsDaSacola } from "./rota";

/**
 * A rota da sacola contra o Supabase de teste, em duas lojas descartáveis: página, mapa e produtos de verdade. Trocados: o
 * cache (só existe dentro do Next), o teto e o modelo, porque nenhum com sacola está no registro ainda.
 */

const LIGADO = Boolean(process.env.E2E_TENANT_ID);
const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const pular = EM_PRODUCAO ? "SUPABASE_URL é de produção" : LIGADO ? false : "E2E_TENANT_ID ausente";
const RUN = randomUUID().slice(0, 8);
const HOST = "www.girumo.com.br";
const CUSTO = 41.37;
const lojas = { a: randomUUID(), b: randomUUID() };

type Linha = Record<string, unknown>;
async function inserir(tabela: string, linhas: Linha[]): Promise<void> {
  const { error } = await getSupabaseAdmin().from(tabela).insert(linhas);
  if (error) throw new Error(`${tabela}: ${error.message}`);
}

async function criar(qual: "a" | "b", produtos: Linha[]): Promise<void> {
  const id = lojas[qual];
  const db = getSupabaseAdmin();
  await inserir("organizations", [{ id, tenant_id: id, name: "Loja Exemplo", slug: `sacola-${qual}-${RUN}`, status: "active" }]);
  const ligada = await db.from("tenant_settings").upsert({ tenant_id: id, site_enabled: true }, { onConflict: "tenant_id" });
  if (ligada.error) throw new Error(ligada.error.message);
  await inserir("site_settings", [{ tenant_id: id, slug: `sacola-${qual}-${RUN}`, brand: { nome: "Loja Exemplo" } }]);
  const pagina = randomUUID();
  await inserir("site_pages", [{ id: pagina, tenant_id: id, path: "/loja", name: "Loja", model: "loja", model_version: 1 }]);
  const { data } = await db.from("site_pages").select("rev").eq("tenant_id", id).eq("id", pagina).single();
  const publicada = await db.rpc("site_publish", { p_tenant: id, p_page: pagina, p_rev: data?.rev, p_por: null });
  if (publicada.error) throw new Error(publicada.error.message);
  await inserir("store_products", produtos.map((p) => ({
    tenant_id: id, product_id: p.sku_id, name: `Produto ${p.sku_id}`, slug: `produto-${p.sku_id}`, price: 50, promo_price: null, cost: CUSTO, stock: 10,
    checkout_host: "pagar.loja-exemplo.com.br", checkout_token: `TOKEN00${p.sku_id}`, active: true, showcase: {}, ...p,
  })));
}

const deps: DepsDaSacola = {
  comBanco: () => true,
  lojaDoEndereco: fonteDoSite.lojaDoEndereco,
  donoDoHost: async () => null,
  ajustes: fonteDoSite.ajustes,
  pagina: async (t, c) => {
    const p = await fonteDoSite.pagina(t, c);
    return p && { ...p, grupos: {} };
  },
  mapa: fonteDoSite.mapa,
  modelo: (id) => (id === "loja" ? { modelo: modeloDaSacola } : null),
  limitar: async () => false,
  itens: listarItensDoCarrinho,
};

const conferir = (itens: Linha[], caminho = "/loja") =>
  receberSacola(
    new Request(`https://${HOST}/api/p/site/sacola`, {
      method: "POST",
      headers: { host: HOST, origin: `https://${HOST}`, "content-type": "application/json" },
      body: JSON.stringify({ pagina: `https://${HOST}/s/sacola-a-${RUN}${caminho}`, itens }),
    }),
    deps,
  );

before(async () => {
  if (pular) return;
  await criar("a", [
    { sku_id: 101, price: 80, promo_price: 59.9, stock: null }, { sku_id: 102, stock: 2 }, { sku_id: 103, showcase: { visivel: false } }, { sku_id: 104, active: false },
  ]);
  await criar("b", [{ sku_id: 201 }]);
});
after(async () => {
  if (pular) return;
  const { error } = await getSupabaseAdmin().from("organizations").delete().in("id", Object.values(lojas));
  if (error) throw new Error(error.message);
});

test("preço, estoque e link saem da tabela da loja da página, sem custo", { skip: pular }, async () => {
  const res = await conferir([{ sku: "101", quantidade: 3 }, { sku: "102", quantidade: 9 }]);
  const texto = await res.text();
  assert.equal(res.status, 200, texto);
  assert.doesNotMatch(texto, /41[.,]37|cost"|custo/i);
  const r = JSON.parse(texto);
  assert.deepEqual(r.itens.map((i: Linha) => [i.situacao, i.quantidade, i.preco]), [["ok", 3, 59.9], ["menos", 2, 50]]);
  assert.equal(r.total, 279.7);
  assert.equal(new URL(r.pagamentos[0].url).pathname, "/r/TOKEN00101:3,TOKEN00102:2");
});

test("escondido, apagado, de outra loja e inventado: a mesma resposta", { skip: pular }, async () => {
  const skus = ["103", "104", "201", "999"];
  assert.deepEqual(await (await conferir(skus.map((sku) => ({ sku, quantidade: 1 })))).json(), { itens: skus.map((sku) => ({ sku, situacao: "saiu" })), pagamentos: [], total: 0 });
});

test("caminho sem página publicada: 404", { skip: pular }, async () => {
  assert.equal((await conferir([{ sku: "101", quantidade: 1 }], "/nada")).status, 404);
});
