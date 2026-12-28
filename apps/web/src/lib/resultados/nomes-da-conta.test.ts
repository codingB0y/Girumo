import assert from "node:assert/strict";
import { test } from "node:test";

import { comNomesDaConta, numerosSemNome } from "./nomes-da-conta";
import type { LinhaRelatorio, RelatorioAnuncios } from "./relatorio-anuncios";

const CONJUNTO = "120210000000000021";
const ANUNCIO = "120210000000000121";
const linha = (nivel: LinhaRelatorio["nivel"], conjunto: string | null, anuncio: string | null = null): LinhaRelatorio => ({
  nivel, campanha: "promo", conjunto, anuncio, cadastros: 1, foram: 0, entraram: 0, ja_membros: 0, compradores: 0, pedidos: 0, vendido: 0,
  gasto: null,
});
const LINHAS = [
  linha("campanha", null),
  linha("conjunto", CONJUNTO), linha("conjunto", "Público frio"),
  linha("anuncio", CONJUNTO, "Vídeo 1"), linha("anuncio", CONJUNTO, `Vídeo 2|${ANUNCIO}`), linha("anuncio", "Público frio", ANUNCIO),
];
const RELATORIO: RelatorioAnuncios = {
  periodo: { de: "2026-12-01", ate: "2026-12-20" },
  total: { cadastros: 3, foram: 0, entraram: 0, ja_membros: 0, compradores: 0, pedidos: 0, vendido: 0, gasto: 0 },
  linhas: LINHAS, por_origem: [], por_dia: [], fora: { entradas_sem_cadastro: 0, pedidos_sem_origem: 0, vendido_sem_origem: 0 },
};

test("pergunta o nome de cada número uma vez, e nada do que já veio com nome", () => {
  assert.deepEqual(numerosSemNome(LINHAS), [CONJUNTO, ANUNCIO]);
  assert.deepEqual(numerosSemNome([linha("campanha", null), linha("anuncio", "Público frio", "Vídeo 1")]), []);
});

test("o nome entra ao lado do número, que continua sendo a chave da linha", () => {
  const r = comNomesDaConta(RELATORIO, new Map([[CONJUNTO, "Público aberto"], [ANUNCIO, "Vídeo novo"]]));
  assert.deepEqual(r.linhas.map((l) => l.nomes), [
    undefined, { conjunto: "Público aberto" }, undefined, { conjunto: "Público aberto" },
    { conjunto: "Público aberto", anuncio: "Vídeo novo" }, { anuncio: "Vídeo novo" },
  ]);
  assert.deepEqual(r.linhas.map((l) => ({ ...l, nomes: undefined })), LINHAS.map((l) => ({ ...l, nomes: undefined })));
});

test("número que a conta não conhece fica como veio", () => {
  assert.deepEqual(comNomesDaConta(RELATORIO, new Map([["120210000000000099", "Outro"]])), RELATORIO);
});

test("dois com o mesmo nome no mesmo lugar: quem veio por número mostra o número junto, no conjunto e nos anúncios dele", () => {
  const OUTRO = "120210000000000022";
  const COPIA = "120210000000000122";
  const linhas = [
    linha("conjunto", CONJUNTO), linha("conjunto", OUTRO), linha("conjunto", "Público frio"),
    { ...linha("conjunto", CONJUNTO), campanha: "natal" },
    linha("anuncio", CONJUNTO, ANUNCIO), linha("anuncio", CONJUNTO, COPIA), linha("anuncio", OUTRO, ANUNCIO),
    { ...linha("anuncio", CONJUNTO, ANUNCIO), campanha: "natal" },
  ];
  const nomes = new Map([[CONJUNTO, "Público frio"], [OUTRO, "Público aberto"], [ANUNCIO, "Vídeo"], [COPIA, "Vídeo"]]);
  const r = comNomesDaConta({ ...RELATORIO, linhas }, nomes);
  assert.deepEqual(r.linhas.map((l) => [l.nomes?.conjunto, l.nomes?.anuncio]), [
    // "Público frio" também veio escrito num link da mesma campanha; na outra campanha, é um só.
    [`Público frio (${CONJUNTO})`, undefined], ["Público aberto", undefined], [undefined, undefined],
    ["Público frio", undefined],
    [`Público frio (${CONJUNTO})`, `Vídeo (${ANUNCIO})`], [`Público frio (${CONJUNTO})`, `Vídeo (${COPIA})`],
    // O mesmo anúncio em outro conjunto é o único de lá.
    ["Público aberto", "Vídeo"], ["Público frio", "Vídeo"],
  ]);
});
