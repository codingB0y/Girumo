import assert from "node:assert/strict";
import { test } from "node:test";

import { aceitaSessaoDoEndereco, PRAZO_DA_VOLTA_MS, voltaNoPrazo } from "./sessao-no-endereco";

const AGORA = Date.parse("2026-12-27T12:00:00Z");
const em = (caminho: string) => new URL(`https://app.exemplo.test${caminho}`);
const sessao = { access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: "3600" };
const recuperacao = { ...sessao, type: "recovery" };
const haUmMinuto = String(AGORA - 60_000);

test("a volta do Google só vale se este navegador saiu para lá há menos de 10 minutos", () => {
  // O Supabase dá 5 minutos entre a ida ao Google e a volta: o prazo daqui tem de sobrar.
  assert.ok(PRAZO_DA_VOLTA_MS > 5 * 60_000);
  assert.equal(voltaNoPrazo(haUmMinuto, AGORA), true);
  assert.equal(voltaNoPrazo(String(AGORA), AGORA), true);
  assert.equal(voltaNoPrazo(String(AGORA - PRAZO_DA_VOLTA_MS + 1), AGORA), true);
  for (const marca of [null, "", "0", "lixo", "Infinity", String(AGORA - PRAZO_DA_VOLTA_MS), String(AGORA + PRAZO_DA_VOLTA_MS)]) {
    assert.equal(voltaNoPrazo(marca, AGORA), false, String(marca));
  }
});

test("sessão no endereço: só em /auth/callback com a marca", () => {
  assert.equal(aceitaSessaoDoEndereco(em("/auth/callback"), sessao, haUmMinuto, AGORA), true);
});

test("em qualquer outro caso, não", () => {
  for (const [caminho, params, marca] of [
    ["/auth/callback", sessao, null],
    ["/auth/callback", sessao, String(AGORA - PRAZO_DA_VOLTA_MS)],
    ["/auth/callback", recuperacao, null],
    ["/auth/callback", { error: "access_denied" }, haUmMinuto],
    // O link de recuperação é da página dele, que tem um cliente próprio.
    ["/reset-password", sessao, haUmMinuto],
    ["/reset-password", recuperacao, null],
    ["/reset-password", recuperacao, haUmMinuto],
    ["/painel", sessao, haUmMinuto],
    ["/painel", recuperacao, haUmMinuto],
    ["/login", sessao, haUmMinuto],
    ["/auth/callback/x", sessao, haUmMinuto],
    ["/", sessao, haUmMinuto],
  ] as [string, Record<string, string>, string | null][]) {
    assert.equal(aceitaSessaoDoEndereco(em(caminho), params, marca, AGORA), false, `${caminho} ${JSON.stringify(params)}`);
  }
});
