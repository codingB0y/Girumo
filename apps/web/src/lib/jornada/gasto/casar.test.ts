import assert from "node:assert/strict";
import { test } from "node:test";

import { linhasDoGasto, type Entidade, type LinhaDeAnuncio, type LinhaDeGasto, type TotalDaCampanha } from "./casar";

const DIA = "2026-12-20";
const e = (id: string, nome: string | null = `Nome ${id}`): Entidade => ({ id, nome, situacao: "ENABLED" });
const CAMPANHA = e("1000000001");

const anuncio = (id: string, custoMicros: number, o: Partial<LinhaDeAnuncio> = {}): LinhaDeAnuncio => ({
  dia: DIA, campanha: CAMPANHA, conjunto: e("2000000001"), anuncio: e(id), custoMicros, impressoes: 0, cliques: 0, ...o,
});
const total = (custoMicros: number, o: Partial<TotalDaCampanha> = {}): TotalDaCampanha => ({
  dia: DIA, campanha: CAMPANHA, custoMicros, impressoes: 0, cliques: 0, ...o,
});
const centavos = (linhas: LinhaDeGasto[]) => linhas.reduce((s, l) => s + Math.round(l.custo * 100), 0);
const chave = (l: LinhaDeGasto) => [l.dia, l.campanha.id, l.conjunto?.id ?? "", l.anuncio?.id ?? ""].join("|");

test("os anúncios e uma linha da campanha com o que falta para o total", () => {
  const linhas = linhasDoGasto(
    [anuncio("3000000001", 10_000_000, { impressoes: 100, cliques: 4 }), anuncio("3000000002", 5_500_000, { impressoes: 50, cliques: 1 })],
    [total(20_000_000, { impressoes: 180, cliques: 6 })],
    [],
  );
  assert.deepEqual(linhas.map((l) => [l.anuncio?.id ?? null, l.conjunto?.id ?? null, l.custo, l.impressoes, l.cliques, l.perdidoPorVerba]), [
    ["3000000001", "2000000001", 10, 100, 4, null],
    ["3000000002", "2000000001", 5.5, 50, 1, null],
    [null, null, 4.5, 30, 1, null],
  ]);
});

test("Performance Max: sem anúncio nenhum, a linha da campanha é o total", () => {
  assert.deepEqual(linhasDoGasto([], [total(12_345_678, { impressoes: 9, cliques: 2 })], []), [
    { dia: DIA, campanha: CAMPANHA, conjunto: null, anuncio: null, custo: 12.35, impressoes: 9, cliques: 2, perdidoPorVerba: null },
  ]);
});

test("arredondamento vira centavo na linha da campanha, até negativo; bateu, a linha não existe", () => {
  // Três de R$ 0,005 viram 0,01 cada; o total é 0,02 (0,015 arredondado).
  const tres = ["1", "2", "3"].map((id) => anuncio(id, 5_000));
  const linhas = linhasDoGasto(tres, [total(15_000)], []);
  assert.equal(linhas.at(-1)?.anuncio, null);
  assert.equal(linhas.at(-1)?.custo, -0.01);
  assert.equal(centavos(linhas), 2);
  assert.equal(linhasDoGasto([anuncio("1", 10_000)], [total(10_000)], []).length, 1);
});

test("a mesma chave em duas linhas vira uma: o upsert do banco não aceita repetida", () => {
  const linhas = linhasDoGasto([anuncio("1", 4_000, { anuncio: e("1", null) }), anuncio("1", 4_000, { cliques: 1 })], [total(8_000)], []);
  assert.deepEqual(linhas.map((l) => [l.anuncio?.nome, l.custo, l.cliques]), [["Nome 1", 0.01, 1], [undefined, 0, -1]]);
});

test("anúncio sem o total da campanha no dia: fica o anúncio, sem linha de diferença", () => {
  const linhas = linhasDoGasto([anuncio("1", 10_000_000)], [total(7_000_000, { dia: "2026-12-19" })], []);
  assert.deepEqual(linhas.map((l) => [l.dia, l.anuncio?.id ?? null, l.custo]), [[DIA, "1", 10], ["2026-12-19", null, 7]]);
});

test("buscas perdidas: em porcento, só na linha da campanha, que passa a existir por elas", () => {
  const bate = linhasDoGasto([anuncio("1", 10_000)], [total(10_000)], [{ dia: DIA, campanha: CAMPANHA, parte: 0.123456 }]);
  assert.deepEqual(bate.map((l) => [l.anuncio?.id ?? null, l.custo, l.perdidoPorVerba]), [["1", 0.01, null], [null, 0, 12.35]]);

  const semTotal = linhasDoGasto([], [], [{ dia: DIA, campanha: CAMPANHA, parte: 0.9001 }, { dia: "2026-12-19", campanha: CAMPANHA, parte: 1.5 }]);
  assert.deepEqual(semTotal.map((l) => [l.dia, l.custo, l.impressoes, l.perdidoPorVerba]), [[DIA, 0, 0, 90.01], ["2026-12-19", 0, 0, 100]]);
});

