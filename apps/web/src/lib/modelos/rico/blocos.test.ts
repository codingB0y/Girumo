import assert from "node:assert/strict";
import { test } from "node:test";

import type { BlocoRico } from "../tipos";
import { ancorasDosSubtitulos, BLOCO, contarPalavras, minutosDeLeitura } from "./blocos";

const aceita = (b: unknown) => BLOCO.safeParse(b).success;
const RUIM = "[x](javascript:alert)";

const BONS: BlocoRico[] = [
  { tipo: "paragrafo", texto: "Oi **você**" },
  { tipo: "subtitulo", texto: "Frete", nivel: 3 },
  { tipo: "subtitulo", texto: "Frete" },
  { tipo: "subtitulo", texto: "Frete", ancora: "como-chega-2" },
  { tipo: "citacao", texto: "Chegou rápido.", autor: "Cliente" },
  { tipo: "lista", itens: ["um", "[dois](/dois)"], ordenada: true },
  { tipo: "lista", itens: [] },
  { tipo: "foto", foto: { midia: "abc_1", foco: { x: 0, y: 1 }, alt: "Peças" }, legenda: "Nova", meia: true },
  { tipo: "foto", foto: { exemplo: "capa.webp" } },
  { tipo: "foto", foto: null },
  { tipo: "foto", foto: null, ampliar: true },
  { tipo: "tabela", cabecalho: ["Tamanho", "Preço"], linhas: [["P", "R$ 10"]] },
  { tipo: "produto", sku: "" },
  { tipo: "produto", sku: "kit-1", quantidade: "10 peças" },
  { tipo: "caixa", estilo: "azul", titulo: "Atenção", itens: [] },
  { tipo: "produto", sku: "kit-1", pecas: "12 peças" },
  { tipo: "caixa", estilo: "nota", titulo: "Atenção", itens: ["Pedido mínimo"] },
  { tipo: "chamada" },
  { tipo: "pergunta", pergunta: "Entrega?", resposta: "Sim." },
];

test("cada bloco no formato certo passa", () => {
  for (const b of BONS) assert.ok(aceita(b), JSON.stringify(b));
});

test("tipo ou chave desconhecida é recusada, também por dentro", () => {
  assert.equal(aceita({ tipo: "html", html: "<b>" }), false);
  for (const b of BONS) assert.equal(aceita({ ...b, style: "x" }), false, b.tipo);
  assert.equal(aceita({ tipo: "foto", foto: { midia: "abc", alt: "", url: "x" } }), false);
  assert.equal(aceita({ tipo: "foto", foto: { midia: "abc", alt: "", foco: { x: 0, y: 0, z: 0 } } }), false);
  assert.equal(aceita({ tipo: "foto", foto: { midia: "abc", exemplo: "a.webp", alt: "" } }), false);
});

test("tetos", () => {
  const x = (n: number) => "a".repeat(n);
  const vezes = <T>(n: number, v: T) => Array.from({ length: n }, () => v);
  const ruins: unknown[] = [
    { tipo: "paragrafo", texto: x(5001) }, { tipo: "subtitulo", texto: x(201) }, { tipo: "subtitulo", texto: "a", nivel: 4 },
    { tipo: "citacao", texto: "a", autor: x(121) }, { tipo: "lista", itens: vezes(51, "a") }, { tipo: "lista", itens: [x(2001)] },
    { tipo: "lista", itens: [], ordenada: false }, { tipo: "foto", foto: null, legenda: x(501) }, { tipo: "foto", foto: null, meia: false },
    { tipo: "foto", foto: { midia: "../x", alt: "" } }, { tipo: "tabela", cabecalho: vezes(9, "a"), linhas: [] },
    { tipo: "tabela", cabecalho: [x(121)], linhas: [] }, { tipo: "tabela", cabecalho: [], linhas: vezes(61, []) },
    { tipo: "tabela", cabecalho: [], linhas: [vezes(9, "a")] }, { tipo: "tabela", cabecalho: [], linhas: [[x(501)]] },
    { tipo: "produto", sku: "a b" }, { tipo: "produto", sku: "a", pecas: x(13) }, { tipo: "caixa", estilo: "outro", titulo: "", itens: [] },
    { tipo: "caixa", estilo: "nota", titulo: x(121), itens: [] }, { tipo: "caixa", estilo: "nota", titulo: "", itens: vezes(21, "a") },
    { tipo: "caixa", estilo: "nota", titulo: "", itens: [x(1001)] }, { tipo: "pergunta", pergunta: x(301), resposta: "" },
    { tipo: "pergunta", pergunta: "", resposta: x(2001) },
    ...["", "Com Espaço", "Frete", "a--b", "-a", "a-", "frete\"", x(81)].map((ancora) => ({ tipo: "subtitulo", texto: "a", ancora })),
  ];
  for (const b of ruins) assert.equal(aceita(b), false, JSON.stringify(b).slice(0, 80));
});

