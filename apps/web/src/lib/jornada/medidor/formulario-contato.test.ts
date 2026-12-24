import assert from "node:assert/strict";
import { test } from "node:test";

import { lerContato, type PacoteDeContato } from "../pacote";
import { G, S, S2 } from "./falsos";
import { contatoDosCampos, corpoDoContato, idDoEnvio, telefoneDoValor, type Campo } from "./formulario-contato";

/** O que sai de cada formulário. A página de verdade (visível, rótulo, envio) é do e2e. */

const campo = (sinais: string, valor: string, tipo = "text", perto = "", titulos: string[] = []): Campo => ({ sinais, valor, tipo, perto: () => perto, titulos: () => titulos });
const CEL = "(11) 90000-0000";
/** Um CPF inventado que tem forma de celular: passa nos dígitos de conferência. */
const CPF_COM_CARA_DE_CELULAR = "11900000083";

test("telefone como a pessoa escreve; o que não é telefone do Brasil fica de fora", () => {
  for (const v of [CEL, "11900000000", "+55 11 90000-0000", "+5511900000000", "5511900000000", " 11 90000 0000", "(011) 90000-0000", "011 90000-0000", "+55 (0)11 90000-0000", "(11)90000.0000", "11 90000\u20130000"]) {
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
    campo("customerCelular1", CEL), campo("Telefone (com código de área)", CEL), campo("E-mail ou telefone", CEL), campo("user_phone", CEL), campo("field_3cc81b2 telefone", CEL),
    campo("Inscrição na lista: WhatsApp", CEL), campo("WhatsApp para receber seu cupom", CEL), campo("account_phone", CEL), campo("order[phone]", CEL), campo("lead-card-phone", CEL),
  ]) {
    assert.deepEqual(contatoDosCampos([c]), { t: "+5511900000000" }, c.sinais);
  }
});

test("sem sinal claro, ou com qualquer sinal de outra coisa, não é lido", () => {
  for (const s of [
    "campo_7", "Número", "cpf", "CPF ou telefone", "Telefone ou CPF/CNPJ", "numcpf", "CPFCliente", "documento", "rg", "Telefone do cartão", "cardNumber phone",
    "cc-number tel", "senha telefone", "phone_code", "Código recebido no celular", "sms phone", "one-time-code tel", "Chave Pix (celular)", "conta telefone",
    "telefone de um amigo", "Telefone para recado", "Contato de emergência telefone", "Quem indicou? WhatsApp", "endereço telefone", "cep celular", "nao preencha telefone",
    "Telefone da empresa", "company_phone", "Celular da mãe", "WhatsApp do marido", "WhatsApp da vendedora", "Telefone do responsável", "celular da filha", "Telefone do titular", "telefone irmão",
    "telefone de referência", "Renavam telefone", "Habilitação celular", "NIT telefone", "Convênio telefone", "Carteirinha celular", "Registro Geral celular", "R.G. telefone", "C.P.F. ou telefone", "telefone 000.000.000-00",
    "telefone 00.000.000/0000-00", "Inscrição estadual telefone", "cc-number telefone", "cc_num phone", "ccnumber phone", "conta telefone", "Número do pedido telefone", "card number phone", "Cupom telefone",
  ]) {
    assert.deepEqual(contatoDosCampos([campo(s, CEL)]), {}, s);
  }
  for (const s of ["cpf", "CEP", "Número da casa", "código", "Cartão de crédito", "otp"]) assert.deepEqual(contatoDosCampos([campo(s, CEL, "tel")]), {}, s);
});

test("de quem é o campo, pela frase: só o que é da própria pessoa passa", () => {
  const ler = (s: string) => [
    contatoDosCampos([campo(s, CEL, "tel")]).t, contatoDosCampos([campo(s, "ana@exemplo.com.br", "email")]).m, contatoDosCampos([campo(`nome | ${s}`, "Ana")]).n,
  ];
  for (const de of [
    "da avó", "do cuidador", "da madrinha", "dos pais", "de um familiar", "do gerente", "da loja", "do corretor", "do convidado", "de quem vai receber", "de quem indicou",
    "de outra pessoa", "da sua sogra", "do pet", "da escola", "do contato 2",
  ]) {
    for (const oque of ["Telefone", "WhatsApp", "E-mail", "Nome", "Nome completo", "Número"]) assert.deepEqual(ler(`${oque} ${de}`), [undefined, undefined, undefined], `${oque} ${de}`);
  }
  for (const s of ["Telefone de contato", "Número do WhatsApp", "Número de telefone", "Celular do cliente", "telefone_do_comprador", "Telefone do seu trabalho", "Telefone comercial", "WhatsApp com DDD", "Telefone de contato (11)"]) {
    assert.equal(ler(s)[0], "+5511900000000", s);
  }
  for (const s of ["E-mail de contato", "E-mail do cliente", "E-mail de trabalho", "E-mail de sua preferência"]) assert.equal(ler(s)[1], "ana@exemplo.com.br", s);
  for (const s of ["Nome do cliente", "Nome do comprador", "Nome de contato"]) assert.equal(ler(s)[2], "Ana", s);
  // Cada sinal é uma frase: o `id` de um não emenda no `placeholder` do outro.
  assert.equal(ler("telefone | da melhor forma")[0], "+5511900000000");
});

