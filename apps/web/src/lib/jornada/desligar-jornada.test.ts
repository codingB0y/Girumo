import assert from "node:assert/strict";
import { test } from "node:test";

import { desligarJornada, type DepsDoDesligar } from "./desligar-jornada";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";

function mundo(falha: Partial<Record<"desligar" | "esquecer" | "invalidar", boolean>> = {}) {
  const feito: string[] = [];
  const passo = (nome: keyof typeof falha) => (t: string) => {
    feito.push(`${nome} ${t}`);
    if (falha[nome]) throw new Error(`falhou ${nome}`);
  };
  const deps: DepsDoDesligar = {
    desligar: async (t) => passo("desligar")(t),
    esquecer: passo("esquecer"),
    invalidar: passo("invalidar"),
  };
  return { feito, deps };
}

const TODOS = [`desligar ${LOJA}`, `esquecer ${LOJA}`, `invalidar ${LOJA}`];

test("desliga o interruptor, esquece o cache em memória e invalida o site", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const w = mundo();
  assert.equal(await desligarJornada(LOJA, w.deps), true);
  assert.deepEqual(w.feito, TODOS);
  assert.equal(erros.mock.callCount(), 0);
});

test("um passo que falha não impede os outros, nada lança, e o console diz a loja", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  for (const passo of ["desligar", "esquecer", "invalidar"] as const) {
    erros.mock.resetCalls();
    const w = mundo({ [passo]: true });
    assert.equal(await desligarJornada(LOJA, w.deps), false, passo);
    assert.deepEqual(w.feito, TODOS, passo);
    assert.equal(erros.mock.callCount(), 1, passo);
    assert.match(String(erros.mock.calls[0].arguments[0]), new RegExp(`${LOJA}.*falhou ${passo}`), passo);
  }
});
