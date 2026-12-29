import test from "node:test";
import assert from "node:assert/strict";

import { limparArquivo, limparEndereco, mascararTexto } from "./mascara";

const HEX32 = "0123456789abcdef0123456789abcdef";
const ALEATORIO = ["Zk3pQ9vL2x", "W8cR5tN7mB4y"].join("");
const JWT = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiJhYmFjYXhpIn0", "c2lnbmF0dXJh"].join(".");
const UUID = "3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b";

/** Cada linha: o texto e o pedaço que não pode sobrar. */
const SOME: [string, string | RegExp][] = [
  ["cliente fulana.silva+x@exemplo.com.br não achada", /fulana|exemplo\.com/],
  ["GET /x/fulana%40exemplo.com 500", /fulana/],
  ["ligou +55 (11) 98888-0001 ontem", /98888|0001/],
  ["para 5511900000001@s.whatsapp.net", /5511900000001/],
  ["fone 98888-0001", /98888/],
  ["CPF 529.982.247-25", /529|247/],
  ["cpf 52998224725", /52998224725/],
  ["CNPJ 12.345.678/0001-90", /345|0001/],
  ["cartão 4111 1111 1111 1111", /1111/],
  [`veio ${JWT} no pedido`, /eyJ|c2lnbmF0dXJh/],
  ["Authorization: Bearer abc.def-ghi", /abc|ghi/],
  ["Basic dXNlcjpzZW5oYQ==", /dXNl/],
  [`chave ${["sk", "test", "abc123"].join("_")}`, /abc123/],
  [`chave ${["whsec", "abcDEF"].join("_")}`, /abcDEF/],
  [`EAAG${"t".repeat(60)}`, /tttt/],
  [`token do pedido ${HEX32}`, HEX32],
  [`x ${ALEATORIO} y`, ALEATORIO],
  ["assinatura q83vEjRWeJASNFZ4mrze8BI0Vni=", /q83v/],
  ["senha=abacaxi", /abacaxi/],
  ["{ senha: 'aba\ncaxi', ok: true }", /aba|caxi/],
  ['{"password":"aba\\"caxi","ok":true}', /aba|caxi/],
  ['corpo "{\\"password\\":\\"abacaxi\\"}"', /abacaxi/],
  ["{ nome: 'Fulana de Tal', id: 3 }", /Fulana|Tal/],
  ["nome: Fulana de Tal", /Fulana|Tal/],
  ["{ customerName: 'Fulana' }", /Fulana/],
  ["{ text: 'oi, quero o vestido' }", /vestido/],
  ["cookie: a=abacaxi; b=banana", /abacaxi|banana/],
  ["Key (email)=(fulana) already exists.", /fulana/],
  ["Key (lower(nome), tenant_id)=(Fulana (loja), 3) already exists.", /Fulana|loja/],
  ["Failing row contains (3, Fulana, Rua Tal\n 45).", /Fulana|Rua|45/],
  ['invalid input syntax for type uuid: "Fulana de Tal"', /Fulana/],
  [`Unexpected token 'a', "abacaxi com"... is not valid JSON`, /abacaxi/],
  ['JSON Parse error: Unexpected identifier "abacaxi"', /abacaxi/],
  ["falhou https://x.test/a?q=abacaxi&b=1#banana", /abacaxi|banana/],
  ["falhou /api/x?q=abacaxi", /abacaxi/],
  ["postgres://usuario:abacaxi@banco.test/db", /usuario|abacaxi/],
  ["https://loja.exemplo.com.br/rastreio/abacaxi", /abacaxi/],
  ["/api/jornada/codigo/ABACAXI", /ABACAXI/],
  ["https://chat.whatsapp.com/AbacaxiAbacaxiAbacaxi", /Abacaxi/],
  ["veio de 203.0.113.7", /203/],
  ["veio de 2001:db8:85a3::8a2e:370:7334", /db8|7334/],
];

