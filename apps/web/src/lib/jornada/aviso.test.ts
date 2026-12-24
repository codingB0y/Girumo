import assert from "node:assert/strict";
import { test } from "node:test";

import { LINK_MAX, TEXTO_MAX, TEXTO_PADRAO, lerLinkDaPolitica, podeAnuncio } from "./aviso";

test("o texto padrão cabe no limite", () => {
  assert.ok(TEXTO_PADRAO.length > 0 && TEXTO_PADRAO.length <= TEXTO_MAX);
});

test("link da política: só https, sem usuário nem senha, até o teto", () => {
  assert.equal(lerLinkDaPolitica("https://loja-exemplo.com.br/privacidade"), "https://loja-exemplo.com.br/privacidade");
  assert.equal(lerLinkDaPolitica("  HTTPS://Loja-Exemplo.com.br "), "https://loja-exemplo.com.br/");
  for (const ruim of [
    "http://loja-exemplo.com.br",
    "javascript:alert(1)",
    "loja-exemplo.com.br",
    "https://eu@loja-exemplo.com.br",
    "https://eu:senha@loja-exemplo.com.br",
    `https://loja-exemplo.com.br/${"a".repeat(LINK_MAX)}`,
    "",
    null,
    7,
  ]) {
    assert.equal(lerLinkDaPolitica(ruim), null, String(ruim));
  }
});

test("anúncio só com 'pode' à versão atual, com ou sem hora", () => {
  for (const sim of ["1.3", "1.3.t0abcd"]) assert.equal(podeAnuncio(sim, 3), true, sim);
  for (const nao of [null, "", "0", "2.3", "2.3.t0abcd", "1.2", "1.2.t0abcd", "1.33", "1", "1.3.", "1.3.T!", "1.3.abc.d"]) {
    assert.equal(podeAnuncio(nao, 3), false, String(nao));
  }
  // Loja que não deu para ler: ninguém pode.
  assert.equal(podeAnuncio("1.1", -1), false);
});
