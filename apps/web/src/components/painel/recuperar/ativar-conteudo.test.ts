import test from "node:test";
import assert from "node:assert/strict";
import * as conteudo from "./ativar-conteudo";

const TUDO = Object.values(conteudo).join("\n");

test("a tela diz que o Recuperar ainda não está pronto e que a Girumo avisa", () => {
  assert.equal(conteudo.TITULO, "O Recuperar ainda está sendo construído");
  assert.equal(
    conteudo.O_QUE_VAI_FAZER,
    "Ele vai chamar no WhatsApp quem deixou o carrinho ou o Pix pra trás na sua loja Yampi.",
  );
  assert.equal(conteudo.AVISO_DE_ABERTURA, "A Girumo avisa quando abrir.");
});

test("nada é vendido: sem preço e sem convite a pagar ou assinar", () => {
  assert.doesNotMatch(TUDO, /R\$|assin|pag(ar|amento)|cobran|ativ(ar|e)|se pagou/i);
});

test("texto em português simples: sem travessão e sem palavra de sistema", () => {
  assert.doesNotMatch(TUDO, /—/);
  assert.doesNotMatch(TUDO, /add-on|webhook|checkout|m[óo]dulo|status|feature|tenant|flag/i);
});
