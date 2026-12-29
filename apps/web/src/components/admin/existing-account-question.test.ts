import assert from "node:assert/strict";
import { test } from "node:test";

import { comoConferir, historiaDaConta, lojasDaConta } from "./existing-account-question";

const conta = { id: "1", createdAt: "2026-12-12T15:00:00Z", lastSignInAt: null, entered: false, stores: [] };

test("a história da conta, no dia de Brasília", () => {
  // 01:00 UTC do dia 21 ainda é dia 20 aqui.
  assert.equal(historiaDaConta({ ...conta, lastSignInAt: "2026-12-21T01:00:00Z", entered: true }), "Conta aberta em 12/12/2026. Última entrada em 20/12/2026.");
  assert.equal(historiaDaConta({ ...conta, entered: true }), "Conta aberta em 12/12/2026. Já entrou na Girumo.");
  assert.equal(historiaDaConta(conta), "Conta aberta em 12/12/2026. Ninguém entrou nela ainda.");
});

test("as lojas da conta", () => {
  assert.equal(lojasDaConta([]), "Ainda sem loja.");
  assert.equal(lojasDaConta(["Exemplo Um"]), "Loja: Exemplo Um. O painel vai continuar abrindo essa loja.");
  assert.equal(lojasDaConta(["Exemplo Um", "Exemplo Dois"]), "Lojas: Exemplo Um e Exemplo Dois. O painel vai continuar abrindo a mais antiga.");
  assert.equal(lojasDaConta(["A", "B", "C"]), "Lojas: A, B e C. O painel vai continuar abrindo a mais antiga.");
});

test("conta em que ninguém entrou pode ter nascido aqui: a pessoa não saberia dizer que abriu", () => {
  assert.doesNotMatch(comoConferir(true), /nascido aqui/);
  assert.match(comoConferir(false), /pode ter nascido aqui, quando criamos uma loja/);
  for (const entered of [true, false]) assert.match(comoConferir(entered), /use outro e-mail\.$/);
});
