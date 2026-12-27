import assert from "node:assert/strict";
import { test } from "node:test";

import type { ItemDoCarrinho } from "@/lib/stores/store-products";

import { modeloGrupoVip } from "../grupo-vip";
import { modeloProduto } from "../produto";
import { modeloDeTeste } from "../teste/modelo-de-teste";
import { ITENS_MAX } from "./guardada";
import { receberSacola, type DepsDaSacola } from "./rota";

const A = "tenant-a";
const B = "tenant-b";
const HOST = "www.girumo.com.br";
const PAGINA_A = `https://${HOST}/s/loja-a/loja`;
const CUSTO = 41.37;

const item = (sku: string, o: object = {}): ItemDoCarrinho => ({
  sku, nome: `Produto ${sku}`, foto: null, preco: 59.9, precoPromocional: null, estoque: 5, checkoutHost: "pagar.loja-exemplo.com.br",
  checkoutToken: `TOKEN00${sku}`, peso: null, altura: null, largura: null, comprimento: null, custo: CUSTO, ...o,
}) as ItemDoCarrinho;
const TABELA: Record<string, ItemDoCarrinho[]> = { [A]: [item("101")], [B]: [item("202")] };

function mundo(o: Partial<DepsDaSacola> = {}) {
  const lidas: string[] = [];
  const tetos: string[] = [];
  const deps: DepsDaSacola = {
    comBanco: () => true,
    lojaDoEndereco: async (e) => ({ "loja-a": A, "loja-b": B })[e] ?? null,
    donoDoHost: async (h, uso) => (h === (uso === "site" ? "loja-a.com.br" : "links.loja-a.com.br") ? A : null),
    ajustes: async (t) => ({ endereco: t === A ? "loja-a" : "loja-b", marca: {}, rastreio: { pixel: null, ga4: null } }),
    pagina: async (_t, c) => ({ id: "p", modelo: ({ "/produto": "produto", "/vip": "grupo-vip" })[c] ?? "loja", publicada: { conteudo: {}, escondidas: [], versaoDoModelo: 1 }, busca: {}, grupos: {} }),
    mapa: async () => ({ paginas: { "/loja": "no_ar", "/produto": "no_ar", "/vip": "no_ar", "/parada": "pausada" }, redirecionamentos: {}, modelos: {} }),
    modelo: (id) => id === "grupo-vip" ? { modelo: modeloGrupoVip } : ({ modelo: { ...modeloDeTeste, ...(id === "produto" ? { filhos: "produto" as const } : {}) } }),
    limitar: async (id) => { tetos.push(id); return false; },
    itens: async (t, skus) => { lidas.push(`${t}:${skus.join()}`); return TABELA[t].filter((i) => skus.includes(i.sku)); },
    ...o,
  };
  return { deps, lidas, tetos };
}

function pedido(corpo: unknown = {}, o: { host?: string; headers?: Record<string, string>; cru?: string } = {}): Request {
  const host = o.host ?? HOST;
  const inteiro = { pagina: PAGINA_A, itens: [{ sku: "101", quantidade: 2 }], ...(corpo as object) };
  return new Request(`https://${host}/api/p/site/sacola`, {
    method: "POST",
    headers: { host, origin: `https://${host}`, "content-type": "application/json", "x-forwarded-for": "203.0.113.7", ...o.headers },
    body: o.cru ?? JSON.stringify(inteiro),
  });
}

test("devolve preço e link da tabela, sem cache e sem custo", async () => {
  const m = mundo();
  const res = await receberSacola(pedido(), m.deps);
  const texto = await res.text();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(/41[.,]37|cost|custo/i.test(texto), false);
  const r = JSON.parse(texto);
  assert.equal(r.total, 119.8);
  assert.equal(r.pagamentos[0].url, `https://pagar.loja-exemplo.com.br/r/TOKEN00101:2?metadata[pagina]=${encodeURIComponent(PAGINA_A)}`);
});

test("a loja sai da página: SKU de outra loja e inventado respondem igual", async () => {
  const m = mundo();
  const r = await (await receberSacola(pedido({ itens: [{ sku: "202", quantidade: 1 }, { sku: "999", quantidade: 1 }] }), m.deps)).json();
  assert.deepEqual(r.itens, [{ sku: "202", situacao: "saiu" }, { sku: "999", situacao: "saiu" }]);
  assert.deepEqual(m.lidas, [`${A}:202,999`]);
});

test("no domínio de links a loja é a dona do host, e a página vai com ele", async () => {
  const host = "links.loja-a.com.br";
  const r = await (await receberSacola(pedido({ pagina: `https://${host}/s/loja` }, { host }), mundo().deps)).json();
  assert.ok(r.pagamentos[0].url.endsWith(encodeURIComponent(`https://${host}/s/loja`)));
  assert.equal((await receberSacola(pedido({ pagina: "https://links.outra.com.br/s/loja" }, { host: "links.outra.com.br" }), mundo().deps)).status, 404);
});

test("no domínio do site a página é o caminho inteiro, e /s não vale", async () => {
  const host = "loja-a.com.br";
  const r = await (await receberSacola(pedido({ pagina: `https://${host}/loja` }, { host }), mundo().deps)).json();
  assert.ok(r.pagamentos[0].url.endsWith(encodeURIComponent(`https://${host}/loja`)));
  assert.equal((await receberSacola(pedido({ pagina: `https://${host}/s/loja` }, { host }), mundo().deps)).status, 404);
});

test("página de produto (filho) vale; a busca do endereço não entra no link", async () => {
  const r = await (await receberSacola(pedido({ pagina: `https://${HOST}/s/loja-a/produto/kit-1?utm_source=x#y` }), mundo().deps)).json();
  assert.ok(r.pagamentos[0].url.endsWith(encodeURIComponent(`https://${HOST}/s/loja-a/produto/kit-1`)));
});

