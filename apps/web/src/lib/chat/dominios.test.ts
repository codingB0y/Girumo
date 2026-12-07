import assert from "node:assert/strict";
import { test } from "node:test";

import { ancestraisDoChat, normalizarDominio, origemAutorizada } from "./dominios";

test("normalizarDominio: aceita a URL colada e devolve só o host, em minúsculas", () => {
  assert.equal(normalizarDominio("https://www.loja-exemplo.com.br/pagina"), "www.loja-exemplo.com.br");
  assert.equal(normalizarDominio("loja-exemplo.com.br"), "loja-exemplo.com.br");
  assert.equal(normalizarDominio("  HTTP://Loja-Exemplo.com.br:8080/kits?utm_source=x#topo "), "loja-exemplo.com.br");
  assert.equal(normalizarDominio("loja-exemplo.com.br."), "loja-exemplo.com.br");
  assert.equal(normalizarDominio("atendimento.loja-exemplo.com.br"), "atendimento.loja-exemplo.com.br");
  assert.equal(normalizarDominio("xn--loja-exemplo-x9a.com.br"), "xn--loja-exemplo-x9a.com.br");
  assert.equal(normalizarDominio("lojaexemplo.shop"), "lojaexemplo.shop");
});

test("normalizarDominio: recusa vazio, IP, localhost e host sem ponto", () => {
  for (const ruim of ["", "   ", "https://", "localhost", "http://localhost:3000", "127.0.0.1", "http://192.168.0.10:3000/x", "[::1]", "http://[::1]:3000", "loja", "loja.localhost"]) {
    assert.equal(normalizarDominio(ruim), null, JSON.stringify(ruim));
  }
});

test("normalizarDominio: recusa todo host do Girumo, e só eles", () => {
  for (const nosso of ["girumo.com.br", "www.girumo.com.br", "https://app.girumo.com.br/painel", "hubflow.com.br", "app.hubflow.com.br", "girumo-git-main.vercel.app"]) {
    assert.equal(normalizarDominio(nosso), null, nosso);
  }
  assert.equal(normalizarDominio("minhagirumo.com.br"), "minhagirumo.com.br");
  assert.equal(normalizarDominio("girumo.com.br.loja-exemplo.com.br"), "girumo.com.br.loja-exemplo.com.br");
});

test("normalizarDominio: recusa o que não é domínio limpo (nada disso pode chegar no cabeçalho da CSP)", () => {
  const ruins = [
    "loja..com.br",
    "-loja.com.br",
    "loja-.com.br",
    "loja_exemplo.com.br",
    "*.loja-exemplo.com.br",
    "loja-exemplo.c0m",
    "lojação.com.br",
    "loja-exemplo.com.br; script-src *",
    "loja-exemplo.com.br 'unsafe-inline'",
    "loja-exemplo.com.br\nx-outro: 1",
    "https://www.girumo.com.br@loja-exemplo.com.br",
    "usuario:senha@loja-exemplo.com.br",
    `${"a".repeat(64)}.com.br`,
    `${"a.".repeat(130)}com.br`,
  ];
  for (const ruim of ruins) assert.equal(normalizarDominio(ruim), null, JSON.stringify(ruim));
});

test("ancestraisDoChat: https e o par com e sem www, sem repetir", () => {
  assert.deepEqual(ancestraisDoChat(["loja-exemplo.com.br"]), ["https://loja-exemplo.com.br", "https://www.loja-exemplo.com.br"]);
  assert.deepEqual(ancestraisDoChat(["www.loja-exemplo.com.br"]), ["https://www.loja-exemplo.com.br", "https://loja-exemplo.com.br"]);
  assert.deepEqual(ancestraisDoChat(["loja-exemplo.com.br", "www.loja-exemplo.com.br", "outra-loja.com.br"]), [
    "https://loja-exemplo.com.br",
    "https://www.loja-exemplo.com.br",
    "https://outra-loja.com.br",
    "https://www.outra-loja.com.br",
  ]);
  assert.deepEqual(ancestraisDoChat([]), []);
});

test("ancestraisDoChat: o que não é domínio limpo fica de fora, mesmo vindo do banco", () => {
  const sujos = ["loja-exemplo.com.br; script-src *", "app.girumo.com.br", "", "localhost", "https://outra-loja.com.br/pagina"];
  const origens = ancestraisDoChat(sujos);
  assert.deepEqual(origens, ["https://outra-loja.com.br", "https://www.outra-loja.com.br"]);
  for (const o of origens) assert.match(o, /^https:\/\/[a-z0-9.-]+$/);
  // `www.br` não tem par sem www (`br` não é domínio).
  assert.deepEqual(ancestraisDoChat(["www.br"]), ["https://www.br"]);
});

test("origemAutorizada: a origem inteira, com https e sem porta", () => {
  const dominios = ["loja-exemplo.com.br"];
  assert.equal(origemAutorizada("https://loja-exemplo.com.br", dominios), true);
  assert.equal(origemAutorizada("https://www.loja-exemplo.com.br", dominios), true);
  const fora = [
    "http://loja-exemplo.com.br",
    "https://loja-exemplo.com.br:8443",
    "https://loja-exemplo.com.br/",
    "https://LOJA-EXEMPLO.com.br",
    "https://outra.loja-exemplo.com.br",
    "https://loja-exemplo.com.br.site-falso.test",
    "https://site-falso.test",
    "loja-exemplo.com.br",
    "null",
    "",
  ];
  for (const origem of fora) assert.equal(origemAutorizada(origem, dominios), false, JSON.stringify(origem));
  assert.equal(origemAutorizada("https://loja-exemplo.com.br", []), false);
});
