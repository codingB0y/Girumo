import assert from "node:assert/strict";
import { test } from "node:test";

import { avisosDaPublicacao } from "../avisos";
import { montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import { renderPagina } from "../render";
import type { Conteudo, ItemDeLista, ProdutoNaPagina } from "../tipos";
import { modeloCatalogo } from "./index";

const produto = (sku: string, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku, produto: sku, nome: `Kit Exemplo ${sku}`, slug: `kit-exemplo-${sku}`, preco: 100, precoPromocional: null, temEstoque: true,
  fotos: [], categoria: "Conjuntos",
  vitrine: { resumo: `resumo do ${sku}`, selo: null, ordem: null, visivel: true, noKit: [], idades: "2 a 8", video: null, nome: null, fotos: [] }, ...o,
});
const PRODUTOS = [produto("1"), produto("2"), produto("3", { categoria: "Vestidos" }), produto("4", { categoria: null })];

function catalogo(conteudo: Conteudo, filho: string | null = null, produtos = PRODUTOS) {
  const contexto = montarContexto({
    modelo: modeloCatalogo, modo: "publica", conteudo: { ...modeloCatalogo.exemplo, ...conteudo }, marca: lerMarca({ nome: "Loja Exemplo" }),
    lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos, filho, caminho: "/catalogo",
  });
  const html = renderPagina(
    { modelo: modeloCatalogo, contexto, busca: { titulo: "Catálogo", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: "bm9uY2U" },
  ).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, "");
  return { contexto, html };
}
const titulos = (html: string) => [...html.matchAll(/<div class="grupo-t"[^>]*><h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
const cartoes = (html: string) => [...html.matchAll(/<article class="card rv"[^>]*>[\s\S]*?<h3>([^<]*)<\/h3>/g)].map((m) => m[1].replace("Kit Exemplo ", ""));
const chips = (html: string) => [...html.matchAll(/<a class="chip"(?: href="([^"]*)#kits")?(?: data-grupo="[^"]*" data-conta="[^"]*")?(?: aria-current="page")?>([^<]*)<small>(\d+)<\/small>/g)]
  .map((m) => [m[1]?.replace("/s/loja-exemplo/catalogo", "") ?? "", m[2].trim(), Number(m[3])]);

test("grupo com produtos: na ordem da loja, antes das categorias, e o produto só no primeiro grupo que o escolheu", () => {
  const { html } = catalogo({
    grupos: [
      { categoria: "vestidos", titulo: "Vestidos" },
      { chip: "Mais vendidos", titulo: "Os que mais saem", texto: "Comece por aqui.", produtos: ["3", "1"] },
      { titulo: "Para começar", produtos: ["1", "4"] },
    ],
  });
  assert.deepEqual(titulos(html), ["Os que mais saem", "Para começar", "Conjuntos"]);
  assert.deepEqual(cartoes(html), ["3", "1", "4", "2"]);
  assert.deepEqual(chips(html), [
    ["", "Todos", 4], ["/mais-vendidos", "Mais vendidos", 2], ["/para-comecar", "Para começar", 1], ["/conjuntos", "Conjuntos", 1],
  ]);
});

test("endereços iguais não se engolem: nem de dois grupos, nem de um grupo com uma categoria", () => {
  const conteudo = { grupos: [{ chip: "Conjuntos", produtos: ["3"] }, { chip: "conjuntos", produtos: ["4"] }] };
  const { html } = catalogo(conteudo);
  assert.deepEqual(chips(html).map((c) => [c[0], c[2]]), [["", 4], ["/conjuntos-2", 1], ["/conjuntos-3", 1], ["/conjuntos", 2]]);
  assert.deepEqual(cartoes(catalogo(conteudo, "conjuntos").html), ["1", "2"]);
  assert.deepEqual(cartoes(catalogo(conteudo, "conjuntos-3").html), ["4"]);
});

test("título da busca e página vazia valem para grupo e categoria", () => {
  const grupos = [{ chip: "Novidades", produtos: ["1"] }, { chip: "Sumidos", produtos: ["999"] }];
  const resolver = (filho: string) => modeloCatalogo.resolverFilho!(catalogo({ grupos }, filho).contexto, ["conjuntos", "vestidos"]);
  assert.deepEqual(resolver("novidades"), { titulo: "Novidades", descricao: "Novidades: 1 kit no catálogo." });
  assert.equal(resolver("sumidos"), "vazio");
  assert.equal(resolver("inventado"), "nao_existe");
});

test("item sem produtos e sem categoria não aparece, e a publicação avisa", () => {
  const grupos: ItemDeLista[] = [{ chip: "Fantasma", titulo: "Fantasma" }, { categoria: "vestidos" }, { produtos: ["1"] }];
  assert.doesNotMatch(catalogo({ grupos }).html, /Fantasma/);
  const avisos = avisosDaPublicacao(
    { modelo: modeloCatalogo, conteudo: { ...modeloCatalogo.exemplo, grupos }, escondidas: [] },
    { paginas: [], redirecionamentos: {}, produtos: null, produtosDoLink: null, whatsapp: true },
  );
  assert.deepEqual(avisos.filter((a) => a.campo.startsWith("grupos.")).map((a) => a.campo), ["grupos.0.categoria"]);
});

test("cartão com quantidade · idades; sem ela, resumo · idades; a ficha guarda o resumo inteiro", () => {
  const { html } = catalogo({ extras: [{ produto: ["1"], quantidade: "30 peças" }] });
  const linha = (n: string) => new RegExp(`<h3>Kit Exemplo ${n}</h3><p class="q">([^<]*)</p>`).exec(html)![1];
  assert.equal(linha("1"), "30 peças · 2 a 8");
  assert.equal(linha("2"), "resumo do 2 · 2 a 8");
  assert.match(html, /<h3 id="t-kit-exemplo-1">Kit Exemplo 1<\/h3><p>resumo do 1 · 2 a 8<\/p>/);
});

test("o endereço do grupo não muda quando os produtos da categoria de mesmo nome entram nele; nome em branco não vale", () => {
  const todos: Conteudo = { grupos: [{ chip: "Vestidos", produtos: ["3"] }, { chip: "  ", titulo: "Novidades", produtos: ["1"] }] };
  assert.deepEqual(chips(catalogo(todos).html).map((c) => c[0]), ["", "/vestidos-2", "/novidades", "/conjuntos", "/outros"]);
});
