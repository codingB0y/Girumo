import assert from "node:assert/strict";
import { test } from "node:test";
import type Stripe from "stripe";

import { PLAN_CATALOG } from "./plan-catalog";
import {
  chaveDaTroca,
  dataDaPreviaVale,
  decidirTroca,
  emCortesia,
  oQueMuda,
  paramsDaPrevia,
  paramsDaTroca,
  previaDaFatura,
  type FatosDaTroca,
} from "./trocar-plano";

const [P, M] = PLAN_CATALOG;
const LOJA = "11111111-1111-4111-8111-111111111111";
const AGORA = new Date("2026-12-26T12:00:00.000Z");
const seg = (iso: string) => Date.parse(iso) / 1000;
const INICIO = seg("2026-12-05T15:00:00.000Z");
const FIM = seg("2027-01-05T15:00:00.000Z");

const preco = (id: string, unit_amount: number, over: object = {}) =>
  ({ id, unit_amount, currency: "brl", active: true, recurring: { interval: "month", interval_count: 1 }, ...over }) as unknown as Stripe.Price;
const PRECO_P = preco("price_p", 19_700);
const PRECO_M = preco("price_m", 29_700);

function assinatura(over: Record<string, unknown> = {}, price = PRECO_P): Stripe.Subscription {
  return {
    id: "sub_1", status: "active", metadata: { tenant_id: LOJA, plan_id: "id-p", plan_code: "ESSENCIAL" },
    cancel_at_period_end: false, cancel_at: null, trial_end: null, schedule: null, pause_collection: null, discounts: [],
    latest_invoice: { status: "paid", amount_remaining: 0 },
    items: { data: [{ id: "si_1", quantity: 1, price, current_period_start: INICIO, current_period_end: FIM }] },
    ...over,
  } as unknown as Stripe.Subscription;
}

const CUPOM = { end: seg("2027-04-01T00:00:00.000Z"), source: { type: "coupon", coupon: { id: "cortesia-100-3m", percent_off: 100 } } };

function fatos(over: Partial<FatosDaTroca> = {}): FatosDaTroca {
  return { tenantId: LOJA, alvo: "GROWTH", assinaturas: [assinatura()], planoAtual: "ESSENCIAL", linha: null, montagemAberta: false, precoNovo: PRECO_M, ...over };
}
const motivo = (over: Partial<FatosDaTroca>) => {
  const d = decidirTroca(fatos(over));
  return d.tipo === "recusa" ? `${d.code}/${d.saida}` : d.tipo;
};

test("P para M e M para P trocam, em teste, ativa e em cortesia", () => {
  assert.equal(motivo({}), "troca");
  assert.equal(motivo({ alvo: "ESSENCIAL", planoAtual: "GROWTH", precoNovo: PRECO_P, assinaturas: [assinatura({}, PRECO_M)] }), "troca");
  assert.equal(motivo({ assinaturas: [assinatura({ status: "trialing", trial_end: FIM })] }), "troca");
  assert.equal(motivo({ assinaturas: [assinatura({ discounts: [CUPOM] })] }), "troca");
});

test("cada recusa tem motivo e saída", () => {
  assert.equal(motivo({ alvo: "PERFORMANCE_MAX" }), "com_o_g/whatsapp");
  assert.equal(motivo({ alvo: "FREE" }), "com_o_g/whatsapp");
  assert.equal(motivo({ planoAtual: "PERFORMANCE_MAX" }), "com_o_g/whatsapp");
  assert.equal(motivo({ montagemAberta: true }), "montagem/whatsapp");
  for (const status of ["past_due", "unpaid", "incomplete", "paused"]) {
    assert.equal(motivo({ assinaturas: [assinatura({ status })] }), "cobranca_pendente/portal", status);
  }
  assert.equal(motivo({ assinaturas: [assinatura({ cancel_at_period_end: true })] }), "cancelamento_marcado/portal");
  assert.equal(motivo({ assinaturas: [assinatura({ cancel_at: FIM })] }), "cancelamento_marcado/portal");
  assert.equal(motivo({ assinaturas: [] }), "sem_assinatura/assinar");
  assert.equal(motivo({ assinaturas: [assinatura({ status: "canceled" })] }), "sem_assinatura/assinar");
});

