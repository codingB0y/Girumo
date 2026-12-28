import assert from "node:assert/strict";
import { test } from "node:test";

import { comGastoDaJornada, paresDoRelatorio, type ParLido } from "./gasto-da-jornada";
import type { LinhaRelatorio, RelatorioAnuncios } from "./relatorio-anuncios";

const linha = (campanha: string | null, cadastros: number, muda: Partial<LinhaRelatorio> = {}): LinhaRelatorio => ({
  nivel: "campanha", campanha, conjunto: null, anuncio: null, cadastros, foram: 0, entraram: 0, ja_membros: 0, compradores: 0,
  pedidos: 0, vendido: 0, gasto: null, ...muda,
});
/** A campanha como o banco manda: cada nível (campanha, conjunto e anúncio) soma todos os cadastros dela. */
const campanha = (texto: string | null, conjuntos: Record<string, number>, muda: Partial<LinhaRelatorio> = {}): LinhaRelatorio[] => [
  linha(texto, Object.values(conjuntos).reduce((s, n) => s + n, 0), muda),
  ...Object.entries(conjuntos).map(([conjunto, n]) => linha(texto, n, { nivel: "conjunto", conjunto })),
  ...Object.entries(conjuntos).map(([conjunto, n]) => linha(texto, n, { nivel: "anuncio", conjunto, anuncio: "Vídeo 1" })),
];
const RELATORIO: RelatorioAnuncios = {
  periodo: { de: "2026-12-01", ate: "2026-12-20" },
  total: { cadastros: 9, foram: 0, entraram: 0, ja_membros: 0, compradores: 0, pedidos: 0, vendido: 0, gasto: 999 },
  linhas: [...campanha("id-1", { frio: 2 }, { gasto: 500 }), ...campanha("Natal", { frio: 7 }), linha("só à mão antiga", 0, { gasto: 499 })],
  por_origem: [], por_dia: [], fora: { entradas_sem_cadastro: 0, pedidos_sem_origem: 0, vendido_sem_origem: 0 },
};
const com = (...linhas: LinhaRelatorio[][]): RelatorioAnuncios => ({ ...RELATORIO, linhas: linhas.flat() });
const par = (texto: string, campanha: string | null, numeros = ""): ParLido => ({ numeros, texto, campanha });
const campanhas = (r: RelatorioAnuncios) => r.linhas.filter((l) => l.nivel === "campanha").map((l) => [l.campanha, l.gasto]);

/** Números de conjunto. */
const A = "120210000000000021";
const B = "120210000000000022";

test("o gasto do funil troca o lançado: um dono por campanha, sobra em linha própria e o total fecha", () => {
  const r = comGastoDaJornada(
    RELATORIO,
    [{ campaign: "Natal", cost: 10 / 3 }, { campaign: "natal", cost: 10 / 3 }, { campaign: "Outra", cost: 10 / 3 }],
    [par("id-1", "Natal"), par("Natal", "Natal")],
  );
  assert.equal(r.total.gasto, 10);
  // Zero é da mesma campanha: o gasto dela está na linha de cima.
  assert.deepEqual(campanhas(r), [["id-1", 0], ["Natal", 6.67], ["Outra", 3.33]]);
});

test("zero é campanha da conta sem gasto no período; nulo é campanha de que não se sabe o gasto", () => {
  const r = comGastoDaJornada(
    com(campanha("da-conta", { frio: 2 }), campanha("de fora", { frio: 4 }), campanha(null, { [A]: 3 })),
    [{ campaign: "Outra", cost: 5 }],
    [par("da-conta", "Campanha da conta"), par("de fora", null)],
  );
  assert.deepEqual(campanhas(r), [["da-conta", 0], ["de fora", null], [null, null], ["Outra", 5]]);
  assert.deepEqual(r.linhas.filter((l) => l.nivel !== "campanha" && l.gasto !== null), []);
});

test("dois textos da mesma campanha lançada à mão: o gasto fica no de mais cadastros, mesmo vendendo menos, e o outro leva zero", () => {
  const menor = campanha("natal", { frio: 2 }, { vendido: 90 });
  const maior = campanha("Natal", { frio: 7 });
  const r = (...linhas: LinhaRelatorio[][]) => campanhas(comGastoDaJornada(com(...linhas), [{ campaign: "NATAL", cost: 5 }], []));
  assert.deepEqual(r(menor, maior), [["natal", 0], ["Natal", 5]]);
  assert.deepEqual(r(maior, menor), [["Natal", 5], ["natal", 0]]);
});

test("empate de cadastros: o gasto fica no que mais vendeu e, vendendo igual, no primeiro", () => {
  const empate = (vendidoDaSegunda: number) => comGastoDaJornada(
    com(campanha("natal", { frio: 3 }, { vendido: 50 }), campanha("Natal", { frio: 3 }, { vendido: vendidoDaSegunda })),
    [{ campaign: "Natal", cost: 5 }], [],
  );
  assert.deepEqual(campanhas(empate(51)), [["natal", 0], ["Natal", 5]]);
  assert.deepEqual(campanhas(empate(50)), [["natal", 5], ["Natal", 0]]);
});

test("sem gasto nenhum, nada de linha só com o lançamento antigo nem de campanha que não gastou", () => {
  const r = comGastoDaJornada(RELATORIO, [{ campaign: "Parada", cost: 0 }], []);
  assert.equal(r.total.gasto, 0);
  assert.deepEqual(campanhas(r), [["id-1", null], ["Natal", null]]);
});

