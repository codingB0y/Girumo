import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { guardarPlano, lerPlanoGuardado, planoDaLetra, planoInicial } from "./plano-escolhido";

const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

function usarStorage(get: () => unknown): void {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get });
}

function storageDeMemoria() {
  const dados = new Map<string, string>();
  return {
    getItem: (k: string) => dados.get(k) ?? null,
    setItem: (k: string, v: string) => void dados.set(k, v),
  };
}

afterEach(() => {
  if (original) Object.defineProperty(globalThis, "localStorage", original);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

describe("planoDaLetra", () => {
  it("aceita P e M, em qualquer caixa", () => {
    assert.equal(planoDaLetra("p")?.code, "ESSENCIAL");
    assert.equal(planoDaLetra("M")?.code, "GROWTH");
  });

  it("não aceita o G, que é fechado com a gente, nem lixo", () => {
    for (const letra of ["g", "G", "xx", "", "ESSENCIAL", null, undefined]) {
      assert.equal(planoDaLetra(letra), null, `letra ${String(letra)}`);
    }
  });
});

describe("guardarPlano e lerPlanoGuardado", () => {
  it("devolve o código guardado", () => {
    const storage = storageDeMemoria();
    usarStorage(() => storage);
    assert.equal(lerPlanoGuardado(), null);
    guardarPlano("ESSENCIAL");
    assert.equal(lerPlanoGuardado(), "ESSENCIAL");
  });

  it("não quebra com o armazenamento bloqueado", () => {
    usarStorage(() => {
      throw new Error("SecurityError");
    });
    assert.doesNotThrow(() => guardarPlano("GROWTH"));
    assert.equal(lerPlanoGuardado(), null);
  });

  it("não quebra quando só a escrita é recusada (Safari privado)", () => {
    usarStorage(() => ({
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    }));
    assert.doesNotThrow(() => guardarPlano("GROWTH"));
  });
});

describe("planoInicial", () => {
  const lista = [{ code: "ESSENCIAL" }, { code: "GROWTH" }, { code: "PERFORMANCE_MAX" }];

  it("abre no guardado, se estiver na lista", () => {
    assert.equal(planoInicial(lista, "ESSENCIAL"), "ESSENCIAL");
    assert.equal(planoInicial(lista, "PERFORMANCE_MAX"), "PERFORMANCE_MAX");
  });

  it("sem guardado, ou fora da lista, abre no do meio", () => {
    assert.equal(planoInicial(lista, null), "GROWTH");
    assert.equal(planoInicial(lista, "FREE"), "GROWTH");
  });

  it("acompanha lista curta ou vazia", () => {
    assert.equal(planoInicial([{ code: "ESSENCIAL" }], null), "ESSENCIAL");
    assert.equal(planoInicial([], "ESSENCIAL"), null);
  });
});