for (const [texto, proibido] of SOME) {
  test(`some do texto: ${texto.slice(0, 50).replace(/\n/g, " ")}`, () => {
    const saida = mascararTexto(texto);
    if (typeof proibido === "string") assert.ok(!saida.includes(proibido), saida);
    else assert.doesNotMatch(saida, proibido);
    assert.match(saida, /\[Filtrado\]/);
    assert.equal(mascararTexto(saida), saida, "passar de novo não muda nada");
  });
}

test("o que ajuda a achar o defeito fica", () => {
  for (const texto of [
    `[bling/lista] ${UUID}: relation "tenant_settings" does not exist`,
    `tenant-${UUID} sem plano`,
    'duplicate key value violates unique constraint "jornada_pessoas_v2_tenant_id_email_key"',
    "Cannot read properties of undefined (reading 'map')",
    "2026-12-29T13:14:15.123Z erro 500 em 1234 ms",
    "2026-12-29 13:14:15 PGRST116",
    "getSupabaseServerAnonForTokenRefresh is not a function",
    "at Page (https://app.exemplo.test/_next/static/chunks/app/painel/page-0a1b2c3d4e5f6a7b.js:1:234567)",
    "NEXT_REDIRECT;replace;/login;307;",
    "connect ECONNREFUSED db.exemplo.test:5432",
  ]) {
    assert.equal(mascararTexto(texto), texto);
  }
  assert.match(mascararTexto("Key (email)=(fulana) already exists."), /^Key \(email\)=\(\[Filtrado\]\) already exists\.$/);
});

test("endereço sai sem busca, sem #, sem senha e sem o trecho secreto", () => {
  assert.equal(limparEndereco("https://u:s@app.exemplo.test/painel/chat?q=1#x"), "https://app.exemplo.test/painel/chat");
  assert.equal(limparEndereco("/painel?abacaxi"), "/painel");
  assert.equal(limparEndereco(`/rastreio/loja/${HEX32}/parar`), "/rastreio/[Filtrado]");
  assert.equal(limparEndereco("/RASTREIO/loja/abc"), "/RASTREIO/[Filtrado]");
  assert.equal(limparEndereco("/rastreio/[slug]/[token]"), "/rastreio/[slug]/[token]", "o nome da rota fica");
  assert.equal(limparEndereco(`/api/vendas/${UUID}`), `/api/vendas/${UUID}`);
  assert.equal(limparEndereco("data:text/plain,abacaxi"), "data:[Filtrado]");
});

test("arquivo da pilha fica inteiro, com o hash do pedaço, e perde a busca da página", () => {
  assert.equal(limparArquivo("app:///_next/static/chunks/1234-0a1b2c3d4e5f6a7b.js"), "app:///_next/static/chunks/1234-0a1b2c3d4e5f6a7b.js");
  assert.equal(limparArquivo("https://app.exemplo.test/reset-password?email=abacaxi#t"), "https://app.exemplo.test/reset-password");
  assert.equal(limparArquivo(`https://app.exemplo.test/rastreio/loja/${HEX32}`), "https://app.exemplo.test/rastreio/[Filtrado]");
});

test("texto enorme não trava, e o corte não deixa meio segredo na ponta", () => {
  const MB = 1_000_000;
  for (const peca of ["a", "1", "1 ", '"', "a@", "senha", "senha: '", "?a", "(", ")=(", "a.", "-", "\\", "https://", "0:", "eyJ", "Failing row contains", "/rastreio/", "invalid input "]) {
    const antes = performance.now();
    const saida = mascararTexto(peca.repeat(MB / peca.length));
    assert.ok(performance.now() - antes < 500, `${peca}: ${performance.now() - antes} ms`);
    assert.ok(saida.length < 5000);
  }
  for (let n = 3600; n < 4100; n += 1) {
    assert.doesNotMatch(mascararTexto(`${"x ".repeat(n / 2)}abacaxi.fulana@exemplo.com.br ${"y ".repeat(400)}`), /abac/);
  }
});