test("o título do grupo diz de quem são os campos", () => {
  const ler = (...titulos: string[]) =>
    contatoDosCampos([campo("telefone", CEL, "tel", "", titulos), campo("email", "ana@exemplo.com.br", "email", "", titulos), campo("nome", "Ana", "text", "", titulos)]);
  for (const t of ["Responsável", "Dados da mãe", "2. Dados do responsável legal", "Informações de contato do aluno", "Dados pessoais do paciente", "Sobre o titular", "Dados dos pais", "Contato de emergência"]) {
    assert.deepEqual(ler(t), {}, t);
  }
  assert.deepEqual(ler("Responsável", "Contato"), {});
  for (const t of ["Seus dados", "Dados de contato", "Dados da empresa", "Contato da empresa Loja Exemplo", "Promoção Dia das Mães: presente para sua mãe", "Fale com a nossa vendedora", "Dados da entrega", ""]) {
    assert.deepEqual(ler(t), { t: "+5511900000000", m: "ana@exemplo.com.br", n: "Ana" }, t);
  }
});

test("`type=tel` sem nome que ajude: só com o telefone escrito em volta", () => {
  assert.deepEqual(contatoDosCampos([campo("field_3", CEL, "tel", "Seu WhatsApp *")]), { t: "+5511900000000" });
  for (const perto of ["", "Seus dados", "CPF *", "Endereço de entrega", "Telefone ou CPF", "Celular do seu amigo", "Código enviado ao celular"]) {
    assert.deepEqual(contatoDosCampos([campo("field_3", CEL, "tel", perto)]), {}, perto);
  }
});

test("o texto em volta também derruba o campo que se diz telefone, e-mail ou nome", () => {
  for (const perto of ["CPF", "Senha", "Número do cartão", "R.G.", "WhatsApp da vendedora", "Telefone da empresa", "Celular da mãe", "Marido", "E-mail do responsável", "Nome do titular"]) {
    const campos = [campo("telefone", CEL, "tel", perto), campo("email", "ana@exemplo.com.br", "email", perto), campo("nome", "Ana", "text", perto)];
    assert.deepEqual(contatoDosCampos(campos), {}, perto);
  }
  for (const perto of ["Receba seu cupom de presente e o código de desconto", "Nossa consultora fala com você", "Dia das mães: ofertas da semana", "A empresa que mais cresce", "Acreditamos em você"]) {
    assert.deepEqual(contatoDosCampos([campo("telefone", CEL, "tel", perto)]), { t: "+5511900000000" }, perto);
  }
});

test("número que passa na conferência de CPF: só vale escrito como telefone", () => {
  for (const v of [CPF_COM_CARA_DE_CELULAR, "119 000 000 83"]) assert.deepEqual(contatoDosCampos([campo("telefone", v, "tel")]), {}, v);
  for (const v of ["(11) 90000-0083", "+55 11 90000-0083"]) assert.deepEqual(contatoDosCampos([campo("telefone", v, "tel")]), { t: `+55${CPF_COM_CARA_DE_CELULAR}` }, v);
});

test("o telefone de outra pessoa não toma o lugar do dela, em qualquer ordem", () => {
  const dela = campo("Seu telefone", CEL);
  for (const outro of ["WhatsApp do marido", "Celular da mãe", "WhatsApp da vendedora"]) {
    const alheio = campo(outro, "(11) 98888-0000");
    for (const ordem of [[dela, alheio], [alheio, dela]]) assert.deepEqual(contatoDosCampos(ordem), { t: "+5511900000000" }, outro);
  }
});

test("dois telefones: o WhatsApp ou celular ganha do fixo, e o campo claro ganha do que só tem o teclado", () => {
  const fixo = campo("telefone", "(11) 3000-0000", "tel");
  const zap = campo("whatsapp", CEL, "tel");
  const vago = campo("x", "(11) 90000-0009", "tel", "Telefone");
  for (const ordem of [[fixo, zap, vago], [vago, zap, fixo], [zap, vago, fixo]]) assert.equal(contatoDosCampos(ordem).t, "+5511900000000");
  assert.equal(contatoDosCampos([vago, fixo]).t, "+551130000000");
});

test("e-mail e nome: só os da pessoa", () => {
  const m = "ana@exemplo.com.br";
  for (const c of [campo("x", m, "email"), campo("E-mail", m), campo("email address", m), campo("user_email", m), campo("order_email", m), campo("E-mail para receber o cupom", m)]) assert.deepEqual(contatoDosCampos([c]), { m }, c.sinais);
  for (const c of [campo("x", m), campo("x", "ana@exemplo", "email"), campo("E-mail ou CPF", m), campo("e-mail do seu amigo", m, "email"), campo("E-mail do responsável", m, "email"), campo("company_email", m, "email"), campo("nome", m)]) {
    assert.deepEqual(contatoDosCampos([c]), {}, c.sinais);
  }
  for (const s of ["nome", "Nome completo", "firstName", "given-name", "your-name"]) assert.deepEqual(contatoDosCampos([campo(s, "Ana  Exemplo")]), { n: "Ana Exemplo" }, s);
  for (const s of ["username", "user_name", "Nome da empresa", "Nome da mãe", "Nome do filho", "Nome do titular", "Nome do responsável", "Nome do paciente", "sobrenome", "last_name", "Nome no cartão", "cc-name", "Nome da rua", "Razão social", "Nome do produto", "mensagem"]) {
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
