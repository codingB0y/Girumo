import assert from "node:assert/strict";
import { test } from "node:test";

import { lerContato, type PacoteDeContato } from "../pacote";
import { G, S, S2 } from "./falsos";
import { contatoDosCampos, corpoDoContato, idDoEnvio, telefoneDoValor, type Campo } from "./formulario-contato";

/** O que sai de cada formulário. A página de verdade (visível, rótulo, envio) é do e2e. */

const campo = (sinais: string, valor: string, tipo = "text", perto = ""): Campo => ({ sinais, valor, tipo, perto: () => perto });
const CEL = "(11) 90000-0000";
/** Passa nos dígitos de conferência e tem forma de celular. */
const CPF_COM_CARA_DE_CELULAR = "11900000083";

test("telefone como a pessoa escreve; o que não é telefone do Brasil fica de fora", () => {
  for (const v of [CEL, "11900000000", "+55 11 90000-0000", "+5511900000000", "5511900000000", " 11 90000 0000", "(11)90000.0000", "11 90000\u20130000"]) {
    assert.equal(telefoneDoValor(v), "11900000000", v);
  }
  assert.equal(telefoneDoValor("(11) 3000-0000"), "1130000000");
  for (const v of ["900000000", "1190000", "119000000001", "+1 415 555 2671", "123.456.789-09", "12345678909", "01900000000", "11 90000-0000 ramal 2", "4111 1111 1111 1111", "5511 9000 0000 0000", "12.345.678/0001-95", ""]) {
    assert.equal(telefoneDoValor(v), null, v);
  }
});

test("o campo diz que é telefone: tipo, autocomplete, nome ou rótulo", () => {
  for (const c of [
    campo("telefone", CEL), campo("userPhone", CEL), campo("tel-national", CEL), campo("contato[fone]", CEL), campo("Seu WhatsApp com DDD", CEL),
    campo("customerCelular1", CEL), campo("Telefone (com código de área)", CEL), campo("field_3", CEL, "tel"), campo("E-mail ou telefone", CEL),
  ]) {
    assert.deepEqual(contatoDosCampos([c]), { t: "+5511900000000" }, c.sinais);
  }
});

test("sem sinal claro, ou com qualquer sinal de outra coisa, não é lido", () => {
  for (const s of [
    "campo_7", "Número", "cpf", "CPF ou telefone", "Telefone ou CPF/CNPJ", "numcpf", "CPFCliente", "documento", "rg", "Telefone do cartão", "cardNumber phone",
    "cc-number tel", "senha telefone", "phone_code", "Código recebido no celular", "sms phone", "one-time-code tel", "Chave Pix (celular)", "conta telefone",
    "telefone de um amigo", "Telefone para recado", "Contato de emergência telefone", "Quem indicou? WhatsApp", "endereço telefone", "cep celular", "nao preencha telefone",
  ]) {
    assert.deepEqual(contatoDosCampos([campo(s, CEL)]), {}, s);
  }
  for (const s of ["cpf", "CEP", "Número da casa", "código", "Cartão de crédito", "otp"]) assert.deepEqual(contatoDosCampos([campo(s, CEL, "tel")]), {}, s);
});

test("`type=tel` sem nome que ajude: o texto em volta e os dígitos do CPF decidem", () => {
  assert.deepEqual(contatoDosCampos([campo("field_3", CEL, "tel", "Seus dados")]), { t: "+5511900000000" });
  assert.deepEqual(contatoDosCampos([campo("field_3", CEL, "tel", "CPF *")]), {});
  assert.deepEqual(contatoDosCampos([campo("field_3", CEL, "tel", "Endereço de entrega")]), {});
  assert.equal(telefoneDoValor(CPF_COM_CARA_DE_CELULAR), CPF_COM_CARA_DE_CELULAR);
  assert.deepEqual(contatoDosCampos([campo("field_3", CPF_COM_CARA_DE_CELULAR, "tel")]), {});
  assert.deepEqual(contatoDosCampos([campo("telefone", CPF_COM_CARA_DE_CELULAR, "tel")]), { t: `+55${CPF_COM_CARA_DE_CELULAR}` });
});

test("dois telefones: o WhatsApp ou celular ganha do fixo, e o campo claro ganha do que só tem o teclado", () => {
  const fixo = campo("telefone", "(11) 3000-0000", "tel");
  const zap = campo("whatsapp", CEL, "tel");
  const vago = campo("x", "11 90000-0009", "tel");
  for (const ordem of [[fixo, zap, vago], [vago, zap, fixo], [zap, vago, fixo]]) assert.equal(contatoDosCampos(ordem).t, "+5511900000000");
  assert.equal(contatoDosCampos([vago, fixo]).t, "+551130000000");
});

