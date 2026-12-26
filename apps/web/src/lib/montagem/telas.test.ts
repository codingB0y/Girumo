import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { textoDoOk } from "@/components/painel/montagem/ok-da-montagem";
import { TelaDaMontagem } from "@/components/painel/montagem/tela-da-montagem";
import { setupEndedEmail, setupEndingEmail } from "@/lib/email/templates";

import { ITENS_DA_MONTAGEM } from "./itens";

const desenhar = (itens: Parameters<typeof TelaDaMontagem>[0]["itens"]) =>
  renderToStaticMarkup(React.createElement(TelaDaMontagem, { venceEm: "2027-01-25T15:00:00Z", itens }));

test("a tela diz o que está pronto, o que falta, o que não leu, onde ver e até quando dar o ok", () => {
  const html = desenhar(ITENS_DA_MONTAGEM.map(({ id }, i) => ({ id, estado: i === 0 ? "pronto" : i === 1 ? "sem_leitura" : "falta" })));
  assert.match(html, /1 de 9 prontos\./);
  assert.match(html, /Não deu para conferir agora/);
  for (const { ver, titulo } of ITENS_DA_MONTAGEM) assert.ok(html.includes(`href="${ver}"`) && html.includes(titulo), titulo);
  assert.match(html, /até 25\/01 para dar o ok/);
  assert.match(html, /A primeira cobrança só vem depois que você conferir a lista e der o seu ok\. Sem ok até 25\/01, acabou, sem cobrança\./);
  assert.match(desenhar(ITENS_DA_MONTAGEM.map(({ id }) => ({ id, estado: "pronto" }))), /Está tudo pronto\./);
});

test("os dois e-mails: nome escapado, prazo e nenhuma cobrança", () => {
  const aviso = setupEndingEmail("<b>Ana</b> Exemplo", "https://app.exemplo", "25/01");
  assert.ok(!aviso.html.includes("<b>Ana"));
  assert.match(aviso.html, /https:\/\/app\.exemplo\/painel\/montagem/);
  assert.match(aviso.html, /até 25\/01/);
  assert.match(setupEndedEmail("Ana", "https://app.exemplo").html, /não foi cobrada/);
});

test("antes de confirmar, ela lê quanto sai hoje e quanto sai todo mês, e quem está no teste lê que ele acaba", () => {
  const v = { hojeCents: 50_050, porMesCents: 69_700, vistoEm: 1 };
  for (const jeito of ["checkout", "teste", "assinatura"] as const) {
    const texto = textoDoOk({ jeito, ...v }).replace(/\u00a0/g, " ");
    assert.ok(texto.includes("R$ 500,50") && texto.includes("R$ 697 por mês"), texto);
    assert.equal(texto.includes("teste grátis acaba agora"), jeito === "teste");
  }
});
