import assert from "node:assert/strict";
import { test } from "node:test";

import { caminhoValido, enderecoNoLugar, PEDACO_RE, slugDaCategoria } from "./caminho";

const L = "loja-exemplo";

test("o link interno leva o prefixo certo nos três endereços", () => {
  assert.equal(enderecoNoLugar({ uso: "girumo", loja: L }, "/grupo/vip"), "/s/loja-exemplo/grupo/vip");
  assert.equal(enderecoNoLugar({ uso: "links", loja: L }, "/grupo/vip"), "/s/grupo/vip");
  assert.equal(enderecoNoLugar({ uso: "principal", loja: L }, "/grupo/vip"), "/grupo/vip");
});

test("a página inicial: no domínio de links, /s sozinho é link de campanha, então ela abre na Girumo", () => {
  assert.equal(enderecoNoLugar({ uso: "girumo", loja: L }, "/"), "/s/loja-exemplo");
  assert.equal(enderecoNoLugar({ uso: "links", loja: L }, "/"), "https://www.girumo.com.br/s/loja-exemplo");
  assert.equal(enderecoNoLugar({ uso: "principal", loja: L }, "/"), "/");
});

test("caminho torto nunca vira link para fora da loja", () => {
  for (const ruim of ["//exemplo.com", "/\\exemplo.com", "https://exemplo.com", "javascript:alert(1)", "", "/a//b", "/A", "/a/", "/a?b", "/a.html", `/${"a".repeat(120)}`]) {
    assert.equal(caminhoValido(ruim), false, ruim);
    assert.equal(enderecoNoLugar({ uso: "principal", loja: L }, ruim), "/", ruim);
  }
  for (const bom of ["/", "/vip", "/a-b/c1"]) assert.equal(caminhoValido(bom), true, bom);
});

test("o slug da categoria: acento, barra, nome curto e vazio viram um pedaço de caminho", () => {
  assert.equal(slugDaCategoria("Bebê & Recém-nascido"), "bebe-recem-nascido");
  assert.equal(slugDaCategoria("Meninos/Meninas"), "meninos-meninas");
  assert.equal(slugDaCategoria("RN"), "rn");
  assert.equal(slugDaCategoria("★★"), "categoria");
  assert.equal(slugDaCategoria("a".repeat(39) + " b"), "a".repeat(39));
  for (const nome of ["Bebê", "Meninos/Meninas", "★★", "  -x- "]) assert.match(slugDaCategoria(nome), PEDACO_RE);
});
