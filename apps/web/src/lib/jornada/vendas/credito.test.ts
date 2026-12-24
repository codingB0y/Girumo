import assert from "node:assert/strict";
import { test } from "node:test";

import { criarTarefaCredito, type DepsDoCredito } from "./credito";
import type { ContextoDaTarefa } from "./rodada";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const AGORA = new Date("2026-12-24T12:00:00Z");

function mundo(o: { fila?: string[][]; semana?: string[]; gravadas?: number } = {}) {
  const creditadas: string[][] = [];
  const estados: Record<string, unknown>[] = [];
  const desdes: Date[] = [];
  const fila = [...(o.fila ?? [])];
  const deps: DepsDoCredito = {
    paraCreditar: async () => fila.shift() ?? [],
    creditar: async (_t, ids) => { creditadas.push(ids); return o.gravadas ?? ids.length; },
    vendasDesde: async (_t, desde, depois, limite) => {
      desdes.push(desde);
      return (o.semana ?? []).filter((id) => !depois || id > depois.id).slice(0, limite).map((id) => ({ id, em: "2026-12-20T00:00:00+00:00" }));
    },
  };
  const rodar = (estado: Record<string, unknown> = { dia: "2026-12-24" }, acabou = () => false, agora = AGORA) => {
    const c: ContextoDaTarefa = { tenantId: LOJA, agora, cursor: null, estado, acabou, avancar: async (_c, e) => void estados.push(e ?? {}) };
    return criarTarefaCredito(deps).rodar(c);
  };
  return { rodar, creditadas, estados, desdes };
}

test("credita as novas até a fila acabar", async () => {
  const m = mundo({ fila: [["a", "b"], ["c"]] });
  assert.deepEqual(await m.rodar(), { feitas: 3, aviso: null });
  assert.deepEqual(m.creditadas, [["a", "b"], ["c"]]);
  assert.equal(m.desdes.length, 0, "a semana já foi refeita hoje");
});

test("venda que não sai da fila não prende a rodada", async () => {
  const m = mundo({ fila: [["a"], ["a"], ["a"], ["a"]], gravadas: 0 });
  await m.rodar();
  assert.equal(m.creditadas.length, 1);
});

test("a última semana é refeita uma vez por dia, no dia de São Paulo", async () => {
  const m = mundo({ semana: ["a", "b"] });
  await m.rodar({ dia: "2026-12-23" });
  assert.deepEqual(m.creditadas, [["a", "b"]]);
  assert.equal(m.desdes[0].toISOString(), "2026-12-17T12:00:00.000Z");
  assert.deepEqual(m.estados.at(-1), { dia: "2026-12-24" });
  // 01:00 UTC do dia 25 ainda é dia 24 em São Paulo.
  const cedo = mundo({ semana: ["a"] });
  await cedo.rodar({ dia: "2026-12-24" }, () => false, new Date("2026-12-25T01:00:00Z"));
  assert.deepEqual(cedo.creditadas, []);
});

test("sem prazo no meio da semana: guarda onde parou e continua de lá", async () => {
  const semana = Array.from({ length: 250 }, (_, i) => `v${String(i).padStart(3, "0")}`);
  const m = mundo({ semana });
  let n = 0;
  await m.rodar({ dia: "2026-12-23" }, () => n++ >= 3);
  assert.equal(m.creditadas.flat().length, 200);
  const parou = m.estados.at(-1) ?? {};
  assert.equal(parou.dia, "2026-12-23");
  const depois = mundo({ semana });
  await depois.rodar(parou);
  assert.deepEqual(depois.creditadas.flat(), semana.slice(200));
  assert.deepEqual(depois.estados.at(-1), { dia: "2026-12-24" });
});