test("boleto da renovação ainda aberto é cobrança pendente, mesmo com a assinatura ativa", () => {
  assert.equal(motivo({ assinaturas: [assinatura({ latest_invoice: { status: "open", amount_remaining: 19_700 } })] }), "cobranca_pendente/portal");
  assert.equal(motivo({ assinaturas: [assinatura({ latest_invoice: { status: "draft", amount_remaining: 19_700 } })] }), "cobranca_saindo/previa");
  // A fatura zerada da cortesia não cobra ninguém.
  assert.equal(motivo({ assinaturas: [assinatura({ latest_invoice: { status: "draft", amount_remaining: 0 } })] }), "troca");
});

test("plano dado à mão: sem assinatura, ou por cima de uma que cobra outro plano", () => {
  const manual_grant = { granted_at: "2026-12-01T00:00:00Z" };
  const semStripe = { status: "active", planoDaLinha: "GROWTH", metadata: { manual_grant } };
  assert.equal(motivo({ alvo: "ESSENCIAL", assinaturas: [], planoAtual: null, linha: semStripe }), "plano_dado/whatsapp");
  assert.equal(motivo({ alvo: "ESSENCIAL", linha: { ...semStripe, metadata: { manual_grant, plan_code: "ESSENCIAL" } } }), "plano_dado/whatsapp");
  // Ganhou, depois assinou: o rastro fica na linha para sempre, e ela troca como qualquer uma.
  assert.equal(motivo({ linha: { status: "active", planoDaLinha: "ESSENCIAL", metadata: { manual_grant, plan_code: "ESSENCIAL" } } }), "troca");
  assert.equal(motivo({ linha: { ...semStripe, metadata: { manual_grant: { ...manual_grant, revoked_at: "2026-12-02T00:00:00Z" } } } }), "troca");
  assert.equal(motivo({ assinaturas: [], linha: { ...semStripe, status: "canceled" } }), "sem_assinatura/assinar");
});

test("o plano que já é o dela: nada muda, nem com cancelamento marcado", () => {
  assert.equal(motivo({ alvo: "ESSENCIAL" }), "nada_muda");
  assert.equal(motivo({ alvo: "ESSENCIAL", assinaturas: [assinatura({ cancel_at_period_end: true })] }), "nada_muda");
});

test("add-on não é plano; duas assinaturas, item a mais, ciclo anual ou preço zerado vão para o WhatsApp", () => {
  const addon = assinatura({ id: "sub_ig", status: "past_due", metadata: { tenant_id: LOJA, addon: "instagram" } });
  assert.equal(motivo({ assinaturas: [addon, assinatura()] }), "troca");
  const especial = (over: Partial<FatosDaTroca>) => assert.equal(motivo(over), "caso_especial/whatsapp");
  especial({ assinaturas: [assinatura(), assinatura({ id: "sub_2" })] });
  especial({ assinaturas: [assinatura({ metadata: { tenant_id: "outra-loja" } })] });
  especial({ assinaturas: [assinatura({ schedule: "sub_sched_1" })] });
  especial({ assinaturas: [assinatura({ pause_collection: { behavior: "void" } })] });
  especial({ assinaturas: [assinatura({ items: { data: [] } })] });
  especial({ planoAtual: null });
  especial({ precoNovo: null });
  especial({ precoNovo: preco("price_m", 29_700, { active: false }) });
  especial({ assinaturas: [assinatura({}, preco("price_ano", 197_000, { recurring: { interval: "year", interval_count: 1 } }))] });
  especial({ assinaturas: [assinatura({}, preco("price_zero", 0))] });
});

