import assert from "node:assert/strict";
import { test } from "node:test";

import { aceitaSessaoDoEndereco, PRAZO_DA_VOLTA_MS, voltaNoPrazo } from "./sessao-no-endereco";

const AGORA = Date.parse("2026-12-27T12:00:00Z");
const em = (caminho: string) => new URL(`https://app.exemplo.test${caminho}`);
const sessao = { access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: "3600" };
/** Um access token com estes métodos de entrada. O nome acentuado é o que quebra um base64url lido de qualquer jeito. */
const token = (...amr: unknown[]) => `x.${Buffer.from(JSON.stringify({ amr, user_metadata: { name: "Conceição ÿ?>" } })).toString("base64url")}.y`;
const doLink = (idadeMs: number) => ({ ...sessao, type: "recovery", access_token: token({ method: "otp", timestamp: (AGORA - idadeMs) / 1000 }) });
const recuperacao = doLink(60_000);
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

test("sessão no endereço: em /auth/callback com a marca, ou em /reset-password pelo link do e-mail", () => {
  assert.equal(aceitaSessaoDoEndereco(em("/auth/callback"), sessao, haUmMinuto, AGORA), true);
  // O link do e-mail costuma ser aberto em outro aparelho: não depende de marca.
  assert.equal(aceitaSessaoDoEndereco(em("/reset-password"), recuperacao, null, AGORA), true);
});

test("em qualquer outro caso, não", () => {
  for (const [caminho, params, marca] of [
    ["/auth/callback", sessao, null],
    ["/auth/callback", sessao, String(AGORA - PRAZO_DA_VOLTA_MS)],
    ["/auth/callback", recuperacao, null],
    ["/auth/callback", { error: "access_denied" }, haUmMinuto],
    ["/reset-password", sessao, haUmMinuto],
    ["/reset-password", { type: "recovery" }, null],
    // Dizer que é recuperação não basta: o token tem de ser de uma, e recente.
    ["/reset-password", { ...sessao, type: "recovery" }, haUmMinuto],
    ["/reset-password", { ...sessao, type: "recovery", access_token: "x.%%%.y" }, haUmMinuto],
    ["/reset-password", { ...sessao, type: "recovery", access_token: token({ method: "password", timestamp: AGORA / 1000 }) }, haUmMinuto],
    ["/reset-password", doLink(2 * 60 * 60_000), haUmMinuto],
    ["/painel", sessao, haUmMinuto],
    ["/painel", recuperacao, haUmMinuto],
    ["/login", sessao, haUmMinuto],
    ["/auth/callback/x", sessao, haUmMinuto],
    ["/", sessao, haUmMinuto],
  ] as [string, Record<string, string>, string | null][]) {
    assert.equal(aceitaSessaoDoEndereco(em(caminho), params, marca, AGORA), false, `${caminho} ${JSON.stringify(params)}`);
  }
});
