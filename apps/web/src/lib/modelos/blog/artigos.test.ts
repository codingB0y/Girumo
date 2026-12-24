import assert from "node:assert/strict";
import { test } from "node:test";

import { camposDoModelo, fotosDoConteudo, pendencias } from "../campos";
import { BLOCO } from "../rico/blocos";
import { modeloDeTeste as VAZIO } from "../teste/modelo-de-teste";

import {
  continuarLendo, dataDoCampo, datasDoArtigo, diaPorExtenso, diaDoCalendario, resumirArtigos, slugDoTitulo, type ArtigoLido,
} from "./artigos";
import { PARTES_DO_ARTIGO } from "./campos-artigo";

const lido = (caminho: string, o: { data?: string; publicadoEm?: string; publicadaEm?: string; titulo?: string; corpo?: unknown[] } = {}): ArtigoLido => ({
  caminho,
  publicada: {
    conteudo: {
      titulo: o.titulo ?? caminho, texto: "Resumo curto", categoria: "Dicas", autor: "",
      capa: { midia: "abc", alt: "capa" }, ...(o.data ? { data: o.data } : {}),
      corpo: o.corpo ?? [{ tipo: "paragrafo", texto: "uma duas três" }],
    },
    escondidas: [], versaoDoModelo: 1,
  },
  publicadaEm: o.publicadaEm ?? "2026-10-01T10:00:00.000Z",
  busca: o.publicadoEm ? { publicado_em: o.publicadoEm } : {},
});

test("a data escrita na página manda; sem ela, o primeiro dia no ar; sem ele, o da versão", () => {
  assert.equal(dataDoCampo("31/10/2026"), "2026-10-31T12:00:00-03:00");
  for (const ruim of ["31/02/2026", "2026-10-31", "1/2/26", "", "ontem"]) assert.equal(dataDoCampo(ruim), null, ruim);
  const publicadaEm = "2026-11-20T10:00:00.000Z";
  assert.equal(datasDoArtigo({ data: "31/10/2026", primeira: "2026-11-01T00:00:00Z", publicadaEm })?.publicadoEm, "2026-10-31T12:00:00-03:00");
  assert.equal(datasDoArtigo({ data: "", primeira: "2026-11-01T00:00:00Z", publicadaEm })?.publicadoEm, "2026-11-01T00:00:00Z");
  assert.deepEqual(datasDoArtigo({ data: "", primeira: null, publicadaEm }), { publicadoEm: publicadaEm, atualizadoEm: publicadaEm });
  // A atualização nunca vem antes da publicação.
  assert.equal(datasDoArtigo({ data: "31/12/2026", primeira: null, publicadaEm })?.atualizadoEm, "2026-12-31T12:00:00-03:00");
  assert.equal(datasDoArtigo({ data: "", primeira: null, publicadaEm: null }), null);
});

test("o dia é o de São Paulo", () => {
  assert.equal(diaPorExtenso("2026-11-01T01:00:00Z"), "31 de outubro de 2026");
  assert.equal(diaDoCalendario("2026-11-01T01:00:00Z"), "2026-10-31");
});

test("mais novo primeiro: dia da publicação, depois o instante do primeiro dia no ar, depois o endereço", () => {
  const lista = resumirArtigos([
    lido("/blog/c", { data: "02/10/2026", publicadoEm: "2026-10-05T10:00:00Z" }),
    lido("/blog/b", { data: "02/10/2026", publicadoEm: "2026-10-05T10:00:00Z" }),
    lido("/blog/a", { data: "02/10/2026", publicadoEm: "2026-10-06T10:00:00Z" }),
    lido("/blog/d", { publicadoEm: "2026-10-09T10:00:00Z" }),
  ]);
  assert.deepEqual(lista.map((a) => a.caminho), ["/blog/d", "/blog/a", "/blog/b", "/blog/c"]);
});

test("o resumo leva título, texto, capa e minutos; conteúdo estragado não derruba a lista", () => {
  const longo = Array.from({ length: 401 }, () => "palavra").join(" ");
  const [a, b] = resumirArtigos([
    lido("/blog/longo", { corpo: [{ tipo: "paragrafo", texto: longo }] }),
    { caminho: "/blog/estragado", publicada: { conteudo: { titulo: 3 }, escondidas: [], versaoDoModelo: 1 }, publicadaEm: "2026-01-01T00:00:00Z", busca: {} },
  ]);
  assert.deepEqual(
    { titulo: a.titulo, texto: a.texto, categoria: a.categoria, minutos: a.minutos, capa: a.capa },
    { titulo: "/blog/longo", texto: "Resumo curto", categoria: "Dicas", minutos: 3, capa: { midia: "abc", alt: "capa" } },
  );
  assert.equal(b.titulo, "");
});

test("continue lendo: até três, nunca o artigo aberto", () => {
  const lista = resumirArtigos(["/blog/a", "/blog/b", "/blog/c", "/blog/d", "/blog/e"].map((c) => lido(c)));
  const outros = continuarLendo(lista, "/blog/b").map((a) => a.caminho);
  assert.equal(outros.length, 3);
  assert.ok(!outros.includes("/blog/b"));
});

test("slug do título: sem acento, aspas, emoji nem tag; cabe no endereço", () => {
  assert.equal(slugDoTitulo("Como “precificar” a peça? 🎉 </script>"), "como-precificar-a-peca-script");
  assert.equal(slugDoTitulo("🎉🎉"), "");
  assert.ok(`/blog/${slugDoTitulo("palavra ".repeat(40))}-10`.length <= 120);
  assert.ok(!slugDoTitulo("palavra ".repeat(40)).endsWith("-"));
});

test("o cartão de produto aceita foto própria e uma frase, e a foto é conferida como as outras", () => {
  const bloco = { tipo: "produto", sku: "101", pecas: "30", foto: { midia: "abc", alt: "" }, texto: "Para começar." } as const;
  assert.ok(BLOCO.safeParse(bloco).success);
  assert.deepEqual(fotosDoConteudo(camposDoModelo({ partes: PARTES_DO_ARTIGO }), { corpo: [bloco] }), [{ campo: "corpo.0.foto", midia: "abc" }]);
  const exemplo = { titulo: "T", texto: "R", corpo: [{ ...bloco, foto: { exemplo: "peca.svg" } }] };
  assert.deepEqual(
    pendencias({ ...VAZIO, partes: PARTES_DO_ARTIGO }, exemplo, []).map((p) => [p.campo, p.motivo]),
    [["corpo.0", "exemplo"]],
  );
});
