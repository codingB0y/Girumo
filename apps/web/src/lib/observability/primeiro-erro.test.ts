import assert from "node:assert/strict";
import { test } from "node:test";

import { noPrimeiroErro } from "./primeiro-erro";

function pagina() {
  const alvo = new EventTarget();
  const avisos: unknown[] = [];
  noPrimeiroErro(alvo, (erro) => avisos.push(erro));
  return {
    avisos,
    dispara: (tipo: string, dados: object) => alvo.dispatchEvent(Object.assign(new Event(tipo), dados)),
  };
}

test("o primeiro erro avisa, e só ele: depois quem escuta é o próprio coletor", () => {
  const { avisos, dispara } = pagina();
  const erro = new Error("quebrou");
  dispara("error", { error: erro });
  dispara("error", { error: new Error("de novo") });
  dispara("unhandledrejection", { reason: new Error("e de novo") });
  assert.deepEqual(avisos, [erro]);
});

test("promessa que falha sem ninguém tratar também avisa", () => {
  const { avisos, dispara } = pagina();
  dispara("unhandledrejection", { reason: "sem internet" });
  assert.deepEqual(avisos, ["sem internet"]);
});

test("erro de script de fora vem sem o objeto: não avisa, e o nosso ainda é ouvido", () => {
  const { avisos, dispara } = pagina();
  dispara("error", { error: null, message: "Script error." });
  assert.deepEqual(avisos, []);
  const erro = new Error("nosso");
  dispara("error", { error: erro });
  assert.deepEqual(avisos, [erro]);
});
