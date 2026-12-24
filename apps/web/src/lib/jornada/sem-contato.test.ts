import assert from "node:assert/strict";
import { test } from "node:test";

import { semContato } from "./sem-contato";

test("telefone, CPF e e-mail somem do texto que veio do site, com qualquer separador", () => {
  assert.equal(semContato("Maria 11 90000-0000"), "Maria …");
  assert.equal(semContato("Pix: +55 (11) 90000-0000 agora"), "Pix: … agora");
  assert.equal(semContato("cpf 000.000.000-00"), "cpf …");
  assert.equal(semContato("escreva a@loja-exemplo.com.br"), "escreva …");
});

test("endereço com %xx é lido antes de mascarar", () => {
  assert.equal(semContato("loja-exemplo.com.br/wa/11%2090000%200000"), "loja-exemplo.com.br/wa/…");
  assert.equal(semContato("100% algodão"), "100% algodão");
});

test("número curto e data ficam, e o texto longo é cortado", () => {
  assert.equal(semContato("Kit 12 peças 24/12"), "Kit 12 peças 24/12");
  assert.equal(semContato("x".repeat(200)).length, 60);
  assert.equal(semContato(null), null);
});