test("link inseguro é recusado em todo texto com marcas, com a frase certa", () => {
  const ruins: BlocoRico[] = [
    { tipo: "paragrafo", texto: RUIM }, { tipo: "subtitulo", texto: RUIM }, { tipo: "citacao", texto: RUIM },
    { tipo: "citacao", texto: "a", autor: RUIM }, { tipo: "lista", itens: [RUIM] }, { tipo: "foto", foto: null, legenda: RUIM },
    { tipo: "tabela", cabecalho: [RUIM], linhas: [] }, { tipo: "tabela", cabecalho: [], linhas: [[RUIM]] },
    { tipo: "caixa", estilo: "nota", titulo: RUIM, itens: [] }, { tipo: "caixa", estilo: "nota", titulo: "", itens: [RUIM] },
    { tipo: "pergunta", pergunta: RUIM, resposta: "" }, { tipo: "pergunta", pergunta: "", resposta: RUIM },
  ];
  for (const b of ruins) {
    const r = BLOCO.safeParse(b);
    assert.equal(r.success, false, JSON.stringify(b));
    assert.equal(r.error?.issues[0].message, "Esse link não é aceito. Use https://, um endereço da sua loja, e-mail ou WhatsApp.");
  }
});

test("contagem de palavras e minutos", () => {
  assert.equal(contarPalavras([]), 0);
  assert.equal(contarPalavras([
    { tipo: "paragrafo", texto: "**Duas** [palavras](https://loja-exemplo.com.br/muito/longo) —" },
    { tipo: "lista", itens: ["mais uma"] },
    { tipo: "tabela", cabecalho: ["a"], linhas: [["b"]] },
    { tipo: "produto", sku: "kit-1" },
  ]), 7);
  // A marca separa como a tag separava no site de origem; asterisco solto não é marca.
  const palavras = (texto: string) => contarPalavras([{ tipo: "paragrafo", texto }]);
  assert.deepEqual(["o **kit**, fechado", "o kit, fechado", "**a [b](/blog) c**.", "5*3", "  "].map(palavras), [4, 3, 4, 1, 0]);
  // O convite mora fora do bloco: conta uma vez em cada lugar em que aparece.
  assert.equal(contarPalavras([{ tipo: "chamada" }, { tipo: "paragrafo", texto: "uma" }], ["Quer ajuda?", ""]), 3);
  assert.equal(contarPalavras([{ tipo: "chamada" }]), 0);
  assert.equal(contarPalavras([{ tipo: "caixa", estilo: "etiqueta", titulo: "Antes de pedir", itens: ["Tamanho | do P ao G", "Prazo"] }]), 9);
  // Ao mais próximo, no mínimo 1: é como o blog de onde as lojas vêm conta.
  assert.deepEqual([0, 1, 299, 300, 499, 500].map(minutosDeLeitura), [1, 1, 1, 2, 2, 3]);
});

test("âncoras dos subtítulos: sem acento, únicas e nunca vazias", () => {
  const sub = (texto: string): BlocoRico => ({ tipo: "subtitulo", texto });
  const a = ancorasDosSubtitulos([
    sub("Promoção de **Verão**!"), { tipo: "chamada" }, sub("Promocao de verao"), sub("promoção de verão 2"), sub("***"), sub("  "),
    sub("Promoção de verão"),
  ]);
  assert.deepEqual([...a], [
    [0, "promocao-de-verao"], [2, "promocao-de-verao-2"], [3, "promocao-de-verao-2-2"], [4, "secao"], [5, "secao-2"],
    [6, "promocao-de-verao-3"],
  ]);
});

test("âncora guardada vale mais que o título, que não toma o nome dela nem vindo antes; repetida, só a primeira fica", () => {
  const sub = (texto: string, ancora?: string): BlocoRico => ({ tipo: "subtitulo", texto, ...(ancora && { ancora }) });
  const a = ancorasDosSubtitulos([
    sub("Frete"), sub("Quanto custa mandar", "frete"), { tipo: "chamada" }, sub("Outro nome", "frete"), sub("Frete"), sub("Prazo", "prazo"),
  ]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => a.get(i)), ["frete-2", "frete", undefined, "outro-nome", "frete-3", "prazo"]);
});

test("quantidade do cartão tem teto", () => {
  assert.ok(!aceita({ tipo: "produto", sku: "kit-1", quantidade: "a".repeat(61) }));
});
