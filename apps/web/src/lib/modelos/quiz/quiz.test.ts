import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "../contexto";
import { lerMarca } from "../marca";
import { renderPagina } from "../render";
import type { Conteudo, ItemDeLista, ModoDaPagina, ProdutoNaPagina } from "../tipos";
import { etiquetas, indicados, modeloQuiz, reais } from "./index";
import { ORDENAR } from "./pontos";

const ordenar = new Function(`${ORDENAR}; return ordenar;`)() as (linhas: string[], indices: number[]) => { i: number; pontos: number }[];
const marca = lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000000" });

const produto = (sku: string, preco: number, o: Partial<ProdutoNaPagina> = {}): ProdutoNaPagina => ({
  sku, produto: `p${sku}`, nome: `Kit ${sku}`, slug: `kit-${sku}`, preco, precoPromocional: null, temEstoque: true,
  fotos: [{ url: `https://loja-exemplo.com.br/${sku}.jpg`, alt: "Kit" }], categoria: null,
  vitrine: { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null },
  ...o,
});
const TRES = [produto("11", 480), produto("22", 760), produto("33", 1240)];
const comProdutos = (skus = ["11", "22", "33"]): Conteudo => ({
  ...modeloQuiz.exemplo,
  indicados: (modeloQuiz.exemplo.indicados as ItemDeLista[]).map((i, n) => ({ ...i, produto: skus[n] ? [skus[n]] : [] })),
});