test("cortesia: cupom de 100% vivo, ou a data de volta ainda por vir", () => {
  assert.equal(emCortesia(assinatura(), AGORA), false);
  assert.equal(emCortesia(assinatura({ discounts: [CUPOM] }), AGORA), true);
  assert.equal(emCortesia(assinatura({ discounts: [{ ...CUPOM, end: seg("2026-12-01T00:00:00Z") }] }), AGORA), false);
  assert.equal(emCortesia(assinatura({ discounts: [{ ...CUPOM, source: { type: "coupon", coupon: { percent_off: 20 } } }] }), AGORA), false);
  assert.equal(emCortesia(assinatura({ metadata: { tenant_id: LOJA, courtesy_until: "2027-01-10T00:00:00.000Z" } }), AGORA), true);
  assert.equal(emCortesia(assinatura({ metadata: { tenant_id: LOJA, courtesy_until: "2026-01-10T00:00:00.000Z" } }), AGORA), false);
});

const DATA = seg("2026-12-26T12:00:00.000Z");
const troca = (sub = assinatura()) => ({ sub, precoNovo: PRECO_M, planId: "id-m", planCode: "GROWTH", prorationDate: DATA, agora: AGORA });

test("a prévia e a troca levam o mesmo item, o mesmo preço e a mesma data", () => {
  const previa = paramsDaPrevia(troca());
  const muda = paramsDaTroca(troca());
  assert.deepEqual(previa, {
    subscription: "sub_1",
    subscription_details: { items: [{ id: "si_1", price: "price_m" }], proration_behavior: "create_prorations", proration_date: DATA },
  });
  assert.deepEqual(muda, {
    items: [{ id: "si_1", price: "price_m" }],
    proration_behavior: "create_prorations",
    proration_date: DATA,
    metadata: { plan_id: "id-m", plan_code: "GROWTH" },
  });
});

test("no teste o fim não é mandado; na cortesia não há rateio, nem data, e o cupom não é tocado", () => {
  const teste = paramsDaTroca(troca(assinatura({ status: "trialing", trial_end: FIM })));
  assert.ok(!("trial_end" in teste));
  const cortesia = troca(assinatura({ discounts: [CUPOM] }));
  assert.deepEqual(paramsDaTroca(cortesia), {
    items: [{ id: "si_1", price: "price_m" }], proration_behavior: "none", metadata: { plan_id: "id-m", plan_code: "GROWTH" },
  });
  assert.deepEqual(paramsDaPrevia(cortesia).subscription_details, { items: [{ id: "si_1", price: "price_m" }], proration_behavior: "none" });
});

test("a chave é a mesma nos dois cliques e outra em cada prévia e em cada sentido", () => {
  const chave = chaveDaTroca(troca());
  assert.equal(chave, chaveDaTroca(troca()));
  assert.equal(chave, `trocar-plano:sub_1:price_p:price_m:${DATA}`);
  assert.notEqual(chave, chaveDaTroca({ ...troca(), prorationDate: DATA + 1 }));
});

test("a data da prévia vale 15 minutos, e só dentro do ciclo de agora", () => {
  const vale = (d: unknown, sub = assinatura()) => dataDaPreviaVale(d, sub, AGORA);
  assert.equal(vale(DATA), true);
  assert.equal(vale(DATA - 15 * 60), true);
  assert.equal(vale(DATA - 15 * 60 - 1), false);
  assert.equal(vale(DATA + 6), false);
  for (const torto of [undefined, null, "1", 1.5, Number.NaN]) assert.equal(vale(torto), false);
  // Renovou entre a prévia e o clique.
  const renovada = assinatura();
  renovada.items.data[0].current_period_start = DATA - 10;
  assert.equal(vale(DATA - 60, renovada), false);
});

const linha = (amount: number, proration: boolean, start = DATA) =>
  ({ amount, period: { start, end: FIM }, parent: { type: "subscription_item_details", subscription_item_details: { proration }, invoice_item_details: null } });
