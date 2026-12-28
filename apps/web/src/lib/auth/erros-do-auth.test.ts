import assert from "node:assert/strict";
import { test } from "node:test";

import {
  JANELA_DA_RECUPERACAO_S,
  MENSAGEM_DE_LIMITE,
  linkDeRecuperacaoFalhou,
  mensagemDaNovaSenha,
  mensagemDoNovoEmail,
  metodosDoToken,
  sessaoDeRecuperacao,
  tipoDaFalhaDeLogin,
} from "./erros-do-auth";

test("login: limite do Supabase não vira 'senha incorreta'", () => {
  // Mutante: tratar todo erro como credencial — era o que o login fazia, e o
  // lojista barrado pelo teto de tentativas ficava trocando a senha certa.
  assert.equal(tipoDaFalhaDeLogin({ status: 429, code: "over_request_rate_limit" }), "limite");
  assert.equal(tipoDaFalhaDeLogin({ status: 400, code: "invalid_credentials" }), "credencial");
  assert.equal(tipoDaFalhaDeLogin({ status: 400, code: "email_not_confirmed" }), "credencial");
  // Rede caída (supabase-js devolve status 0) e Auth fora do ar não são culpa da senha.
  assert.equal(tipoDaFalhaDeLogin({ status: 0 }), "indisponivel");
  assert.equal(tipoDaFalhaDeLogin({ status: 500 }), "indisponivel");
  assert.equal(tipoDaFalhaDeLogin({}), "indisponivel");
});

test("nova senha: erros do Supabase saem em português", () => {
  assert.equal(mensagemDaNovaSenha({ code: "same_password" }), "A senha nova precisa ser diferente da atual.");
  assert.match(mensagemDaNovaSenha({ code: "weak_password" }), /fácil de adivinhar/);
  assert.equal(mensagemDaNovaSenha({ status: 429 }), MENSAGEM_DE_LIMITE);
  // O texto cru do supabase-js (em inglês) nunca chega na tela.
  assert.equal(mensagemDaNovaSenha({ message: "Auth session missing!" }), "Não foi possível salvar a senha. Tente de novo.");
});

test("novo e-mail: endereço de outra conta e limite de envio saem em português", () => {
  assert.equal(mensagemDoNovoEmail({ status: 422, code: "email_exists" }), "Este e-mail já é usado por outra conta.");
  assert.equal(mensagemDoNovoEmail({ status: 400, code: "validation_failed" }), "E-mail inválido.");
  // Teto de envio de e-mail do Supabase (429): não é culpa do endereço digitado.
  assert.equal(mensagemDoNovoEmail({ status: 429, code: "over_email_send_rate_limit" }), MENSAGEM_DE_LIMITE);
  assert.equal(mensagemDoNovoEmail({ status: 500 }), "Não foi possível trocar o e-mail. Tente de novo.");
});

test("link de recuperação vencido ou já usado é reconhecido pelo hash", () => {
  // O Supabase devolve o erro no fragmento: o supabase-js engole e a página
  // seguia mostrando o formulário de um link que já não vale.
  assert.equal(
    linkDeRecuperacaoFalhou("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired"),
    true,
  );
  assert.equal(linkDeRecuperacaoFalhou("#error_code=otp_expired"), true);
  assert.equal(linkDeRecuperacaoFalhou("?error=access_denied"), true);
  assert.equal(linkDeRecuperacaoFalhou("#access_token=abc&type=recovery"), false);
  assert.equal(linkDeRecuperacaoFalhou(""), false);
});

test("sessão comum do navegador não libera o formulário de nova senha", () => {
  // Mutante: aceitar qualquer sessão (era o getSession() da tela). O login por
  // senha e o Google deixam sessão no localStorage, e /reset-password é pública:
  // quem pegasse o aparelho com a conta aberta definia senha nova sem a atual e
  // com ela passava no PATCH /api/auth/account para trocar o e-mail.
  const agora = 1_800_000_000;
  assert.equal(sessaoDeRecuperacao([{ method: "password", timestamp: agora - 30 }], agora), false);
  assert.equal(sessaoDeRecuperacao([{ method: "oauth", timestamp: agora - 30 }], agora), false);
  assert.equal(sessaoDeRecuperacao([{ method: "password", timestamp: agora - 30 }, { method: "mfa/totp", timestamp: agora }], agora), false);
  assert.equal(sessaoDeRecuperacao([], agora), false);

  // O link do e-mail no fluxo implícito, que é o nosso: o Supabase grava "otp", e não "recovery" (visto no Auth 2.197).
  assert.equal(sessaoDeRecuperacao([{ method: "otp", timestamp: agora - 60 }], agora), true);
  assert.equal(sessaoDeRecuperacao([{ method: "otp", timestamp: agora - JANELA_DA_RECUPERACAO_S - 1 }], agora), false);

  // Só a sessão aberta pelo link de recuperação, enquanto o link ainda valeria.
  assert.equal(sessaoDeRecuperacao([{ method: "recovery", timestamp: agora - 60 }], agora), true);
  assert.equal(sessaoDeRecuperacao([{ method: "recovery", timestamp: agora - JANELA_DA_RECUPERACAO_S }], agora), true);
  // Sessão de recuperação antiga que ficou no aparelho (o refresh mantém o amr).
  assert.equal(sessaoDeRecuperacao([{ method: "recovery", timestamp: agora - JANELA_DA_RECUPERACAO_S - 1 }], agora), false);
  // Formato RFC 8176 (só com hook customizado de token): sem horário, não prova que é recente.
  assert.equal(sessaoDeRecuperacao(["recovery"], agora), false);
});

test("métodos do token: lê o amr em base64url, com acento no meio, e token ilegível não tem nenhum", () => {
  const amr = [{ method: "otp", timestamp: 1 }];
  const corpo = Buffer.from(JSON.stringify({ amr, user_metadata: { name: "Conceição ÿ?>" } })).toString("base64url");
  assert.deepEqual(metodosDoToken(`x.${corpo}.y`), amr);
  for (const ruim of ["", "a", "x.%%%.y", `x.${Buffer.from("{}").toString("base64url")}.y`]) assert.deepEqual(metodosDoToken(ruim), []);
});
