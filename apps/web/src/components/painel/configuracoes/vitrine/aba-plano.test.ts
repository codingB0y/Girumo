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
    onTrocar: noop,
    onPortal: noop,
    ...over,
  };
  return renderToStaticMarkup(createElement(AbaPlano, props));
}

/** Só a etiqueta do plano dela, sem a lista de troca, que traz o preço do G. */
const etiqueta = (h: string) => h.split("Trocar de plano")[0];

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
  assert.doesNotMatch(etiqueta(h), /R\$/);
});

test("teste cancelado no portal termina sem cobrança e nunca anuncia a cobrança", () => {
  const h = html({ estado: "trial_canceled", recado: subscriptionNotice("trial_canceled", FIM) });
  assert.match(h, /Teste cancelado — termina em 10\/10 sem cobrança\./);
  assert.doesNotMatch(etiqueta(h), /Renova em|1ª cobrança|R\$/);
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
  const msg = "Você está no teste grátis. Para trocar de plano, vá em Configurações › Plano.";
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

// ── A lista de troca ────────────────────────────────────────────────────────

const PLANOS = [
  { id: "1", code: "ESSENCIAL", name: "Essencial", price_cents: 19700, stripe_price_id: "price_p", sort_order: 1 },
  { id: "2", code: "GROWTH", name: "Growth", price_cents: 29700, stripe_price_id: "price_m", sort_order: 2 },
  { id: "3", code: "PERFORMANCE_MAX", name: "Operação", price_cents: 49700, stripe_price_id: "price_g", sort_order: 3 },
];
const botoes = (h: string) => h.match(/Ver o que libera/g)?.length ?? 0;
const trocas = (h: string) => h.match(/Ver o que muda/g)?.length ?? 0;
const conversas = (h: string) => h.match(/>Falar com a Girumo</g)?.length ?? 0;

test("quem está no M troca para o P sozinha e fala com a Girumo para o G, no nome e no preço do banco", () => {
  const h = html({ planos: PLANOS });
  assert.match(h, /P · Grupos/);
  assert.match(h, />Operação</);
  assert.match(h, /R\$\s?497 por mês\. A gente monta em uma semana\./);
  assert.doesNotMatch(h, /697|Essencial/);
  assert.equal(trocas(h), 1);
  assert.equal(botoes(h), 0);
  assert.equal(conversas(h), 1);
  assert.match(h, /href="https:\/\/wa\.me\/[^"]*text=Ol%C3%A1/);
});

test("quem está no G fala com a Girumo para descer e não vê botão que o checkout recusaria", () => {
  const h = html({ planos: PLANOS, codigo: "PERFORMANCE_MAX", nome: "Operação" });
  assert.equal(botoes(h), 0);
  assert.equal(conversas(h), 2);
  assert.match(h, new RegExp(encodeURIComponent("mudar para o plano P")));
  assert.doesNotMatch(h, /[46]97/);
});

test("quem teve o G e cancelou assina P ou M sozinha", () => {
  const h = html({ planos: PLANOS, codigo: "PERFORMANCE_MAX", nome: "Operação", vigente: false, estado: "canceled" });
  assert.equal(botoes(h), 2);
  assert.equal(conversas(h), 1);
});

test("no G com pagamento atrasado a conversa continua; o checkout recusaria P e M", () => {
  for (const estado of ["payment_failed", "pending_expired"] as const) {
    const h = html({ planos: PLANOS, codigo: "PERFORMANCE_MAX", vigente: false, estado });
    assert.equal(botoes(h), 0);
    assert.equal(conversas(h), 2);
    assert.doesNotMatch(h, /[46]97/);
  }
});

test("catálogo que falhou avisa, e o G não aparece como se fosse o único", () => {
  const h = html({ planos: [], cargaDosPlanos: "erro" });
  assert.match(h, /Não deu para carregar os outros planos/);
  assert.doesNotMatch(h, /[46]97/);
  assert.equal(conversas(html({ planos: [], cargaDosPlanos: "erro", codigo: "PERFORMANCE_MAX" })), 1);
  assert.doesNotMatch(html({ planos: [], cargaDosPlanos: "carregando" }), /[46]97/);
});

test("cada conversa diz de qual plano é", () => {
  const h = html({ planos: PLANOS, codigo: "PERFORMANCE_MAX" });
  assert.match(h, /aria-label="Falar com a Girumo sobre o plano P \(abre o WhatsApp\)"/);
  assert.match(h, /aria-label="Falar com a Girumo sobre o plano M \(abre o WhatsApp\)"/);
});

test("sem plano que ela possa assinar, o G continua lá", () => {
  const h = html({ planos: [] });
  assert.equal(conversas(h), 1);
  assert.doesNotMatch(h, /Nenhum outro plano/);
});

test("com assinatura viva o botão é o da troca; sem ela, o de assinar", () => {
  for (const estado of ["active", "trial", "trial_canceled", "canceling", "pending_payment", "pending_expired", "payment_failed"] as const) {
    assert.deepEqual([trocas(html({ planos: PLANOS, estado })), botoes(html({ planos: PLANOS, estado }))], [1, 0], estado);
  }
  for (const estado of ["canceled", "trial_card_reused", "none"] as const) {
    assert.deepEqual([trocas(html({ planos: PLANOS, estado, vigente: false })), botoes(html({ planos: PLANOS, estado, vigente: false }))], [0, 1], estado);
  }
  assert.deepEqual([trocas(html({ planos: PLANOS, codigo: "FREE" })), botoes(html({ planos: PLANOS, codigo: "FREE" }))], [0, 2]);
});