const fatura = (amount_due: number, ...data: object[]) => ({ amount_due, lines: { data } }) as unknown as Stripe.Invoice;

test("a prévia separa a mensalidade do acerto dos dias", () => {
  const p = previaDaFatura(fatura(34_500, linha(-6_300, true), linha(11_100, true), linha(29_700, false)), troca());
  assert.deepEqual(p, { fase: "ativa", quando: "2027-01-05T15:00:00.000Z", mensalCents: 29_700, diferencaCents: 4_800, totalCents: 34_500, cortesiaAte: null });
});

test("o acerto de uma troca anterior entra no total, e não na conta dos dias desta", () => {
  const p = previaDaFatura(fatura(42_500, linha(8_000, true, DATA - 86_400), linha(4_800, true), linha(29_700, false)), troca());
  assert.deepEqual([p.diferencaCents, p.totalCents], [4_800, 42_500]);
});

test("a prévia do teste cai no fim do teste, e a da cortesia diz quando a cobrança volta", () => {
  const fimDoTeste = seg("2026-12-30T15:00:00.000Z");
  const teste = previaDaFatura(fatura(29_700, linha(29_700, false)), troca(assinatura({ status: "trialing", trial_end: fimDoTeste })));
  assert.equal(teste.fase, "teste");
  assert.equal(teste.quando, "2026-12-30T15:00:00.000Z");
  const sub = assinatura({ discounts: [CUPOM], metadata: { tenant_id: LOJA, courtesy_until: "2027-04-05T15:00:00.000Z" } });
  const cortesia = previaDaFatura(fatura(0, linha(29_700, false)), troca(sub));
  assert.equal(cortesia.fase, "cortesia");
  assert.equal(cortesia.cortesiaAte, "2027-04-05T15:00:00.000Z");
  assert.equal(cortesia.totalCents, 0);
});

const NENHUM = { journey: false, chat: false, instagram: false };
const muda = (de: typeof P, para: typeof P, over: object = {}) =>
  oQueMuda({ de, para, switches: NENHUM, lista: [...de.features], yampiEmUso: false, ...over });

test("subir ganha o que o M liga; descer perde o que o plano tinha ligado", () => {
  assert.deepEqual(muda(P, M), { ganha: ["journey", "ads", "full_site", "chat", "yampi"], perde: [], fica: [] });
  const ligadas = { ...NENHUM, journey: true, chat: true };
  assert.deepEqual(muda(M, P, { switches: ligadas }), { ganha: [], perde: ["journey", "ads", "full_site", "chat", "yampi"], fica: [] });
});

test("o que o admin ligou à mão fica, e a Yampi em uso só fica com a Jornada", () => {
  const ligadas = { ...NENHUM, journey: true, chat: true };
  const semNome = muda(M, P, { switches: ligadas, lista: ["ads", "full_site", "yampi"], yampiEmUso: true });
  assert.deepEqual(semNome, { ganha: [], perde: ["ads", "full_site"], fica: ["journey", "chat", "yampi"] });
  assert.ok(muda(M, P, { switches: ligadas, yampiEmUso: true }).perde.includes("yampi"));
  // Loja de antes (lista nula): Jornada e chat ligados contam como à mão.
  assert.deepEqual(muda(M, P, { switches: ligadas, lista: null }).fica, ["journey", "chat"]);
});

test("o que o admin desligou à mão não aparece como perdido", () => {
  assert.deepEqual(muda(M, P, { switches: { ...NENHUM, chat: true } }).perde, ["ads", "full_site", "chat", "yampi"]);
});

test("quem já tem ligado o que o M dá não lê que ganhou", () => {
  assert.deepEqual(muda(P, M, { switches: { ...NENHUM, journey: true }, lista: [] }).ganha, ["ads", "full_site", "chat", "yampi"]);
  assert.deepEqual(muda(P, M, { lista: null }).ganha, ["journey", "chat"]);
});