test("com dados ao acaso: soma igual ao total até o centavo, e nenhuma chave repetida", () => {
  let semente = 7;
  const sorte = (n: number) => (semente = (semente * 48_271) % 2_147_483_647) % n;
  for (let vez = 0; vez < 300; vez++) {
    const anuncios: LinhaDeAnuncio[] = [];
    const totais: TotalDaCampanha[] = [];
    for (const dia of ["2026-12-19", DIA]) {
      for (const id of ["1", "2", "3"]) {
        const campanha = e(id);
        let soma = 0;
        for (let i = sorte(12); i > 0; i--) {
          const custoMicros = sorte(90_000_000);
          soma += custoMicros;
          anuncios.push({ dia, campanha, conjunto: e(String(sorte(2))), anuncio: e(String(sorte(5))), custoMicros, impressoes: sorte(99), cliques: sorte(9) });
        }
        totais.push({ dia, campanha, custoMicros: soma + sorte(3) * sorte(50_000_000), impressoes: sorte(999), cliques: sorte(99) });
      }
    }
    const linhas = linhasDoGasto(anuncios, totais, []);
    assert.equal(new Set(linhas.map(chave)).size, linhas.length);
    for (const t of totais) {
      const dela = linhas.filter((l) => l.dia === t.dia && l.campanha.id === t.campanha.id);
      assert.equal(centavos(dela), Math.round(t.custoMicros / 10_000));
      assert.equal(dela.reduce((s, l) => s + l.impressoes, 0), t.impressoes);
      assert.equal(dela.reduce((s, l) => s + l.cliques, 0), t.cliques);
    }
  }
});

const conversas = (linhas: LinhaDeGasto[]) => linhas.map((l) => [l.anuncio?.id ?? null, l.conversas]);

test("conversas: cada anúncio com as suas e a campanha com o resto do total, até negativo", () => {
  const anuncios = [anuncio("1", 10_000, { conversas: 5 }), anuncio("2", 10_000, { conversas: 3 })];
  assert.deepEqual(conversas(linhasDoGasto(anuncios, [total(20_000, { conversas: 10 })], [])), [["1", 5], ["2", 3], [null, 2]]);
  const menos = linhasDoGasto(anuncios, [total(20_000, { conversas: 7 })], []);
  assert.deepEqual(conversas(menos), [["1", 5], ["2", 3], [null, -1]]);
  assert.equal(menos.reduce((s, l) => s + l.conversas!, 0), 7);
});

test("conversas desconhecidas: do anúncio ficam fora da conta; do total, a campanha fica sem", () => {
  const anuncios = [anuncio("1", 10_000, { conversas: null }), anuncio("2", 10_000, { conversas: 3 })];
  assert.deepEqual(conversas(linhasDoGasto(anuncios, [total(30_000, { conversas: 10 })], [])), [["1", null], ["2", 3], [null, 7]]);
  assert.deepEqual(conversas(linhasDoGasto(anuncios, [total(30_000, { conversas: null })], [])), [["1", null], ["2", 3], [null, null]]);
});

test("conversas sozinhas, mesmo negativas, mantêm a linha da campanha", () => {
  const um = [anuncio("1", 10_000, { conversas: 2 })];
  for (const [doTotal, resto] of [[6, 4], [1, -1]]) {
    const linhas = linhasDoGasto(um, [total(10_000, { conversas: doTotal })], []);
    assert.deepEqual(linhas.map((l) => [l.anuncio?.id ?? null, l.custo, l.conversas]), [["1", 0.01, 2], [null, 0, resto]]);
  }
  assert.equal(linhasDoGasto(um, [total(10_000, { conversas: 2 })], []).length, 1);
});

test("conversas da mesma chave somam; uma desconhecida deixa a soma desconhecida", () => {
  const soma = (a: number | null, b: number | null) =>
    linhasDoGasto([anuncio("1", 10_000, { conversas: a }), anuncio("1", 10_000, { conversas: b })], [], [])[0].conversas;
  assert.deepEqual([soma(2, 3), soma(null, 3), soma(2, null)], [5, null, null]);
});

test("sem conversas na entrada (Google), a saída não tem o campo", () => {
  const linhas = linhasDoGasto([anuncio("1", 10_000), anuncio("1", 10_000)], [total(50_000)], [{ dia: DIA, campanha: CAMPANHA, parte: 0.5 }]);
  assert.equal(linhas.length, 2);
  assert.ok(linhas.every((l) => !("conversas" in l)));
});
