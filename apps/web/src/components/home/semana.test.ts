import assert from "node:assert/strict";
import { test } from "node:test";

import { folhaDaSemana } from "./semana";

const DIA_MS = 86_400_000;

test("a folha tem três semanas de segunda a domingo, e a do meio é a da montagem", () => {
  const { mes, ano, dias } = folhaDaSemana(new Date("2026-12-26T15:00:00Z"));
  assert.equal(`${mes} ${ano}`, "Janeiro 2027");
  assert.deepEqual(dias.map(({ dia }) => dia), [28, 29, 30, 31, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
  assert.deepEqual(
    dias.filter(({ tarefa }) => tarefa).map(({ dia, tarefa }) => `${dia} ${tarefa}`),
    [
      "4 Link único dos grupos",
      "5 Página do grupo e bio",
      "6 Bling ligado",
      "7 Instagram ligado",
      "8 Posts da semana na agenda",
      "9 Acesso da vendedora",
      "11 Você confere e dá o ok",
    ],
  );
});

test("em qualquer dia do ano a montagem começa numa segunda, de 8 a 14 dias à frente", () => {
  for (let i = 0; i < 400; i++) {
    const agora = new Date(Date.UTC(2027, 0, 1, 15) + i * DIA_MS);
    const primeira = folhaDaSemana(agora).dias.find(({ tarefa }) => tarefa)!;
    const inicio = new Date(`${primeira.chave}T12:00:00Z`);
    assert.equal(inicio.getUTCDay(), 1, agora.toISOString());
    const faltam = Math.round((inicio.getTime() - Date.parse(`${agora.toISOString().slice(0, 10)}T12:00:00Z`)) / DIA_MS);
    assert.ok(faltam >= 8 && faltam <= 14, `${agora.toISOString()}: ${faltam}`);
  }
});

test("o dia é o de Brasília: domingo às 22h ainda não é segunda", () => {
  // 03/01/2027 22h em Brasília já é 04/01 em UTC.
  assert.equal(folhaDaSemana(new Date("2027-01-04T01:00:00Z")).dias[7].chave, "2027-01-11");
  assert.equal(folhaDaSemana(new Date("2027-01-04T04:00:00Z")).dias[7].chave, "2027-01-18");
});
