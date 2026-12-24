import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import { problemasDoHtml, problemasDoModelo } from "../teste/conferir";
import { modeloDaSacola } from "../teste/modelo-da-sacola";
import type { ModoDaPagina, ProdutoNaPagina, VendaDaPagina } from "../tipos";
import { lerVitrine } from "@/lib/stores/store-products";
import { renderPagina } from "../render";
import { comprar, freteDasOpcoes, freteDoProduto, gavetaDaSacola } from "./marcacao";

const LINK = "https://pagar.loja-exemplo.com.br/r/ABC1234567:1?metadata[pagina]=https%3A%2F%2Fx";
const produto = (sku: string, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku, produto: "1", nome: `Kit "${sku}" <b>`, slug: `kit-${sku}`, preco: 100, precoPromocional: 59.9, temEstoque: true, fotos: [], categoria: null, vitrine: lerVitrine({}), ...o,
});
const VENDA: VendaDaPagina = { sacola: "girumo_sacola_abcd1234", links: { "101": LINK } };

function contexto(modo: ModoDaPagina = "publica", venda: VendaDaPagina | null = VENDA) {
  return montarContexto({
    modelo: modeloDaSacola, modo, conteudo: { produtos: ["101", "102"], direto: ["101"] }, marca: lerMarca({ nome: "Loja Exemplo" }),
    lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos: [produto("101"), produto("102", { temEstoque: false })], venda,
  });
}

test("Comprar é um link de verdade para o pagamento, com um item, e a etiqueta lê sacola e SKU", () => {
  const html = comprar(contexto(), "101", { classe: "b" }, "Comprar");
  assert.equal(html, `<a class="b" href="${LINK}" data-girumo-produto="101" data-sacola-por="101" data-sacola-preco="59.9" data-girumo-evento="sacola">Comprar</a>`);
});

test("compra direta: o mesmo link, sem sacola; a etiqueta já conta o pagamento", () => {
  const html = comprar(contexto(), "101", { direto: true }, "Comprar agora");
  assert.equal(html, `<a href="${LINK}" data-girumo-produto="101" data-sacola-direto>Comprar agora</a>`);
});

test("sem link não há botão; na prévia o botão aparece, sem destino", () => {
  for (const sku of ["102", "constructor", "__proto__"]) assert.equal(comprar(contexto(), sku, {}, "Comprar"), "", sku);
  assert.equal(comprar(contexto("publica", null), "101", {}, "Comprar"), "");
  assert.equal(comprar(contexto("previa", null), "101", { classe: "b" }, "Comprar"), '<a class="b">Comprar</a>');
});

test("a gaveta só existe na página no ar", () => {
  assert.match(gavetaDaSacola(contexto()), /^<dialog class="gs" [^>]*data-girumo-sacola="girumo_sacola_abcd1234"/);
  assert.equal(gavetaDaSacola(contexto("previa")), "");
  assert.equal(gavetaDaSacola(contexto("publica", null)), "");
});

test("a página inteira passa na CSP e no cadastro de modelo, e o script só vai nela", () => {
  assert.deepEqual(problemasDoModelo(modeloDaSacola), []);
  const html = renderPagina(
    { modelo: modeloDaSacola, contexto: contexto(), busca: { titulo: "Loja", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
  assert.deepEqual(problemasDoHtml(html), []);
  assert.ok(html.includes("api/p/site/sacola"));
});

test("o frete do produto só aparece no ar e para o que dá para comprar", () => {
  assert.equal(freteDoProduto(contexto(), "101"), '<div data-frete-sku="101" hidden></div>');
  for (const sku of ["102", "constructor"]) assert.equal(freteDoProduto(contexto(), sku), "", sku);
  assert.equal(freteDoProduto(contexto("previa"), "101"), "");
  assert.equal(freteDoProduto(contexto("publica", null), "101"), "");
});

test("o frete de várias opções: uma lista para escolher, o conjunto inteiro em cada uma e só o que dá para comprar", () => {
  const c = contexto("publica", { ...VENDA, links: { "101": LINK, "103": LINK } });
  const opcoes = [{ nome: 'Um "a"', skus: ["101"] }, { nome: "Dois", skus: ["101", "103"] }, { nome: "Fora", skus: ["102"] }];
  assert.equal(
    freteDasOpcoes(c, opcoes, "Quanto fica?"),
    '<div data-frete-sku="" data-frete-rotulo="Quanto fica?" hidden><select aria-label="Qual opção">' +
      '<option value="101">Um &quot;a&quot;</option><option value="101,103">Dois</option></select></div>',
  );
  assert.equal(freteDasOpcoes(c, [opcoes[1]!]), '<div data-frete-sku="101,103" hidden></div>');
  assert.equal(freteDasOpcoes(c, [opcoes[2]!, { nome: "Vazia", skus: [] }]), "");
  assert.equal(freteDasOpcoes(contexto("previa"), [opcoes[0]!]), "");
});

test("a gaveta de sempre não muda um byte; com contas, leva os textos e as contas num bloco só", () => {
  assert.equal(
    gavetaDaSacola(contexto(), { continuar: "Voltar" }),
    '<dialog class="gs" aria-labelledby="gs-titulo" data-girumo-sacola="girumo_sacola_abcd1234">' +
      '<div class="gs-topo"><h2 id="gs-titulo" tabindex="-1">Sua sacola</h2><button type="button" class="gs-fechar" data-sacola-fechar aria-label="Fechar a sacola">&times;</button></div>' +
      '<p class="gs-aviso" role="status" data-sacola-aviso></p><ul class="gs-itens" data-sacola-itens></ul><div data-sacola-frete hidden></div>' +
      '<div class="gs-fim" data-sacola-fim></div><div class="gs-rodape"><button type="button" class="gs-continuar" data-sacola-fechar>Voltar</button></div></dialog>',
  );
  const com = gavetaDaSacola(contexto(), { contas: { total: 'Total "geral"' } });
  assert.match(com, /^<dialog class="gs gs-c" [^>]*data-sacola-textos="\{&quot;total&quot;:&quot;Total \\&quot;geral\\&quot;&quot;\}">/);
  assert.match(com, /<div class="gs-pe" hidden><div class="gs-fim" data-sacola-fim><\/div><\/div><\/dialog>$/);
});
