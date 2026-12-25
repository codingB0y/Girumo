import assert from "node:assert/strict";
import { test } from "node:test";

import { rotulosDasVariacoes } from "@/lib/produtos/tela";

import { imagemDoProduto } from "../partes";
import type { ProdutoNaPagina, Vitrine } from "../tipos";
import { agruparPorProduto, enderecoDaFoto, fotosDaPagina, nomeDoSku } from "./produtos";

const VITRINE: Vitrine = { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] };
const ID = "dGVuYW50L2ZvdG8uanBn";
const sku = (s: string, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku: s, produto: "p", nome: `CONJUNTO EXEMPLO LONGO - ${s}`, slug: "conjunto-exemplo", preco: 10, precoPromocional: null,
  temEstoque: true, fotos: [{ url: "https://loja-exemplo.com.br/a.jpg", alt: "CONJUNTO EXEMPLO LONGO" }], categoria: null, vitrine: VITRINE, ...o,
});

test("o cartão usa o nome próprio e guarda o da Yampi; sem ele, tudo como antes", () => {
  const proprio = { ...VITRINE, nome: "Conjunto Lua" };
  const [c] = agruparPorProduto([sku("P", { vitrine: proprio }), sku("M", { vitrine: proprio })]);
  assert.equal(c.nome, "Conjunto Lua");
  assert.equal(c.nomeDaYampi, "CONJUNTO EXEMPLO LONGO");
  const [sem] = agruparPorProduto([sku("P"), sku("M")]);
  assert.equal(sem.nome, "CONJUNTO EXEMPLO LONGO");
});

test("um SKU sozinho: o nome próprio leva a variação quando o produto tem mais de uma", () => {
  assert.equal(nomeDoSku(sku("P")), "CONJUNTO EXEMPLO LONGO - P");
  const vitrine = { ...VITRINE, nome: "Conjunto Lua" };
  assert.equal(nomeDoSku(sku("P", { vitrine })), "Conjunto Lua");
  assert.equal(nomeDoSku(sku("P", { vitrine, variacao: "P" })), "Conjunto Lua · P");
});

test("fotos próprias entram no lugar das da Yampi; com nome próprio o texto da Yampi não sobra no alt", () => {
  const yampi = [{ url: "https://loja-exemplo.com.br/a.jpg", alt: "CONJUNTO" }];
  assert.deepEqual(fotosDaPagina(VITRINE, yampi), yampi);
  assert.deepEqual(fotosDaPagina({ ...VITRINE, fotos: [ID] }, yampi), [{ url: `/api/p/media/${ID}`, alt: "" }]);
  assert.deepEqual(fotosDaPagina({ ...VITRINE, nome: "Lua" }, yampi), [{ url: yampi[0].url, alt: "" }]);
  const descricaoDasFotos = { [ID]: "Conjunto azul, de frente" };
  assert.deepEqual(fotosDaPagina({ ...VITRINE, fotos: [ID, "constructor"], descricaoDasFotos }, yampi).map((f) => f.alt), ["Conjunto azul, de frente", ""]);
});

test("o cartão com fotos próprias não mistura as da Yampi de um irmão sem elas", () => {
  const vitrine = { ...VITRINE, fotos: [ID] };
  const [c] = agruparPorProduto([sku("P"), sku("M", { vitrine, fotos: fotosDaPagina(vitrine, []) })]);
  assert.deepEqual(c.fotos.map((f) => f.url), [`/api/p/media/${ID}`]);
});

test("a mídia da loja passa pelo otimizador; outro endereço relativo não entra", () => {
  const o = { carregamento: "lazy" as const };
  assert.match(imagemDoProduto({ url: `/api/p/media/${ID}`, alt: "x" }, o), /src="\/_next\/image\?url=%2Fapi%2Fp%2Fmedia%2F/);
  for (const url of ["/api/p/media/../../x", "/api/media/abc", "//evil.example/a.jpg", "/api/p/media/a?b=1"]) {
    assert.equal(imagemDoProduto({ url, alt: "x" }, o), "", url);
  }
});

test("dado estruturado e compartilhamento: endereço absoluto, também da foto própria", () => {
  assert.equal(enderecoDaFoto("https://loja-exemplo.com.br/a.jpg"), "https://loja-exemplo.com.br/a.jpg");
  assert.match(enderecoDaFoto(`/api/p/media/${ID}`)!, /^https?:\/\/[^/]+\/_next\/image\?url=%2Fapi%2Fp%2Fmedia%2F.+&w=1200/);
  assert.equal(enderecoDaFoto("javascript:alert(1)"), null);
  // Na página da loja, o host é o dela.
  assert.match(enderecoDaFoto(`/api/p/media/${ID}`, "https://loja-exemplo.com.br/produto/kit")!, /^https:\/\/loja-exemplo\.com\.br\/_next\/image\?/);
  assert.equal(enderecoDaFoto("https://fotos.test/a.jpg", "https://loja-exemplo.com.br/"), "https://fotos.test/a.jpg");
});

test("um tamanho só na página: o cartão com nome próprio diz qual é", () => {
  const vitrine = { ...VITRINE, nome: "Conjunto Lua" };
  assert.equal(agruparPorProduto([sku("M", { vitrine, variacao: "M" })])[0].nome, "Conjunto Lua · M");
});

test("o que vai ao lado do nome próprio nunca é o título comprido", () => {
  const de = (...nomes: string[]) => [...rotulosDasVariacoes(nomes.map((nome, i) => ({ sku: String(i + 1), produto: "p", nome }))).values()];
  assert.deepEqual(de("CONJUNTO LONGO - P", "CONJUNTO LONGO - M"), ["P", "M"]);
  assert.deepEqual(de("CONJUNTO LONGO", "CONJUNTO LONGO"), ["Opção 1", "Opção 2"]);
  assert.deepEqual(de("CONJUNTO LONGO", "CONJUNTO LONGO - M"), ["Opção 1", "M"]);
});