test("e-mail e nome: só os da pessoa", () => {
  const m = "ana@exemplo.com.br";
  for (const c of [campo("x", m, "email"), campo("E-mail", m), campo("email address", m), campo("user_email", m)]) assert.deepEqual(contatoDosCampos([c]), { m }, c.sinais);
  for (const c of [campo("x", m), campo("x", "ana@exemplo", "email"), campo("E-mail ou CPF", m), campo("e-mail do seu amigo", m, "email"), campo("nome", m)]) {
    assert.deepEqual(contatoDosCampos([c]), {}, c.sinais);
  }
  for (const s of ["nome", "Nome completo", "firstName", "given-name", "your-name"]) assert.deepEqual(contatoDosCampos([campo(s, "Ana  Exemplo")]), { n: "Ana Exemplo" }, s);
  for (const s of ["username", "user_name", "Nome da empresa", "Nome da mãe", "sobrenome", "last_name", "Nome no cartão", "cc-name", "Nome da rua", "Razão social", "Nome do produto", "mensagem"]) {
    assert.deepEqual(contatoDosCampos([campo(s, "Ana Exemplo")]), {}, s);
  }
  assert.deepEqual(contatoDosCampos([campo("nome", "123.456.789-09"), campo("nome", "Ana 1234")]), {});
});

const BASE = { v: 1 as const, k: "gs_0123456789abcdef", g: G, s: S, c: 0 as const, h: "loja-exemplo.com.br", p: "/contato" };
const ENTRADA = { w: "site" as const, h: BASE.h, p: "/", u: { s: "ig" }, x: { fbclid: "a", fbc: "fb.1.1.a", fbp: "fb.1.1.b", gclid: "g" } };
const lido = (corpo: string | null): PacoteDeContato => {
  const r = lerContato(corpo ?? "");
  assert.ok(r.ok, String(corpo));
  return r.contato;
};

test("o corpo é o que o coletor aceita; sem telefone nem e-mail não há corpo", () => {
  const campos = [campo("nome", "Ana"), campo("telefone", CEL), campo("email", "Ana@Exemplo.com.br", "email"), campo("cpf", "123.456.789-09")];
  assert.deepEqual(lido(corpoDoContato(campos, BASE)), { ...BASE, i: idDoEnvio(S, "loja-exemplo.com.br/contato", "+5511900000000"), t: "+5511900000000", m: "Ana@Exemplo.com.br", n: "Ana" });
  assert.equal(corpoDoContato([campo("nome", "Ana"), campo("telefone", "11 9")], BASE), null);
  assert.equal(corpoDoContato([], BASE), null);
});

test("`só medir`: a entrada vai sem fbclid, fbc e fbp; nas outras respostas, inteira", () => {
  const campos = [campo("telefone", CEL)];
  assert.deepEqual(lido(corpoDoContato(campos, { ...BASE, c: 2, o: ENTRADA })).o, { ...ENTRADA, x: { gclid: "g" } });
  assert.deepEqual(lido(corpoDoContato(campos, { ...BASE, c: 2, o: { ...ENTRADA, x: { fbp: "fb.1.1.b" } } })).o, { w: "site", h: BASE.h, p: "/", u: { s: "ig" } });
  assert.deepEqual(lido(corpoDoContato(campos, { ...BASE, c: 1, cv: 4, ct: 10, o: ENTRADA })).o, ENTRADA);
  assert.equal(ENTRADA.x.fbclid, "a");
});

test("o id do envio: o mesmo contato na mesma página repete, com outra máscara ou outro e-mail; o resto muda", () => {
  const i = (tel: string, base: Partial<typeof BASE> = {}, email = "") => lido(corpoDoContato([campo("telefone", tel), campo("email", email)], { ...BASE, ...base })).i;
  const um = i(CEL);
  assert.match(um, /^[0-9a-f]{16}$/);
  assert.equal(i("+55 11 90000 0000", {}, "ana@exemplo.com.br"), um);
  assert.equal(new Set([um, i("11 90000-0001"), i(CEL, { p: "/outra" }), i(CEL, { s: S2 })]).size, 4);
  const muitos = new Set(Array.from({ length: 20_000 }, (_, n) => idDoEnvio(S, "loja-exemplo.com.br/contato", `+551190${String(n).padStart(7, "0")}`)));
  assert.equal(muitos.size, 20_000);
});

test("corpo acima do teto vai sem a entrada", () => {
  const longo = "ã".repeat(200);
  const u = { s: longo, m: longo, c: longo, t: longo, n: longo };
  const x = Object.fromEntries(["fbclid", "gclid", "gbraid", "wbraid", "ttclid", "fbc", "fbp"].map((n) => [n, "\u4e00".repeat(300)]));
  const r = lido(corpoDoContato([campo("telefone", CEL)], { ...BASE, o: { ...ENTRADA, u, x } }));
  assert.deepEqual([r.o, r.t], [undefined, "+5511900000000"]);
});
