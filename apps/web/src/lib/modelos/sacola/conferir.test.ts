import assert from "node:assert/strict";
import { test } from "node:test";

import type { ItemDoCarrinho } from "@/lib/stores/store-products";

import { conferirSacola, esquemaDoPedido, precoDeVenda } from "./conferir";
import { ITENS_MAX } from "./guardada";

const PAGINA = "https://www.girumo.com.br/s/loja-exemplo/loja";
const item = (o: Partial<ItemDoCarrinho> & { sku: string }): ItemDoCarrinho => ({
  nome: `Produto ${o.sku}`, foto: "https://fotos.exemplo.com/a.jpg", preco: 59.9, precoPromocional: null, estoque: 10,
  checkoutHost: "pagar.loja-exemplo.com.br", checkoutToken: `TOKEN00${o.sku}`, peso: 0.3, altura: 1, largura: 2, comprimento: 3, ...o,
});

test("preço, total e link saem da tabela, sem erro de centavo", () => {
  const r = conferirSacola([{ sku: "101", quantidade: 3 }, { sku: "102", quantidade: 1 }], [item({ sku: "101", preco: 0.1 }), item({ sku: "102", preco: 80, precoPromocional: 0.2 })], PAGINA);
  assert.deepEqual(r.itens[0], { sku: "101", situacao: "ok", quantidade: 3, nome: "Produto 101", foto: "https://fotos.exemplo.com/a.jpg", preco: 0.1, precoCheio: null });
  assert.deepEqual([r.itens[1].situacao, "preco" in r.itens[1] && [r.itens[1].preco, r.itens[1].precoCheio]], ["ok", [0.2, 80]]);
  assert.equal(r.total, 0.5);
  assert.deepEqual(r.pagamentos.map((p) => [p.skus, p.total]), [[["101", "102"], 0.5]]);
  assert.ok(r.pagamentos[0].url.startsWith("https://pagar.loja-exemplo.com.br/r/TOKEN00101:3,TOKEN00102:1?metadata[pagina]="));
});

test("estoque: null não limita, menos que o pedido desce, zero sai", () => {
  const r = conferirSacola(
    [{ sku: "101", quantidade: 99 }, { sku: "102", quantidade: 5 }, { sku: "103", quantidade: 1 }],
    [item({ sku: "101", estoque: null }), item({ sku: "102", estoque: 2 }), item({ sku: "103", estoque: 0 })], PAGINA,
  );
  assert.deepEqual(r.itens.map((i) => [i.situacao, "quantidade" in i ? i.quantidade : null]), [["ok", 99], ["menos", 2], ["acabou", null]]);
  assert.deepEqual(r.itens[2], { sku: "103", situacao: "acabou", nome: "Produto 103" });
  assert.ok(r.pagamentos[0].url.includes("/r/TOKEN00101:99,TOKEN00102:2?"));
});

test("fora da lista da loja, ou sem como pagar: a mesma resposta, sem nome", () => {
  const r = conferirSacola([{ sku: "1", quantidade: 1 }, { sku: "2", quantidade: 1 }, { sku: "3", quantidade: 1 }],
    [item({ sku: "2", checkoutHost: null }), item({ sku: "3", checkoutToken: "x/y" })], PAGINA);
  assert.deepEqual(r, { itens: ["1", "2", "3"].map((sku) => ({ sku, situacao: "saiu" })), pagamentos: [], total: 0 });
});

test("hosts de pagamento diferentes: um link para cada, na ordem da sacola", () => {
  const r = conferirSacola(["101", "102", "103"].map((sku) => ({ sku, quantidade: 1 })),
    [item({ sku: "101" }), item({ sku: "102", checkoutHost: "outro.loja-exemplo.com.br" }), item({ sku: "103" })], PAGINA);
  assert.deepEqual(r.pagamentos.map((p) => [new URL(p.url).host, p.skus, p.total]), [
    ["pagar.loja-exemplo.com.br", ["101", "103"], 119.8], ["outro.loja-exemplo.com.br", ["102"], 59.9],
  ]);
});

test("a resposta não leva custo, token solto, medida nem estoque", () => {
  const comCusto = { ...item({ sku: "101", estoque: 7654 }), custo: 12.34, cost: 12.34 };
  const texto = JSON.stringify(conferirSacola([{ sku: "101", quantidade: 1 }], [comCusto], PAGINA));
  for (const proibido of ["12.34", "7654", "custo", "peso", "estoque", "checkoutToken"]) assert.equal(texto.includes(proibido), false, proibido);
});

test("pedido: só página, SKU e quantidade; preço ou qualquer chave a mais é recusado", () => {
  const ok = { pagina: PAGINA, itens: [{ sku: "101", quantidade: 1 }] };
  assert.equal(esquemaDoPedido.safeParse(ok).success, true);
  for (const torto of [
    { ...ok, loja: "outra" }, { ...ok, itens: [{ sku: "101", quantidade: 1, preco: 0.01 }] }, { ...ok, itens: [] },
    { ...ok, itens: [{ sku: "101", quantidade: 100 }] }, { ...ok, itens: [{ sku: "101", quantidade: 0 }] }, { ...ok, itens: [{ sku: "1 or 1", quantidade: 1 }] },
    { ...ok, itens: [{ sku: "101", quantidade: 1 }, { sku: "101", quantidade: 1 }] }, { ...ok, itens: [{ sku: 101, quantidade: 1 }] },
    { ...ok, itens: Array.from({ length: ITENS_MAX + 1 }, (_, i) => ({ sku: String(i + 1), quantidade: 1 })) }, { itens: ok.itens }, null, [],
  ]) assert.equal(esquemaDoPedido.safeParse(torto).success, false, JSON.stringify(torto));
});

test("precoDeVenda: promoção só vale se for menor", () => {
  assert.equal(precoDeVenda({ preco: 100, precoPromocional: 80 }), 80);
  for (const p of [null, 0, 100, 120]) assert.equal(precoDeVenda({ preco: 100, precoPromocional: p }), 100);
});
