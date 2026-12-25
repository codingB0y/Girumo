import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import { renderPagina } from "../render";
import { problemasDoHtml } from "../teste/conferir";
import type { Conteudo, ProdutoNaPagina } from "../tipos";
import { modeloCatalogo } from "./index";

const produto = (sku: string, preco: number, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku, produto: sku, nome: `Kit ${sku}`, slug: `kit-${sku}`, preco, precoPromocional: null, temEstoque: true, fotos: [], categoria: "Conjuntos",
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] }, ...o,
});
const PRODUTOS = [produto("1", 300), produto("2", 500), produto("3", 90, { temEstoque: false })];

function pagina(o: { conteudo?: Conteudo; produtos?: ProdutoNaPagina[]; loja?: boolean; noAr?: boolean } = {}) {
  const contexto = montarContexto({
    modelo: modeloCatalogo, modo: "publica", conteudo: { ...modeloCatalogo.exemplo, ...o.conteudo }, marca: lerMarca({ nome: "Loja Exemplo" }),
    lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos: o.produtos ?? PRODUTOS, caminho: "/catalogo",
    loja: o.loja ? { caminho: "/comprar", conteudo: {}, escondidas: [] } : null,
    mapa: { paginas: { "/comprar": o.noAr === false ? "pausada" : "no_ar" }, redirecionamentos: {} },
    venda: { sacola: "girumo_sacola_abc", links: {} },
  });
  const inteira = renderPagina(
    { modelo: modeloCatalogo, contexto, busca: { titulo: "Catálogo", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
  return { inteira, html: inteira.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, "") };
}
const atalho = (html: string) => /<a class="cab-saco"[^>]*>[\s\S]*?<\/a>/.exec(html)?.[0] ?? null;

test("com a Loja no ar, o topo leva ao carrinho dela, com o contador escondido até o navegador ler a sacola", () => {
  const { html, inteira } = pagina({ loja: true });
  const a = atalho(html)!;
  assert.match(a, /href="\/s\/loja-exemplo\/comprar#carrinho"/);
  assert.match(a, /data-sacola-contador="girumo_sacola_abc"/);
  assert.match(a, /Ver o carrinho/);
  assert.match(a, /<span class="gs-conta" hidden><\/span>/);
  assert.match(inteira, /data-sacola-contador\]/, "o script que conta vai na página");
  assert.deepEqual(problemasDoHtml(inteira), []);
});

test("sem a Loja no ar, ou sem o que vender, o atalho não aparece", () => {
  assert.equal(atalho(pagina().html), null);
  assert.equal(atalho(pagina({ loja: true, noAr: false }).html), null);
  assert.equal(atalho(pagina({ loja: true, produtos: [produto("3", 90, { temEstoque: false })] }).html), null);
});

const fatos = (html: string) => [...(/<div class="fatos">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? "").matchAll(/<span>([^<]*)<b>([^<]*)<\/b><\/span>/g)]
  .map((m) => [m[1], m[2]]);

test("fatos: {itens} conta os cartões e {menor} é o menor preço por peça; sem peças, o menor preço à venda", () => {
  const conteudo = { fatos: [{ rotulo: "Opções", valor: "{itens} opções" }, { rotulo: "A peça, a partir de", valor: "{menor}" }] };
  assert.deepEqual(fatos(pagina({ conteudo }).html), [["Opções", "3 opções"], ["A peça, a partir de", "R$ 300"]]);
  const extras = [{ produto: ["1"], pecas: "20" }, { produto: ["2"], pecas: "50" }];
  assert.deepEqual(fatos(pagina({ conteudo: { ...conteudo, extras } }).html)[1], ["A peça, a partir de", "R$ 10"]);
});

test("fatos: marca sem valor some com o fato inteiro; valor digitado fica como está", () => {
  const conteudo = { fatos: [{ rotulo: "Menor", valor: "{menor}" }, { rotulo: "Opções", valor: "{itens}" }, { rotulo: "Desde", valor: "2019" }] };
  assert.deepEqual(fatos(pagina({ conteudo, produtos: [] }).html), [["Desde", "2019"]]);
});