test("página de produto de verdade: o SKU dele tem preço, o de outra loja saiu", async () => {
  const m = mundo({ modelo: () => ({ modelo: modeloProduto }) });
  const corpo = { pagina: `https://${HOST}/s/loja-a/produto/kit-1`, itens: [{ sku: "101", quantidade: 1 }, { sku: "202", quantidade: 1 }] };
  const r = await (await receberSacola(pedido(corpo), m.deps)).json();
  assert.equal(r.total, 59.9);
  assert.deepEqual(r.itens.map((i: { sku: string; situacao: string }) => [i.sku, i.situacao]), [["101", "ok"], ["202", "saiu"]]);
  assert.deepEqual(m.lidas, [`${A}:101,202`]);
});

test("sem página publicada, ou numa que não vende: 404, sem ler produto nem gastar o teto da loja", async () => {
  const m = mundo();
  for (const pagina of [
    `https://${HOST}/s/nao-existe/x`, `https://${HOST}/s/loja-a/nada`, `https://${HOST}/s/loja-a/parada`, `https://${HOST}/s/loja-a/vip`, `https://${HOST}/s/loja-a/loja/filho`,
    `https://${HOST}/s/loja-a/Loja`, `https://${HOST}/s/loja-a/constructor`, `https://${HOST}/painel`, "https://outro.com/s/loja-a/loja", "javascript:1", "",
  ]) {
    const res = await receberSacola(pedido({ pagina }), m.deps);
    assert.deepEqual([res.status, await res.json()], [404, { error: "pagina" }], pagina);
  }
  const desligada = mundo({ ajustes: async () => null });
  assert.equal((await receberSacola(pedido(), desligada.deps)).status, 404);
  assert.deepEqual([...m.lidas, ...desligada.lidas], []);
  assert.equal(m.tetos.includes(`sacola:${A}`), false);
});

test("corpo com preço, chave de fora, itens demais, torto ou grande: recusado antes de qualquer leitura", async () => {
  const m = mundo();
  for (const corpo of [
    { itens: [{ sku: "101", quantidade: 1, preco: 0.01 }] }, { tenant: B }, { itens: [] }, { itens: [{ sku: "101", quantidade: 1000 }] },
    { itens: Array.from({ length: ITENS_MAX + 1 }, (_, i) => ({ sku: String(i + 1), quantidade: 1 })) },
  ]) assert.equal((await receberSacola(pedido(corpo), m.deps)).status, 400, JSON.stringify(corpo));
  assert.equal((await receberSacola(pedido({}, { cru: "{" }), m.deps)).status, 400);
  assert.equal((await receberSacola(pedido({}, { cru: `"${"x".repeat(5000)}"` }), m.deps)).status, 413);
  assert.equal((await receberSacola(pedido({}, { headers: { origin: "https://outro.com" } }), m.deps)).status, 403);
  assert.deepEqual([m.lidas, m.tetos], [[], []]);
});

test("teto por IP (geral e na loja) e por loja: 429, sem ler a tabela", async () => {
  for (const qual of ["sacola-ip-geral:", `sacola-ip:${A}:`, `sacola:${A}`]) {
    const m = mundo({ limitar: async (id) => id.startsWith(qual) });
    assert.equal((await receberSacola(pedido(), m.deps)).status, 429, qual);
    assert.deepEqual(m.lidas, []);
  }
});

test("o teto geral é por endereço: o de uma loja não gasta o de outra, e trocar a porta não abre um novo", async () => {
  const geral = async (host: string) => {
    const m = mundo();
    await receberSacola(pedido({ pagina: `https://${host}/loja` }, { host }), m.deps);
    return m.tetos[0];
  };
  const daLoja = await geral("loja-a.com.br");
  assert.match(daLoja, /^sacola-ip-geral:loja-a\.com\.br:/);
  assert.equal(await geral("loja-a.com.br:8443"), daLoja);
  assert.notEqual(await geral("outra.com.br"), daLoja);
});

test("banco fora: 503 sem detalhe, e nada do erro no log", async (t) => {
  const log = t.mock.method(console, "error", () => undefined);
  const res = await receberSacola(pedido(), mundo({ itens: async () => { throw new Error(`linha com custo ${CUSTO}`); } }).deps);
  assert.deepEqual([res.status, await res.json()], [503, { error: "indisponivel" }]);
  assert.equal(JSON.stringify(log.mock.calls.map((c) => c.arguments)).includes("41.37"), false);
  assert.equal((await receberSacola(pedido(), mundo({ comBanco: () => false }).deps)).status, 503);
});

test("no endereço mantido a sacola responde, e o pagamento leva o endereço que a visita vê", async () => {
  const mapa = (produto: "no_ar" | "pausada") => async () => ({
    paginas: { "/produto": produto }, redirecionamentos: {}, modelos: { "/produto": "produto" }, mantidos: { "/comprar/kit-exemplo": "/produto/kit-1" },
  });
  for (const [host, prefixo] of [[HOST, "/s/loja-a"], ["links.loja-a.com.br", "/s"], ["loja-a.com.br", ""]]) {
    const pagina = `https://${host}${prefixo}/comprar/kit-exemplo`;
    const r = await (await receberSacola(pedido({ pagina }, { host }), mundo({ mapa: mapa("no_ar") }).deps)).json();
    assert.ok(r.pagamentos[0].url.endsWith(encodeURIComponent(pagina)), pagina);
    assert.equal((await receberSacola(pedido({ pagina }, { host }), mundo({ mapa: mapa("pausada") }).deps)).status, 404);
  }
});
