import assert from "node:assert/strict";
import { test } from "node:test";

import { lerDominio } from "./dominio";

const host = (bruto: string) => {
  const r = lerDominio(bruto);
  return r.ok ? r.host : null;
};

test("endereço colado de qualquer jeito vira host limpo", () => {
  for (const bruto of [
    "loja-exemplo.com.br",
    "  HTTPS://Loja-Exemplo.com.BR/  ",
    "http://loja-exemplo.com.br/produtos/a?x=1#y",
    "loja-exemplo.com.br:443/",
    "loja-exemplo.com.br.",
    "//loja-exemplo.com.br/pagina",
  ]) {
    assert.equal(host(bruto), "loja-exemplo.com.br", bruto);
  }
  assert.equal(host("https://www.loja-exemplo.com.br"), "www.loja-exemplo.com.br");
});

test("acento vira punycode, que é o que o navegador manda", () => {
  assert.equal(host("https://Lója-Exemplo.com.br/a"), "xn--lja-exemplo-qeb.com.br");
});

test("não entram: Girumo, prévia, IP, localhost, sufixo solto e texto qualquer", () => {
  for (const bruto of [
    "girumo.com.br", "https://www.girumo.com.br/p/x", "app.hubflow.com.br", "previa.vercel.app", "localhost",
    "http://localhost:3000", "192.168.0.10", "http://127.1/", "[::1]", "com.br", "https://net.br/", "loja",
    "minha loja.com.br", "", "   ", "https://",
  ]) {
    const r = lerDominio(bruto);
    assert.equal(r.ok, false, bruto);
    assert.ok(!r.ok && r.motivo.length > 5);
  }
});
