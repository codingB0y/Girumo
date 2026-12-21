import assert from "node:assert/strict";
import { test } from "node:test";

import { contextoDoRefreshGoogle, linhaParaSalvar } from "./googleads-conexoes";

const C = { refreshTokenEnc: "v1.selado", email: "pessoa@exemplo.com.br", conectadaPor: "usuario-1" };
const AGORA = new Date("2026-12-20T12:00:00Z");

test("primeira conexão: sem conta escolhida", () => {
  const l = linhaParaSalvar("loja-a", null, C, AGORA);
  assert.deepEqual(l, {
    tenant_id: "loja-a",
    status: "ativa",
    refresh_token_enc: "v1.selado",
    account_email: "pessoa@exemplo.com.br",
    customer_id: null,
    login_customer_id: null,
    customer_name: null,
    last_error: null,
    connected_by: "usuario-1",
    updated_at: AGORA.toISOString(),
  });
});

test("reconectar com o mesmo e-mail mantém a conta escolhida (colunas fora do payload)", () => {
  const l = linhaParaSalvar("loja-a", { email: "Pessoa@Exemplo.com.br" }, C, AGORA);
  for (const k of ["customer_id", "login_customer_id", "customer_name"]) assert.ok(!(k in l), k);
  assert.equal(l.status, "ativa");
  assert.equal(l.last_error, null);
});

test("reconectar com outro e-mail zera a conta escolhida", () => {
  const l = linhaParaSalvar("loja-a", { email: "outra@exemplo.com.br" }, C, AGORA);
  assert.equal(l.customer_id, null);
  assert.equal(l.login_customer_id, null);
  assert.equal(l.customer_name, null);
});

test("e-mail desconhecido (id_token sem e-mail) também zera: não dá para provar que é o mesmo login", () => {
  const l = linhaParaSalvar("loja-a", { email: "pessoa@exemplo.com.br" }, { ...C, email: null }, AGORA);
  assert.equal(l.customer_id, null);
});

test("contexto do selo é por loja", () => {
  assert.equal(contextoDoRefreshGoogle("loja-a"), "googleads:loja-a:refresh");
});
