import assert from "node:assert/strict";
import { test } from "node:test";

import { comGastoDaJornada } from "./gasto-da-jornada";
import type { LinhaRelatorio, RelatorioAnuncios } from "./relatorio-anuncios";

const linha = (campanha: string, cadastros: number, gasto: number | null = null): LinhaRelatorio => ({
  nivel: "campanha", campanha, conjunto: null, anuncio: null, cadastros, foram: 0, entraram: 0, ja_membros: 0, compradores: 0,
  pedidos: 0, vendido: 0, gasto,
});
const RELATORIO: RelatorioAnuncios = {
  periodo: { de: "2026-12-01", ate: "2026-12-20" },
  total: { cadastros: 9, foram: 0, entraram: 0, ja_membros: 0, compradores: 0, pedidos: 0, vendido: 0, gasto: 999 },
  linhas: [linha("id-1", 2, 500), linha("Natal", 7), linha("só à mão antiga", 0, 499)],
  por_origem: [], por_dia: [], fora: { entradas_sem_cadastro: 0, pedidos_sem_origem: 0, vendido_sem_origem: 0 },
};

test("o gasto do funil troca o lançado: um dono por campanha, sobra em linha própria e o total fecha", () => {
  const r = comGastoDaJornada(
    RELATORIO,
    [{ campaign: "Natal", cost: 10 / 3 }, { campaign: "natal", cost: 10 / 3 }, { campaign: "Outra", cost: 10 / 3 }],
    new Map([["id-1", "Natal"]]),
  );
  assert.equal(r.total.gasto, 10);
  // Zero é da mesma campanha: o gasto dela está na linha de cima.
  assert.deepEqual(r.linhas.map((l) => [l.campanha, l.gasto]), [["id-1", 0], ["Natal", 6.67], ["Outra", 3.33]]);
});

test("zero é campanha da conta sem gasto no período; nulo é campanha de que não se sabe o gasto", () => {
  const conjunto: LinhaRelatorio = { ...linha("da-conta", 2), nivel: "conjunto", conjunto: "c" };
  const semCampanha: LinhaRelatorio = { ...linha("", 3), campanha: null };
  const r = comGastoDaJornada(
    { ...RELATORIO, linhas: [linha("da-conta", 2), conjunto, linha("de fora", 4), semCampanha] },
    [{ campaign: "Outra", cost: 5 }],
    new Map([["da-conta", "Campanha da conta"]]),
  );
  assert.deepEqual(r.linhas.map((l) => [l.nivel, l.campanha, l.gasto]), [
    ["campanha", "da-conta", 0], ["conjunto", "da-conta", null], ["campanha", "de fora", null], ["campanha", null, null],
    ["campanha", "Outra", 5],
  ]);
});

test("dois textos da mesma campanha lançada à mão: o gasto fica no de mais cadastros, e o outro leva zero", () => {
  const r = comGastoDaJornada({ ...RELATORIO, linhas: [linha("natal", 2), linha("Natal", 7)] }, [{ campaign: "NATAL", cost: 5 }], new Map());
  assert.deepEqual(r.linhas.map((l) => [l.campanha, l.gasto]), [["natal", 0], ["Natal", 5]]);
});

test("sem gasto nenhum, nada de linha só com o lançamento antigo", () => {
  const r = comGastoDaJornada(RELATORIO, [], new Map());
  assert.equal(r.total.gasto, 0);
  assert.deepEqual(r.linhas.map((l) => l.gasto), [null, null]);
});

test("conversas entram pela mesma chave e pela mesma linha do gasto, sem dividir", () => {
  const r = comGastoDaJornada(
    { ...RELATORIO, linhas: [linha("id-1", 2), linha("Natal", 7), { ...linha("Natal", 7), nivel: "conjunto", conjunto: "c" }] },
    [{ campaign: "Natal", cost: 10 }, { campaign: "Outra", cost: 5 }],
    new Map([["id-1", "Natal"]]),
    [
      { campaign: "Natal", conversations: 12 },
      { campaign: " natal ", conversations: -2 },
      { campaign: "Só conversa", conversations: 4 },
      { campaign: "Sobra", conversations: -3 },
    ],
  );
  assert.deepEqual(r.linhas.map((l) => [l.nivel, l.campanha, l.gasto, l.conversas]), [
    ["campanha", "id-1", 0, 0],
    ["campanha", "Natal", 10, 10],
    ["conjunto", "Natal", null, undefined],
    ["campanha", "Outra", 5, 0],
    ["campanha", "Só conversa", null, 4],
  ]);
  assert.equal(r.total.conversas, 14, "a soma negativa de uma campanha conta zero");
  assert.equal(r.total.cadastros, 9);
});

test("sem conversa nenhuma no período, o relatório sai igual ao de sempre", () => {
  const gastos = [{ campaign: "Natal", cost: 10 }];
  const antes = comGastoDaJornada(RELATORIO, gastos, new Map());
  for (const conversas of [[], [{ campaign: "Natal", conversations: -1 }, { campaign: "X", conversations: 0 }]]) {
    assert.equal(JSON.stringify(comGastoDaJornada(RELATORIO, gastos, new Map(), conversas)), JSON.stringify(antes));
  }
});
