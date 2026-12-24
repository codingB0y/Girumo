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
  assert.deepEqual(r.linhas.map((l) => [l.campanha, l.gasto]), [["id-1", null], ["Natal", 6.67], ["Outra", 3.33]]);
});

test("sem gasto nenhum, nada de linha só com o lançamento antigo", () => {
  const r = comGastoDaJornada(RELATORIO, [], new Map());
  assert.equal(r.total.gasto, 0);
  assert.deepEqual(r.linhas.map((l) => l.gasto), [null, null]);
});
