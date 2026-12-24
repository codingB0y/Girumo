import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { LinhaDeProduto } from "@/lib/yampi/produtos";

import { gravarProdutos, lerProdutoPorSlug, lerVitrine, listarProdutosDoPainel, salvarVitrine } from "./store-products";

/** A atualização do catálogo contra o Supabase de teste, em duas lojas descartáveis. */

const LIGADO = Boolean(process.env.E2E_TENANT_ID);
const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const pular = EM_PRODUCAO ? "SUPABASE_URL é de produção" : LIGADO ? false : "E2E_TENANT_ID ausente";
const RUN = randomUUID().slice(0, 8);
const lojas = { a: randomUUID(), b: randomUUID() };

const lida = (sku_id: number, extra: Partial<LinhaDeProduto> = {}): LinhaDeProduto => ({
  tenant_id: "", sku_id, product_id: 11, name: `Conjunto Exemplo ${sku_id}`, slug: "conjunto-exemplo", category: "Conjuntos", price: 100,
  promo_price: null, cost: null, stock: 5, weight: null, height: null, width: null, length: null, images: [], checkout_host: null,
  checkout_token: null, active: true, synced_at: new Date().toISOString(), ...extra,
});
const noPainel = async (loja: string) =>
  new Map((await listarProdutosDoPainel(loja, { verCusto: false })).map((p) => [p.sku, { preco: p.preco, vitrine: p.vitrine }]));

before(async () => {
  if (pular) return;
  const { error } = await getSupabaseAdmin().from("organizations").insert(
    Object.entries(lojas).map(([qual, id]) => ({ id, tenant_id: id, name: "Loja Exemplo", slug: `produtos-${qual}-${RUN}`, status: "active" })),
  );
  if (error) throw new Error(error.message);
});
after(async () => {
  if (pular) return;
  const { error } = await getSupabaseAdmin().from("organizations").delete().in("id", Object.values(lojas));
  if (error) throw new Error(error.message);
});

test("tamanho novo de produto escondido nasce escondido, só na loja que o escondeu", { skip: pular }, async () => {
  const padrao = lerVitrine({});
  const arrumada = lerVitrine({ resumo: "Malha macia", ordem: 20, visivel: false });
  for (const loja of Object.values(lojas)) await gravarProdutos(loja, [lida(101)]);
  assert.equal(await salvarVitrine(lojas.a, "101", arrumada), true);

  // A Yampi acrescenta o 102, muda o preço do 101 e cria outro produto, tudo na mesma página do catálogo.
  const pagina = [lida(101, { price: 120 }), lida(102), lida(201, { product_id: 12, slug: "outro-produto" })];
  for (const loja of Object.values(lojas)) await gravarProdutos(loja, pagina);

  assert.deepEqual(await noPainel(lojas.a), new Map([
    ["101", { preco: 120, vitrine: arrumada }], ["102", { preco: 100, vitrine: arrumada }], ["201", { preco: 100, vitrine: padrao }],
  ]));
  assert.equal(await lerProdutoPorSlug(lojas.a, "conjunto-exemplo"), null);
  assert.deepEqual([...(await noPainel(lojas.b)).values()].map((p) => p.vitrine), [padrao, padrao, padrao]);
});