test("o número do conjunto acha a campanha da conta que tem outro nome no link, e a linha leva o gasto de todas as dela", () => {
  const r = comGastoDaJornada(
    com(campanha("promo-natal", { [A]: 5, [B]: 3, "Público frio": 1 })),
    [{ campaign: "Natal · quem já comprou", cost: 40 }, { campaign: "Natal · público novo", cost: 20.5 }],
    [par("promo-natal", "Natal · quem já comprou", A), par("promo-natal", "Natal · público novo", B), par("promo-natal", null)],
  );
  assert.deepEqual(campanhas(r), [["promo-natal", 60.5]]);
  assert.equal(r.total.gasto, 60.5);
});

test("campanha em dois textos: o gasto dela fica no que trouxe mais cadastros DELA, e não no maior", () => {
  const r = comGastoDaJornada(
    com(campanha("grande", { [A]: 2, [B]: 8 }), campanha("pequena", { [A]: 5 })),
    [{ campaign: "Do A", cost: 30 }, { campaign: "Do B", cost: 50 }],
    [par("grande", "Do A", A), par("grande", "Do B", B), par("pequena", "Do A", A)],
  );
  assert.deepEqual(campanhas(r), [["grande", 50], ["pequena", 30]]);
});

test("a conta que não conhece nem metade dos cadastros não diz o gasto: o que ela conhece sai em linha própria", () => {
  const conhecidos = (doA: number, doB: number) => comGastoDaJornada(
    com(campanha("promo-natal", { [A]: doA, [B]: doB, "Público frio": 3 })),
    [{ campaign: "Natal", cost: 30 }],
    [par("promo-natal", "Natal", A), par("promo-natal", "Natal", B), par("promo-natal", null)],
  );
  assert.deepEqual(campanhas(conhecidos(1, 1)), [["promo-natal", null], ["Natal", 30]]);
  assert.deepEqual(campanhas(conhecidos(2, 1)), [["promo-natal", 30]]);
});

test("campanha com o mesmo nome do texto não vira segunda linha, nem quando os números levam a outra", () => {
  const r = comGastoDaJornada(
    com(campanha("Natal", { [A]: 4 })),
    [{ campaign: "natal", cost: 10 }, { campaign: "Natal 2", cost: 30 }],
    [par("Natal", "Natal 2", A)],
  );
  assert.deepEqual(campanhas(r), [["Natal", 40]]);
});

test("cadastro que o banco não ligou fica com o gasto lançado à mão com o nome do link", () => {
  const r = comGastoDaJornada(
    com(campanha("Natal", { [A]: 2, "Público frio": 2 })),
    [{ campaign: "natal", cost: 10 }],
    [par("Natal", null, A), par("Natal", null)],
  );
  assert.deepEqual(campanhas(r), [["Natal", 10]]);
});

test("conversas entram pela mesma chave e pela mesma linha do gasto, sem dividir", () => {
  const r = comGastoDaJornada(
    com(campanha("id-1", { frio: 2 }), campanha("Natal", { frio: 7 })),
    [{ campaign: "Natal", cost: 10 }, { campaign: "Outra", cost: 5 }],
    [par("id-1", "Natal"), par("Natal", "Natal")],
    [
      { campaign: "Natal", conversations: 12 },
      { campaign: " natal ", conversations: -2 },
      { campaign: "Só conversa", conversations: 4 },
      { campaign: "Sobra", conversations: -3 },
    ],
  );
  assert.deepEqual(r.linhas.filter((l) => l.nivel === "campanha").map((l) => [l.campanha, l.gasto, l.conversas]), [
    ["id-1", 0, 0], ["Natal", 10, 10], ["Outra", 5, 0], ["Só conversa", null, 4],
  ]);
  assert.deepEqual(r.linhas.filter((l) => l.nivel !== "campanha" && ("conversas" in l || l.gasto !== null)), []);
  assert.equal(r.total.conversas, 14, "a soma negativa de uma campanha conta zero");
  assert.equal(r.total.cadastros, 9);
});

test("campanha da conta só com conversas, achada pelo nome do link: a linha é uma só", () => {
  const r = comGastoDaJornada(com(campanha("Chama", { frio: 2 })), [], [par("Chama", null)], [{ campaign: "chama", conversations: 6 }]);
  assert.deepEqual(r.linhas.filter((l) => l.nivel === "campanha").map((l) => [l.campanha, l.conversas]), [["Chama", 6]]);
});

test("sem conversa nenhuma no período, o relatório sai igual ao de sempre", () => {
  const gastos = [{ campaign: "Natal", cost: 10 }];
  const antes = comGastoDaJornada(RELATORIO, gastos, []);
  for (const conversas of [[], [{ campaign: "Natal", conversations: -1 }, { campaign: "X", conversations: 0 }]]) {
    assert.equal(JSON.stringify(comGastoDaJornada(RELATORIO, gastos, [], conversas)), JSON.stringify(antes));
  }
});

test("o banco é perguntado uma vez por par de números e texto, e nada de quem veio sem campanha", () => {
  const anuncio = "120210000000000031";
  const linhas = [
    ...campanha("promo", { [A]: 2, "Público frio": 1, "Público quente": 1 }),
    linha("promo", 1, { nivel: "anuncio", conjunto: A, anuncio: `Vídeo 2|${anuncio}` }),
    ...campanha("Promo", { [A]: 1 }),
    ...campanha(null, { [B]: 3 }),
  ];
  assert.deepEqual(paresDoRelatorio(linhas), [
    { numeros: A, texto: "promo" }, { numeros: "", texto: "promo" }, { numeros: `${anuncio}|${A}`, texto: "promo" }, { numeros: A, texto: "Promo" },
  ]);
});
