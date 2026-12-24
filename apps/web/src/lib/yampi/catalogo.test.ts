import assert from "node:assert/strict";
import { test } from "node:test";

import { lerPaginaDoCatalogo, lerSkuDoItem } from "./catalogo";

// Formato da documentação da Yampi (Fractal: `{data: …}` nos incluídos). Tudo inventado.
const SKU = {
  id: 101, product_id: 11, sku: "COD-1", token: "ABC1234567", title: "Conjunto Exemplo - P",
  price_cost: 40, price_sale: 100, price_discount: 80, weight: 0.3, height: 5, width: 20, length: 30,
  quantity_managed: true, total_in_stock: 7, blocked_sale: false,
  purchase_url: "https://pagamento.loja-exemplo.com.br/r/ABC1234567",
  images: { data: [{ large: { url: "https://images.yampi.me/a-large.jpg" }, thumb: { url: "https://images.yampi.me/a-thumb.jpg" } }] },
};
const PRODUTO = {
  id: 11, name: "Conjunto Exemplo", active: true,
  categories: { data: [{ id: 1, name: "Conjuntos" }] },
  images: { data: [{ url: "https://images.yampi.me/p-large.jpg" }] },
  skus: { data: [SKU] },
};
const resposta = (data: unknown[], pagination?: object) => ({ data, meta: pagination ? { pagination } : {} });
const um = (p: unknown) => lerPaginaDoCatalogo(resposta([p], { total_pages: 1 }), 1);
const comSku = (s: object) => um({ ...PRODUTO, skus: { data: [{ ...SKU, ...s }] } });

test("lê o SKU completo", () => {
  const r = um(PRODUTO);
  assert.deepEqual(r.skus, [{
    skuId: 101, productId: 11, nome: "Conjunto Exemplo - P", nomeDoProduto: "Conjunto Exemplo", categoria: "Conjuntos",
    preco: 100, precoPromocional: 80, custo: 40, estoque: 7, peso: 0.3, altura: 5, largura: 20, comprimento: 30,
    fotos: [{ url: "https://images.yampi.me/a-large.jpg", alt: "Conjunto Exemplo - P" }],
    checkoutHost: "pagamento.loja-exemplo.com.br", checkoutToken: "ABC1234567", ativo: true,
  }]);
  assert.deepEqual([r.lidos, r.pulados, r.estranhos], [1, 0, []]);
});

test("aceita preço em texto, lista sem `data` e `images.url` solta; SKU sem foto usa a do produto", () => {
  const r = um({ ...PRODUTO, skus: [{ ...SKU, price_sale: "100.00", price_discount: "0", images: undefined }] });
  assert.equal(r.skus[0].preco, 100);
  assert.equal(r.skus[0].precoPromocional, null);
  assert.equal(r.skus[0].fotos[0].url, "https://images.yampi.me/p-large.jpg");
});

test("promoção só quando é menor que o preço", () => {
  assert.equal(comSku({ price_discount: 100 }).skus[0].precoPromocional, null);
  assert.equal(comSku({ price_discount: 130 }).skus[0].precoPromocional, null);
});

test("estoque: sem controle é null, venda bloqueada é 0, negativo é 0, campo ausente é null e fica anotado", () => {
  assert.equal(comSku({ quantity_managed: false, total_in_stock: 0 }).skus[0].estoque, null);
  assert.equal(comSku({ blocked_sale: true }).skus[0].estoque, 0);
  assert.equal(comSku({ total_in_stock: -3 }).skus[0].estoque, 0);
  const semCampo = comSku({ total_in_stock: undefined });
  assert.equal(semCampo.skus[0].estoque, null);
  assert.deepEqual(semCampo.estranhos, ["skus.total_in_stock"]);
});

test("loja que vende mesmo sem estoque: 0 não é acabou, e não há limite de quantidade", () => {
  for (const availability_soldout of [0, 5, "0"]) {
    assert.equal(comSku({ total_in_stock: 0, availability_soldout }).skus[0].estoque, null, String(availability_soldout));
    assert.equal(comSku({ total_in_stock: 3, availability_soldout }).skus[0].estoque, null, String(availability_soldout));
  }
  // -1 para de vender quando acaba; sem o campo, vale o estoque.
  for (const availability_soldout of [-1, "-1", null, undefined, "talvez"]) {
    assert.equal(comSku({ total_in_stock: 0, availability_soldout }).skus[0].estoque, 0, String(availability_soldout));
    assert.equal(comSku({ total_in_stock: 3, availability_soldout }).skus[0].estoque, 3, String(availability_soldout));
  }
  assert.equal(comSku({ blocked_sale: true, availability_soldout: 0 }).skus[0].estoque, 0);
});

test("campo em formato inesperado vira nulo, não derruba o produto e só o NOME é anotado", () => {
  const r = comSku({ price_cost: "quarenta", weight: {}, token: "a/b?x", purchase_url: "http://10.0.0.1/r/1" });
  const s = r.skus[0];
  assert.deepEqual([s.custo, s.peso, s.checkoutToken, s.checkoutHost], [null, null, null, null]);
  assert.deepEqual(r.estranhos, ["skus.price_cost", "skus.purchase_url", "skus.token", "skus.weight"]);
  assert.doesNotMatch(JSON.stringify(r.estranhos), /quarenta|10\.0/);
});

