import assert from "node:assert/strict";
import { test } from "node:test";

import { caminhoLimpo } from "./caminho";

const LOJA = "https://www.lojaexemplo.com.br";

test("caminhoLimpo: só o caminho, sem query, fragmento nem barra no fim", () => {
  const casos: [string, string][] = [
    ["", "/"],
    ["/", "/"],
    ["/?utm_source=ig&email=ana%40exemplo.com", "/"],
    ["/kits/", "/kits"],
    ["/kits///", "/kits"],
    ["/kits/?a=1#topo", "/kits"],
    ["/Kits/Verao", "/Kits/Verao"],
    ["/cole%C3%A7%C3%A3o", "/cole%C3%A7%C3%A3o"],
    ["/coleção", "/cole%C3%A7%C3%A3o"],
    // Nome com número curto fica.
    ["/comprar/kit-10-pecas", "/comprar/kit-10-pecas"],
    ["/produto/12345", "/produto/12345"],
    ["/blog/2026/12/24", "/blog/2026/12/24"],
    // Id longo vira :id.
    ["/pedido/123456", "/pedido/:id"],
    ["/pedido-1234567/obrigado", "/pedido-:id/obrigado"],
    ["/u/5511900000000", "/u/:id"],
    ["/v/123e4567-e89b-12d3-a456-426614174000", "/v/:id"],
    ["/v/123E4567-E89B-12D3-A456-426614174000/x", "/v/:id/x"],
    ["/pedido550e8400-e29b-41d4-a716-446655440000", "/pedido:id"],
    // E-mail e CPF no caminho não são guardados.
    ["/u/ana@exemplo.com/pedidos", "/u/:id/pedidos"],
    ["/u/ana%40exemplo.com", "/u/:id"],
    ["/c/123.456.789-00", "/c/:id"],
    ["/@lojaexemplo", "/@lojaexemplo"],
    ["/s/507f1f77bcf86cd799439011", "/s/:id"],
    ["/s/abcdefabcdefabcdef", "/s/:id"],
    ["/s/facada-decada", "/s/facada-decada"],
    // O número do escape não conta como id.
    ["/promo%20123456", "/promo%20:id"],
    ["/promo%2012345", "/promo%2012345"],
  ];
  for (const [de, para] of casos) {
    assert.deepEqual(caminhoLimpo(LOJA + de), { host: "www.lojaexemplo.com.br", caminho: para }, de);
    assert.equal(caminhoLimpo(LOJA + para)?.caminho, para, "limpar de novo não muda");
  }
});

test("caminhoLimpo: host em minúsculas, sem porta nem senha", () => {
  assert.equal(caminhoLimpo("https://ana:segredo@WWW.LojaExemplo.com.br:8443/x")?.host, "www.lojaexemplo.com.br");
});

test("caminhoLimpo: até 200 caracteres, sem cortar um escape ao meio", () => {
  assert.equal(caminhoLimpo(`${LOJA}/${"g".repeat(500)}`)?.caminho.length, 200);
  for (let n = 190; n < 200; n++) {
    const caminho = caminhoLimpo(`${LOJA}/${"g".repeat(n)}${"ç".repeat(20)}`)?.caminho ?? "";
    assert.ok(caminho.length <= 200);
    assert.doesNotThrow(() => decodeURIComponent(caminho));
  }
  assert.equal(caminhoLimpo(`${LOJA}/${"g".repeat(198)}/resto`)?.caminho, `/${"g".repeat(198)}`);
});

test("caminhoLimpo: o que não é página da web", () => {
  for (const url of ["", "/kits", "lojaexemplo.com.br", "javascript:alert(1)", "about:blank", "file:///a", "https://"]) {
    assert.equal(caminhoLimpo(url), null, url);
  }
});

test("caminhoLimpo: endereço enorme não trava", () => {
  const antes = performance.now();
  for (const c of ["a@", "@", "%40", "123.", "abcdef01-", "a@b."]) caminhoLimpo(`${LOJA}/${c.repeat(20_000)}`);
  assert.ok(performance.now() - antes < 1000);
});
