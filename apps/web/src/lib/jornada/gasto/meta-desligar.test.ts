import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { desligarMeta, type DepsDoDesligar } from "./meta-desligar";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";

function mundo(o: { conexao?: boolean; zernio?: boolean; chave?: boolean; banco?: boolean } = {}) {
  const feito: string[] = [];
  const deps: DepsDoDesligar = {
    conexao: async (t) => {
      assert.equal(t, LOJA);
      if (o.banco === false) throw new Error("banco");
      return (o.conexao ?? true) ? { perfil: "perfil1", status: "ativa", escreve: false, contaDosPublicos: null } : null;
    },
    cliente: () => (o.chave === false ? null : { desconectar: async (p) => { if (o.zernio === false) throw new Error("fora"); feito.push(`zernio ${p}`); } }),
    apagarConexao: async () => void feito.push("linha e aviso"),
    apagarAviso: async () => void feito.push("aviso"),
  };
  return { feito, deps };
}

test("desliga na Zernio e apaga a linha; sem conexão não chama nada", async (t) => {
  (t as TestContext).mock.method(console, "error", () => {});
  const ok = mundo();
  assert.equal(await desligarMeta(LOJA, ok.deps), true);
  assert.deepEqual(ok.feito, ["zernio perfil1", "linha e aviso"]);
  const sem = mundo({ conexao: false });
  assert.equal(await desligarMeta(LOJA, sem.deps), true);
  assert.deepEqual(sem.feito, []);
});

test("Zernio fora ou sem chave: a linha fica para tentar de novo, o sino sai, e nada lança", async (t) => {
  (t as TestContext).mock.method(console, "error", () => {});
  for (const o of [{ zernio: false }, { chave: false }]) {
    const w = mundo(o);
    assert.equal(await desligarMeta(LOJA, w.deps), false);
    assert.deepEqual(w.feito, ["aviso"]);
  }
  assert.equal(await desligarMeta(LOJA, mundo({ banco: false }).deps), false);
});