test("link de compra: só https, nome de máquina de verdade, sem usuário, porta ou IP", () => {
  for (const url of ["http://pag.exemplo.com/r/ABC1", "https://u:s@pag.exemplo.com/r/ABC1", "https://pag.exemplo.com:8443/r/ABC1",
    "https://127.0.0.1/r/ABC1", "https://localhost/r/ABC1", "javascript:alert(1)"]) {
    assert.equal(comSku({ purchase_url: url }).skus[0].checkoutHost, null, url);
  }
});

test("foto: só https; endereço torto fica de fora", () => {
  const r = comSku({ images: { data: [{ url: "http://x.com/a.jpg" }, { url: "javascript:x" }, { url: "https://images.yampi.me/ok.jpg" }] } });
  assert.deepEqual(r.skus[0].fotos.map((f) => f.url), ["https://images.yampi.me/ok.jpg"]);
});

test("some só o produto sem SKU, sem nome ou sem preço", () => {
  const r = lerPaginaDoCatalogo(resposta([
    PRODUTO,
    { ...PRODUTO, id: 12, skus: { data: [] } },
    { ...PRODUTO, id: 13, name: "", skus: { data: [{ ...SKU, id: 103 }] } },
    { ...PRODUTO, id: 14, skus: { data: [{ ...SKU, id: 104, price_sale: 0 }] } },
    { id: 15, name: "Sem SKUs" },
    "lixo",
  ]), 1);
  assert.deepEqual([r.lidos, r.pulados, r.skus.length], [6, 5, 1]);
  assert.ok(r.estranhos.includes("skus"));
});

test("produto ou SKU desativado na Yampi vem inativo", () => {
  assert.equal(um({ ...PRODUTO, active: false }).skus[0].ativo, false);
  assert.equal(comSku({ active: false }).skus[0].ativo, false);
});

test("última página: pela paginação; sem ela, pela página incompleta", () => {
  assert.equal(lerPaginaDoCatalogo(resposta([PRODUTO], { current_page: 1, total_pages: 3 }), 1).ultima, false);
  assert.equal(lerPaginaDoCatalogo(resposta([PRODUTO], { current_page: 3, total_pages: 3 }), 3).ultima, true);
  // Sem o total, página curta não é fim: o teto de `limit` da Yampi pode ser menor que o pedido.
  assert.equal(lerPaginaDoCatalogo(resposta([PRODUTO]), 1).ultima, false);
  assert.equal(lerPaginaDoCatalogo(resposta([]), 2).ultima, true);
});

test("resposta sem `data` em lista é erro (nunca é catálogo vazio)", () => {
  for (const r of [null, {}, { data: {} }, "x"]) assert.throws(() => lerPaginaDoCatalogo(r, 1), /formato/);
});

test("página vazia antes do fim anunciado é erro, não fim", () => {
  assert.throws(() => lerPaginaDoCatalogo(resposta([], { total_pages: 3 }), 2), /vazia/);
});

test("id grande da Yampi não some", () => {
  assert.equal(comSku({ id: 3_862_774_451 }).skus[0].skuId, 3_862_774_451);
});

test("nome cortado no teto não parte um caractere nem leva NUL (o banco recusaria o lote)", () => {
  const nome = comSku({ title: `\u0000${"a".repeat(199)}😀fim` }).skus[0].nome;
  assert.equal(nome.isWellFormed(), true);
  assert.doesNotMatch(nome, /\u0000/);
});

test("host do pagamento só vem de um link de compra que bate com o token", () => {
  for (const url of ["https://outro.exemplo.com/pagina", "https://pag.exemplo.com/r/OUTRO12345"]) {
    const r = comSku({ purchase_url: url });
    assert.equal(r.skus[0].checkoutHost, null, url);
    assert.ok(r.estranhos.includes("skus.purchase_url"));
  }
});

test("item do aviso de pedido: SKU e estoque de agora", () => {
  assert.deepEqual(lerSkuDoItem({ sku_id: 101, sku: { data: { ...SKU, total_in_stock: 2 } } }), { skuId: 101, estoque: 2 });
  assert.deepEqual(lerSkuDoItem({ sku_id: 101, sku: { data: { quantity_managed: false } } }), { skuId: 101, estoque: null });
  const vendeSem = { ...SKU, total_in_stock: 0, availability_soldout: 0 };
  assert.deepEqual(lerSkuDoItem({ sku_id: 101, sku: { data: vendeSem } }), { skuId: 101, estoque: null });
  // Sem o estoque no aviso, não se mexe no que está gravado.
  assert.equal(lerSkuDoItem({ sku_id: 101, sku: { data: { quantity_managed: true } } }), null);
  assert.equal(lerSkuDoItem({ sku: { data: {} } }), null);
  assert.equal(lerSkuDoItem(null), null);
});
