import assert from "node:assert/strict";
import { test } from "node:test";

import { TEXTO_DO_ERRO, validarCampo } from "./campos";

test("nome: 2 a 80 caracteres, sem espaço nas pontas nem dobrado no meio", () => {
  assert.deepEqual(validarCampo("nome", "  Ana   Paula \n"), { ok: true, valor: "Ana Paula" });
  assert.deepEqual(validarCampo("nome", "Jô"), { ok: true, valor: "Jô" });
  assert.deepEqual(validarCampo("nome", "a".repeat(80)), { ok: true, valor: "a".repeat(80) });
  assert.deepEqual(validarCampo("nome", ""), { ok: false, motivo: "vazio" });
  assert.deepEqual(validarCampo("nome", "   "), { ok: false, motivo: "vazio" });
  assert.deepEqual(validarCampo("nome", "A"), { ok: false, motivo: "curto" });
  assert.deepEqual(validarCampo("nome", "a".repeat(81)), { ok: false, motivo: "longo" });
});

test("whatsapp: o valor é o E.164 com +, do jeito que a pessoa digitar", () => {
  for (const digitado of ["(11) 90000-0000", "11900000000", "5511900000000", "+55 11 90000-0000", " 11 9 0000 0000 "]) {
    assert.deepEqual(validarCampo("whatsapp", digitado), { ok: true, valor: "+5511900000000" }, digitado);
  }
  assert.deepEqual(validarCampo("whatsapp", "(11) 3000-0000"), { ok: true, valor: "+551130000000" });
});

test("whatsapp: vazio, curto, longo e DDD que não existe", () => {
  assert.deepEqual(validarCampo("whatsapp", ""), { ok: false, motivo: "vazio" });
  assert.deepEqual(validarCampo("whatsapp", "90000-0000"), { ok: false, motivo: "curto" });
  assert.deepEqual(validarCampo("whatsapp", "meu número"), { ok: false, motivo: "curto" });
  assert.deepEqual(validarCampo("whatsapp", "11 90000-0000 e 11 3000-0000"), { ok: false, motivo: "longo" });
  assert.deepEqual(validarCampo("whatsapp", "(09) 90000-0000"), { ok: false, motivo: "formato" });
  assert.deepEqual(validarCampo("whatsapp", "119000000001"), { ok: false, motivo: "formato" });
});

test("email: minúsculo, até 254, formato x@y.z", () => {
  assert.deepEqual(validarCampo("email", "  Ana@Loja-Exemplo.com.br "), { ok: true, valor: "ana@loja-exemplo.com.br" });
  assert.deepEqual(validarCampo("email", ""), { ok: false, motivo: "vazio" });
  for (const ruim of ["ana", "ana@", "@loja-exemplo.com.br", "ana@loja", "ana @loja-exemplo.com.br", "ana@loja-exemplo.com.br, outra@loja-exemplo.com.br"]) {
    assert.deepEqual(validarCampo("email", ruim), { ok: false, motivo: "formato" }, ruim);
  }
  const longo = `${"a".repeat(245)}@exemplo.com`;
  assert.equal(longo.length, 257);
  assert.deepEqual(validarCampo("email", longo), { ok: false, motivo: "longo" });
});

test("texto: 1 a 500 caracteres, quebra de linha fica", () => {
  assert.deepEqual(validarCampo("texto", "  Quero 3 kits.\nEntrega em Goiânia?  "), { ok: true, valor: "Quero 3 kits.\nEntrega em Goiânia?" });
  assert.deepEqual(validarCampo("texto", "x".repeat(500)), { ok: true, valor: "x".repeat(500) });
  assert.deepEqual(validarCampo("texto", " \n "), { ok: false, motivo: "vazio" });
  assert.deepEqual(validarCampo("texto", "x".repeat(501)), { ok: false, motivo: "longo" });
});

test("todo tipo de campo tem a frase de erro", () => {
  assert.deepEqual(Object.keys(TEXTO_DO_ERRO).sort(), ["email", "nome", "texto", "whatsapp"]);
  for (const frase of Object.values(TEXTO_DO_ERRO)) assert.ok(frase.length > 10 && frase.length <= 120, frase);
});
