import assert from "node:assert/strict";
import { test } from "node:test";

import { corpoDosAjustes, corpoDaPagina, lerTelefones, textoDaChave } from "./ajustes";

test("telefone em qualquer formato vira a chave, sem repetir, e a chave salva continua igual", () => {
  const r = lerTelefones(["+55 (11) 90000-0000", "11 0000-0000", "1100000000", "(21) 3333-4444"]);
  assert.deepEqual(r, { ok: true, chaves: ["1100000000", "2133334444"] });
});

test("número torto diz a posição e nunca repete o que foi digitado", () => {
  const r = lerTelefones(["11 90000-0000", "12345"]);
  assert.deepEqual(r, { ok: false, posicao: 2 });
});

test("textoDaChave", () => {
  assert.equal(textoDaChave("1100000000"), "(11) 0000-0000");
});

test("corpo dos ajustes: campo a mais, lista grande e funil torto são recusados", () => {
  const funil = { chave: "f_natal", nome: "Natal", paginas: ["loja-exemplo.com.br/natal"] };
  assert.ok(corpoDosAjustes.safeParse({ dominios: ["a.com.br"], funis: [funil] }).success);
  for (const corpo of [
    {},
    { tenant_id: "x", dominios: [] },
    { chave: "gs_x" },
    { dominios: Array(21).fill("a.com.br") },
    { checkout: Array(6).fill("a.com.br") },
    { telefones: Array(31).fill("11900000000") },
    { funis: Array(6).fill(funil) },
    { funis: [funil, funil] },
    { funis: [{ ...funil, chave: "natal" }] },
    { funis: [{ ...funil, extra: 1 }] },
    { funis: [{ ...funil, nome: "  " }] },
    { funis: [{ ...funil, paginas: ["sem-caminho"] }] },
    { funis: [{ ...funil, paginas: ["a.com.br/x?y=1"] }] },
  ]) {
    assert.equal(corpoDosAjustes.safeParse(corpo).success, false, JSON.stringify(corpo).slice(0, 80));
  }
});

test("corpo da página: pede o que mudar, e nada além", () => {
  const p = { host: "loja-exemplo.com.br", caminho: "/oferta" };
  assert.ok(corpoDaPagina.safeParse({ ...p, funil: "vip" }).success);
  assert.ok(corpoDaPagina.safeParse({ ...p, ignorada: true }).success);
  assert.ok(corpoDaPagina.safeParse({ ...p, formulario: "desligado" }).success);
  for (const corpo of [p, { ...p, funil: "f_natal" }, { ...p, formulario: "achado" }, { ...p, ignorada: true, source: "auto" }]) {
    assert.equal(corpoDaPagina.safeParse(corpo).success, false, JSON.stringify(corpo));
  }
});
