import assert from "node:assert/strict";
import { test } from "node:test";

import { FUNIS_PRONTOS, funilDoCaminho } from "./funis";

test("FUNIS_PRONTOS: nomes da spec e `quando` do índice, linha por linha", () => {
  const esperado: [string, string, [string, string][]][] = [
    ["todos", "Loja toda", [
      ["visitaram", "visita"], ["mostraram interesse", "interesse"], ["deixaram contato", "contato"],
      ["fizeram pedido", "pedido"], ["pagaram", "pago"],
    ]],
    ["vip", "Grupo VIP", [
      ["abriram a página", "visita"], ["deixaram o WhatsApp", "contato"], ["foram para o grupo", "grupo"],
      ["entraram no grupo", "grupo_entrada"], ["compraram", "pago"],
    ]],
    ["x1", "WhatsApp 1 a 1", [
      ["abriram a página", "visita"], ["falaram com o chat", "chat"], ["chamaram no WhatsApp", "whatsapp"],
      ["abriram pedido", "pedido"], ["pagaram", "pago"],
    ]],
    ["loja", "Loja com checkout", [
      ["abriram a loja", "visita"], ["viram um produto", "produto"], ["puseram na sacola", "sacola"],
      ["foram para o pagamento", "checkout"], ["pagaram", "pago"],
    ]],
    ["catalogo", "Catálogo", [
      ["abriram o catálogo", "visita"], ["viram um produto", "produto"], ["tocaram no WhatsApp", "whatsapp"],
      ["deixaram contato", "contato"], ["compraram", "pago"],
    ]],
    ["quiz", "Quiz", [
      ["abriram o quiz", "visita"], ["responderam tudo", "form"], ["deixaram o WhatsApp", "contato"],
      ["fizeram pedido", "pedido"], ["pagaram", "pago"],
    ]],
    ["bio", "Link da bio", [
      ["abriram a bio", "visita"], ["tocaram num botão", "clique"], ["deixaram contato", "contato"],
      ["fizeram pedido", "pedido"], ["pagaram", "pago"],
    ]],
  ];
  assert.deepEqual(
    FUNIS_PRONTOS.map((f) => [f.chave, f.nome, f.faixas.map((x) => [x.nome, x.quando])]),
    esperado,
  );
});

test("funilDoCaminho: palpite pela palavra", () => {
  const casos: [string, string | null][] = [
    ["/vip", "vip"], ["/grupo-vip", "vip"], ["/atendimento", "x1"], ["/comprar", "loja"], ["/loja", "loja"],
    ["/produto/kit-10-pecas", "loja"], ["/checkout", "loja"], ["/catalogo", "catalogo"], ["/quiz", "quiz"],
    ["/links", "bio"], ["/bio", "bio"], ["/BIO", "bio"], ["/Cat%C3%A1logo", "catalogo"],
    // Palavra inteira manda na palavra que só faz parte do nome.
    ["/comprar/kit-vip", "loja"], ["/p/loja-exemplo-vip", "vip"], ["/loja-exemplo/quiz", "quiz"],
    // Desconhecido, ou só parecido.
    ["/", null], ["", null], ["/sobre", null], ["/biografia", null], ["/lojas-parceiras", null], ["/%E0%A4%A", null],
    ["/constructor", null],
  ];
  for (const [caminho, funil] of casos) assert.equal(funilDoCaminho(caminho), funil, caminho);
});