function pagina(conteudo: Conteudo, produtos: ProdutoNaPagina[], modo: ModoDaPagina = "publica", escondidas: string[] = []) {
  const contexto = montarContexto({ modelo: modeloQuiz, modo, conteudo, marca, lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas, produtos });
  const html = renderPagina(
    { modelo: modeloQuiz, contexto, busca: { titulo: "Quiz", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo, nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
  // Só o corpo: o script cita as mesmas classes e atributos.
  return { contexto, html: html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, "") };
}

/** As respostas de cada pergunta como o navegador as lê do HTML. */
function pontosPorPergunta(html: string): string[][] {
  const porPergunta: string[][] = [];
  for (const [, q, p] of html.matchAll(/class="op" type="button" data-girumo-evento="clique" data-q="(\d+)" data-i="\d+" data-p="([\d,]+)"/g)) (porPergunta[Number(q) - 1] ??= []).push(p);
  return porPergunta;
}
const cartoes = (html: string) => [...html.matchAll(/<article class="kit-card" data-cartao="(\d+)"/g)].map((m) => Number(m[1]));

test("toda combinação de respostas do exemplo chega num produto que existe, com qualquer produto fora", () => {
  const combinacoes = pontosPorPergunta(pagina(comProdutos(), TRES).html).reduce<string[][]>(
    (feitas, opcoes) => feitas.flatMap((c) => opcoes.map((o) => [...c, o])),
    [[]],
  );
  assert.equal(combinacoes.length, 3 * 3 * 7 * 3 * 4 * 4 * 4 * 4 * 3);
  const vendidos = new Set<number>();
  for (let fora = 0; fora < 7; fora++) {
    const presentes = [0, 1, 2].filter((i) => !(fora & (1 << i)));
    for (const linhas of combinacoes) {
      const [melhor] = ordenar(linhas, presentes);
      assert.ok(melhor && presentes.includes(melhor.i));
      if (!fora) vendidos.add(melhor.i);
    }
  }
  assert.deepEqual([...vendidos].sort(), [0, 1, 2]);
});

test("a soma decide, e no empate vale a ordem dos produtos no modelo", () => {
  assert.deepEqual(ordenar(["1,0,0", "0,2,0", "0,0,2"], [0, 1, 2]).map((o) => o.i), [1, 2, 0]);
  assert.deepEqual(ordenar(["", "0,0,0"], [2, 0]).map((o) => o.i), [0, 2]);
});

test("produto que saiu do catálogo, escondido ou sem estoque sai da conta; a posição dos outros não muda", () => {
  const fora = [produto("11", 480, { temEstoque: false }), produto("33", 1240)];
  const { contexto, html } = pagina(comProdutos(), fora);
  assert.deepEqual(indicados(contexto).map((x) => x.i), [2]);
  assert.deepEqual(cartoes(html), [2]);
});

test("sem nenhum produto à venda, o resultado leva ao WhatsApp da loja", () => {
  for (const conteudo of [modeloQuiz.exemplo, comProdutos()]) {
    const { html } = pagina(conteudo, []);
    assert.deepEqual(cartoes(html), []);
    assert.match(html, /data-passo="fim"[\s\S]*href="https:\/\/wa\.me\/5511900000000\?text=/);
    assert.ok(!html.includes('class="barra"'));
  }
});

test("nome, preço e foto vêm do catálogo; o preço por peça sai da quantidade", () => {
  const { html } = pagina(comProdutos(), TRES);
  assert.match(html, /data-v-produto="Kit 11" data-v-preco="R\$\u00a024,00" data-v-total="R\$\u00a0480"/);
  assert.ok(html.includes('src="https://loja-exemplo.com.br/11.jpg"'));
  assert.equal(reais(124000), "R$\u00a01.240");
  assert.equal(reais(2450), "R$\u00a024,50");
});

test("3 e 12 perguntas: uma tela para cada", () => {
  const todas = modeloQuiz.exemplo.perguntas as ItemDeLista[];
  for (const n of [3, 12]) {
    const perguntas = Array.from({ length: n }, (_, i) => todas[i % todas.length]);
    const { html } = pagina({ ...comProdutos(), perguntas }, TRES);
    assert.deepEqual([...html.matchAll(/data-passo="p(\d+)"/g)].map((m) => Number(m[1])), perguntas.map((_, i) => i + 1));
  }
});

test("na página as telas nascem fechadas; na prévia saem todas abertas, sem script", () => {
  assert.equal([...pagina(comProdutos(), TRES).html.matchAll(/<section [^>]*data-passo="[^"]+"(?![^>]* hidden)/g)].length, 0);
  const { html } = pagina(comProdutos(), TRES, "previa");
  assert.equal([...html.matchAll(/<section [^>]* hidden/g)].length, 0);
});

test("parte escondida some", () => {
  const { html } = pagina(comProdutos(), TRES, "publica", ["depoimentos", "prova", "loja", "como-funciona"]);
  for (const id of ["depoimentos", "prova", "loja", "como-funciona"]) assert.ok(!html.includes(`data-parte="${id}"`), id);
});

test("sem JavaScript aparece o WhatsApp da loja", () => {
  assert.match(pagina(comProdutos(), TRES).html, /<noscript>[\s\S]*wa\.me\/5511900000000[\s\S]*<\/noscript>/);
});

test("etiquetas: só o rótulo publicado da própria pergunta; o resto é descartado", () => {
  const conteudo = comProdutos();
  const respostas = ["Tenho loja", "resposta inventada", "1, 2 e 3 anos", "Tenho loja", "<script>"].join("\n");
  assert.deepEqual(etiquetas(conteudo, respostas, marca), ["Tenho loja", "1, 2 e 3 anos"]);
  assert.deepEqual(etiquetas(conteudo, "", marca), []);
  assert.deepEqual(etiquetas({}, "Tenho loja", marca), []);
  assert.deepEqual(etiquetas(conteudo, Array(30).fill("Tenho loja").join("\n"), marca), ["Tenho loja"]);
  const comLoja = { perguntas: [{ opcoes: [{ rotulo: "Na {loja}" }] }] } as unknown as Conteudo;
  assert.deepEqual(etiquetas(comLoja, "Na Loja Exemplo", marca), ["Na Loja Exemplo"]);
});

test("conteúdo hostil nos marcadores e na tabela não vira marcação", () => {
  const ruim = `"><img src=x onerror=a>`;
  const { html } = pagina({ ...comProdutos(), res_titulo: `${ruim} {produto}`, res_outro_texto: ruim }, [produto("11", 1, { nome: ruim })]);
  assert.ok(!html.includes("<img src=x"));
});

test("resposta com 'WhatsApp' no texto é clique, não conversa; o convite vai cru para o script preencher", () => {
  const { html } = pagina({ ...comProdutos(), indica_mensagem: "Deu {produto} pra {r1}" }, TRES);
  assert.equal([...html.matchAll(/class="op" /g)].length, [...html.matchAll(/class="op" type="button" data-girumo-evento="clique"/g)].length);
  assert.ok(html.includes('data-indica="Deu {produto} pra {r1}"'));
});
