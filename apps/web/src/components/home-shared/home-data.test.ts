import test from "node:test";
import assert from "node:assert/strict";

import { IMPLANTACAO_CENTS, MENSAL_CENTS } from "@/lib/billing/instagram-preco";
import { TRIAL_DAYS } from "@/lib/billing/trial";
import { HOME_FAQ, IMG, destaquesDoPlano, nomeDoPlano, plano, reais, temTeste } from "./home-data";

test("reais() escreve o milhar com ponto, sem centavos e sem deixar o R$ sozinho na linha", () => {
  assert.equal(reais(197), "R$\u00a0197");
  assert.equal(reais(1200), "R$\u00a01.200");
  assert.equal(reais(2400), "R$\u00a02.400");
});

test("o teste grátis que as homes prometem é o que o checkout dá", () => {
  // "7 dias grátis" e "cobrança só no 8º dia" estão escritos por extenso em
  // vários pontos das duas homes. Se o teste mudar de tamanho, este teste
  // quebra antes de a página prometer um prazo que o checkout não dá.
  assert.equal(TRIAL_DAYS, 7);
});

test("o preço do Instagram é inteiro em reais, como reais() espera", () => {
  // As notas dos planos mostram reais(MENSAL_CENTS / 100): com centavos, sairia "R$ 297,9".
  assert.equal(MENSAL_CENTS % 100, 0);
  assert.equal(IMPLANTACAO_CENTS % 100, 0);
});

test("os cartões vendem os três tamanhos do catálogo, e só o P e o M com teste", () => {
  assert.deepEqual((["p", "m", "g"] as const).map((l) => [nomeDoPlano(l), plano(l).preco, temTeste(l)]), [
    ["P · Grupos", 197, true],
    ["M · Grupos e anúncio", 297, true],
    ["G · Tudo montado", 697, false],
  ]);
});

test("o cartão não repete na lista o que já mostra no alto: grupo sem limite e equipe", () => {
  for (const letra of ["p", "m", "g"] as const) {
    const destaques = destaquesDoPlano(letra);
    assert.ok(destaques.length >= 4, letra);
    assert.doesNotMatch(destaques.join("\n"), /quantos grupos|pessoas na equipe/i);
  }
});

test("as perguntas das homes sao unicas, completas e sem vocabulario proibido", () => {
  assert.equal(HOME_FAQ.length, 8);
  assert.equal(new Set(HOME_FAQ.map(([pergunta]) => pergunta)).size, HOME_FAQ.length);
  for (const [pergunta, resposta] of HOME_FAQ) {
    assert.ok(pergunta.endsWith("?"), pergunta);
    assert.ok(resposta.length > 40, pergunta);
    assert.doesNotMatch(`${pergunta} ${resposta}`, /\bguru\b|escalar|\blead\b|piloto automático|disparo em massa|\bIA\b|medo de ban/i);
  }
});

test("a resposta do Pix diz que a assinatura e mensal, no cartao", () => {
  const pix = HOME_FAQ.find(([pergunta]) => pergunta === "Posso pagar no Pix?");
  assert.ok(pix, "pergunta do Pix sumiu");
  assert.equal(pix[1], "Por enquanto, não. A assinatura é mensal, no cartão.");
});

test("toda imagem das homes aponta pra public/home e tem tamanho declarado", () => {
  for (const [nome, img] of Object.entries(IMG)) {
    assert.match(img.src, /^\/home\/[a-z0-9-]+\.webp$/, nome);
    assert.ok(img.width > 0 && img.height > 0, nome);
  }
});
