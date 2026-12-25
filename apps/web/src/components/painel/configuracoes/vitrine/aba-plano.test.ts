import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { subscriptionNotice } from "@/lib/billing/subscription-access";
import { AbaPlano, type PropsDoPlano } from "./aba-plano";

const noop = () => {};
/** 12:00 de Brasília em 10/10: a tela mostra "10/10". */
const FIM = "2026-10-10T15:00:00.000Z";

function html(over: Partial<PropsDoPlano> = {}): string {
  const props: PropsDoPlano = {
    carga: "ok",
    nome: "Growth",
    codigo: "GROWTH",
    vigente: true,
    recado: null,
    renovaEm: FIM,
    estado: "active",
    precoCents: 29700,
    planos: [],
    cargaDosPlanos: "ok",
    assinando: null,
    abrindoPortal: false,
    erro: null,
    onAssinar: noop,
    onPortal: noop,
    ...over,
  };
  return renderToStaticMarkup(createElement(AbaPlano, props));
}

test("assinatura paga continua como era: Ativa, Renova em, Cancelar assinatura", () => {
  const h = html();
  assert.match(h, />Ativa</);
  assert.match(h, /Renova em 10\/10/);
  assert.match(h, /Cancelar assinatura/);
});

test("teste mostra data e valor da 1ª cobrança e nunca Renova em", () => {
  const h = html({ estado: "trial", recado: subscriptionNotice("trial", FIM) });
  assert.match(h, />Teste grátis</);
  // "/mês" como a faixa e o modal: sem ele, R$ 297 lê como cobrança única.
  assert.match(h, /Teste grátis · 1ª cobrança de R\$\s?297\/mês em 10\/10/);
  assert.match(h, /Cancelar teste \(sem cobrança\)/);
  assert.doesNotMatch(h, /Renova em|>Ativa<|Cancelar assinatura/);
});

test("teste sem preço conhecido não inventa valor", () => {
  const h = html({ estado: "trial", precoCents: null, recado: subscriptionNotice("trial", FIM) });
  assert.match(h, /Teste grátis · 1ª cobrança em 10\/10/);
  assert.doesNotMatch(h, /R\$/);
});

test("teste cancelado no portal termina sem cobrança e nunca anuncia a cobrança", () => {
  const h = html({ estado: "trial_canceled", recado: subscriptionNotice("trial_canceled", FIM) });
  assert.match(h, /Teste cancelado — termina em 10\/10 sem cobrança\./);
  assert.doesNotMatch(h, /Renova em|1ª cobrança|R\$/);
  // Concede o plano até o fim, mas não é assinatura paga: "Ativa" diria que já cobra.
  assert.doesNotMatch(h, />Ativa</);
  // Já cancelado: oferecer "cancelar" de novo confunde. O portal desfaz, se quiser.
  assert.doesNotMatch(h, /Cancelar teste|Cancelar assinatura/);
  assert.match(h, /Gerenciar cobrança/);
});

test("assinatura paga cancelada no portal diz até quando vale e nunca Renova em", () => {
  const h = html({ estado: "canceling", recado: subscriptionNotice("canceling", FIM) });
  assert.match(h, /Assinatura cancelada — acesso até 10\/10, sem nova cobrança\./);
  assert.doesNotMatch(h, /Renova em/);
  // Já cancelada: "Cancelar assinatura" de novo confunde. O portal desfaz, se quiser.
  assert.doesNotMatch(h, /Cancelar assinatura/);
  assert.match(h, /Gerenciar cobrança/);
});

test("boleto emitido diz que o acesso está liberado e nunca Renova em", () => {
  const h = html({ estado: "pending_payment", recado: subscriptionNotice("pending_payment", FIM) });
  assert.match(h, />Ativa</);
  assert.match(h, /Boleto emitido — seu acesso já está liberado\. Confirmamos assim que o pagamento compensar\./);
  // O dinheiro ainda não caiu: anunciar renovação diz que já está pago.
  assert.doesNotMatch(h, /Renova em/);
});

test("erro do checkout chega à tela (409 de quem está no teste)", () => {
  const msg = "Você está no teste grátis. Para trocar de plano, use Gerenciar cobrança em Configurações › Plano.";
  const h = html({ estado: "trial", erro: msg });
  assert.match(h, /role="alert"/);
  assert.ok(h.includes(msg));
});

test("nenhum estado do teste fala em reembolso", () => {
  const todos = [
    html({ estado: "trial", recado: subscriptionNotice("trial", FIM) }),
    html({ estado: "trial_canceled", recado: subscriptionNotice("trial_canceled", FIM) }),
    html({ estado: "trial_card_reused", vigente: false, recado: subscriptionNotice("trial_card_reused") }),
  ].join("\n");
  assert.doesNotMatch(todos, /reembols|devolu|garantia/i);
});
