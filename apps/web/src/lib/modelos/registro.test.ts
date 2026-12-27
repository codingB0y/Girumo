import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

import { montarContexto } from "./contexto";
import { SCRIPT_DAS_JANELAS } from "./janelas";
import { lerMarca } from "./marca";
import { conteudoNaVersao, modeloPronto, MODELOS_PRONTOS, type ModeloPronto } from "./registro";
import { renderPagina } from "./render";
import { problemasDoHtml, problemasDoModelo } from "./teste/conferir";
import { modeloDeTeste } from "./teste/modelo-de-teste";
import type { Modelo, ProdutoNaPagina } from "./tipos";

const RUIM = `"><b onclick=x>'`;
const PRODUTOS: ProdutoNaPagina[] = [{
  sku: "sku-1", produto: "p1", nome: RUIM, slug: "kit-1", preco: 10, precoPromocional: 9, temEstoque: true,
  fotos: [{ url: "javascript:alert(1)", alt: RUIM }, { url: "https://loja-exemplo.com.br/i.jpg", alt: RUIM }], categoria: RUIM,
  vitrine: { resumo: RUIM, selo: RUIM, ordem: 1, visivel: true, noKit: [RUIM], idades: RUIM, video: RUIM, nome: null, fotos: [] },
}];

/** Todo modelo da lista passa por aqui sozinho: quem cadastra um novo não precisa escrever este teste. */
const TODOS: [string, Modelo][] = [
  ["modelo de teste", modeloDeTeste],
  ...Object.entries(MODELOS_PRONTOS).map(([id, p]) => [id, p.modelo] as [string, Modelo]),
];

for (const [nome, modelo] of TODOS) {
  test(`${nome}: cadastro certo, e o HTML do exemplo, do vazio e do hostil passa na CSP`, () => {
    assert.deepEqual(problemasDoModelo(modelo), []);
    const hostil = JSON.parse(JSON.stringify(modelo.exemplo), (k, v) =>
      typeof v === "string" && !["tipo", "exemplo", "caminho", "url"].includes(k) ? `"><b onclick=x>'` : v);
    for (const modo of ["publica", "previa"] as const) {
      for (const conteudo of [modelo.exemplo, {}, hostil]) {
        const contexto = montarContexto({ modelo, modo, conteudo, marca: lerMarca({ nome: `"><i onload=x>` }), lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos: PRODUTOS, filho: "kit-1" });
        const html = renderPagina(
          { modelo, contexto, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
          { modo, nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
        );
        assert.deepEqual(problemasDoHtml(html), []);
        // Página com janela leva o script que a fecha no toque em volta e a abre em navegador antigo.
        if (modo === "publica") assert.equal(html.includes(SCRIPT_DAS_JANELAS), /<\w[^<>]*\spopover[\s>=]/.test(html));
      }
    }
  });
}

test("a lista pública: cada modelo na chave dele, com as fotos de exemplo no lugar; o de teste fica fora", () => {
  for (const [id, p] of Object.entries(MODELOS_PRONTOS)) {
    assert.equal(p.modelo.id, id);
    assert.notEqual(p.modelo, modeloDeTeste);
    for (const [, arquivo] of JSON.stringify(p.modelo.exemplo).matchAll(/"exemplo":"([^"]+)"/g)) {
      assert.ok(existsSync(new URL(`../../../public/modelos/${id}/${arquivo}`, import.meta.url)), `${id}: falta ${arquivo}`);
    }
  }
});

test("os blocos que entram ao rolar: só somem com script, e a entrada não passa por cima do que é da caixa", () => {
  for (const [id, p] of Object.entries(MODELOS_PRONTOS)) {
    for (const [, seletor] of p.modelo.css.matchAll(/([^{}]*\.rv\b[^{}]*)\{[^{}]*opacity:0[^{}]*\}/g)) {
      assert.match(seletor!.trim(), /^:where\(\.(?:anima|js)\) \.rv$/, id);
    }
    // Com o peso de duas classes ela apaga o `:hover` do cartão.
    assert.doesNotMatch(p.modelo.css, /\.(?:anima|js) \.rv/, id);
  }
});

test("a classe `cab` é só do cabeçalho preso no topo: outra caixa com ela gruda na tela e passa por cima do menu", () => {
  const marca = lerMarca({
    nome: "Loja Exemplo", whatsapp: "11900000001", cnpj: "00000000000191", endereco: "Rua de Exemplo, 1\nBairro Modelo", instagram: "loja.exemplo",
  });
  const presos = Object.entries(MODELOS_PRONTOS).filter(([, p]) => /(?:^|[}\n])\.cab\{position:sticky/.test(p.modelo.css));
  assert.ok(presos.length > 1);
  for (const [id, { modelo }] of presos) {
    const contexto = montarContexto({
      modelo, modo: "publica", conteudo: modelo.exemplo, marca, lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos: PRODUTOS,
    });
    const html = renderPagina(
      { modelo, contexto, busca: { titulo: "x", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
      { modo: "publica", nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
    );
    assert.deepEqual([...html.matchAll(/<(\w+)[^>]* class="(?:[^"]* )?cab(?: [^"]*)?"/g)].map((m) => m[1]), ["header"], id);
  }
});

test("id que não é de modelo não acha nada, nem herdado do objeto", () => {
  for (const id of ["constructor", "__proto__", "toString", "", "GRUPO-VIP"]) assert.equal(modeloPronto(id), null, id);
});

test("conteúdo publicado numa versão antiga passa por cada degrau; sem o degrau, não desenha errado", () => {
  const p: ModeloPronto = {
    modelo: { ...modeloDeTeste, versao: 3 },
    passagens: { 1: (c) => ({ ...c, titulo: c.chamada }), 2: (c) => ({ ...c, apoio: "novo" }) },
  };
  assert.deepEqual(conteudoNaVersao(p, { chamada: "Oi" }, 1), { chamada: "Oi", titulo: "Oi", apoio: "novo" });
  assert.deepEqual(conteudoNaVersao(p, { titulo: "Oi" }, 3), { titulo: "Oi" });
  assert.equal(conteudoNaVersao({ modelo: p.modelo }, { titulo: "Oi" }, 1), null);
  // Voltou uma versão do código: o que é novo demais é ignorado campo a campo, a página não cai.
  assert.deepEqual(conteudoNaVersao(p, { titulo: "Oi" }, 4), { titulo: "Oi" });
});

test("conferir acha o que promete achar", () => {
  for (const ruim of ['<a onclick="x">a</a>', '<p style="x">a</p>', '<a href="javascript:x">a</a>', "<script>x</script>", "<p>a < b</p>"]) {
    assert.notDeepEqual(problemasDoHtml(ruim), [], ruim);
  }
  assert.notDeepEqual(problemasDoModelo({ ...modeloDeTeste, css: "@import 'x'", exemplo: { outro: "x", titulo: 3 as unknown as string } }), []);
});
