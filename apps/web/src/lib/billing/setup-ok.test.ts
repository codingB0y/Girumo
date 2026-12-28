import assert from "node:assert/strict";
import { afterEach, before, beforeEach, test } from "node:test";

import { tentativas } from "@/test/sem-rede";
import { servirBanco } from "@/test/banco-em-memoria";
import type { Linha } from "@/test/postgrest-filtrante";

import { PLAN_CATALOG } from "./plan-catalog";

/**
 * O ok do G, do clique à montagem paga. O Stripe é uma porta falsa que guarda o que pediram; os eventos dele entram pela rota do
 * webhook, assinados com um segredo inventado. `sem-rede` barra qualquer saída.
 */

const [P, M, G] = PLAN_CATALOG;
const LOJA = "11111111-1111-4111-8111-111111111111";
const DONA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PLANO = { p: "22222222-2222-4222-8222-000000000001", m: "22222222-2222-4222-8222-000000000002", g: "22222222-2222-4222-8222-000000000003" };
const SEGREDO = "whsec_" + "segredo_inventado";
const LISTA_G = [...G.features];
const QUEM = { tenantId: LOJA, authUserId: DONA, actorUserId: DONA, email: "dona@loja-exemplo.test" };

const banco = servirBanco(
  {
    setup_orders: () => ({ warned_at: null, closed_at: null, closed_reason: null, settled_at: null, ended_notified_at: null, ok_at: null, ok_by: null, opened_at: new Date().toISOString() }),
    subscriptions: () => ({ stripe_subscription_id: null, stripe_customer_id: null, stripe_event_created_at: null, stripe_price_id: null }),
    tenant_settings: () => ({ journey_enabled: false, chat_enabled: false, instagram_enabled: false, instagram_disabled_at: null, plan_features: null }),
  },
  { setup_orders: (a, b) => a.tenant_id === b.tenant_id && a.closed_at === null && b.closed_at === null, subscriptions: (a, b) => a.tenant_id === b.tenant_id },
);

type Sub = { id: string; status: string; customer: string; metadata: Record<string, string>; price: string; discounts: unknown[]; cancel_at_period_end: boolean; latest_invoice?: { status: string } };
let feito: string[] = [];
let subs: Sub[] = [];
let precos: Linha[] = [];
let sessoes: { id: string; url: string; status: string; params: Linha }[] = [];
let falha: Record<string, Error | undefined> = {};
let chaves: Record<string, unknown> = {};
let hoje = 50_000;
let segundo = 0;

let stripe: import("stripe").default;
let Stripe: typeof import("stripe").default;
let ok: typeof import("./setup-ok");
let api: typeof import("./setup-order");
let deps: import("./apply-plan").ApplyPlanDeps;
let webhook: typeof import("@/app/api/billing/webhook/route").POST;

const paraFora = (s: Sub) => ({ ...s, object: "subscription", cancel_at: null, canceled_at: null, items: { data: [{ id: `si_${s.id}`, current_period_start: 1, current_period_end: 2, price: { id: s.price, unit_amount: s.price === "price_antigo" ? 12_300 : 1 } }] } });
const passo = (nome: string) => {
  if (falha[nome]) throw falha[nome];
  feito.push(nome);
};
async function* cada<T>(l: T[]) {
  yield* l;
}
/** Repetiu a chave de idempotência: o Stripe devolve a resposta de antes. */
function umaVez<T>(chave: string | undefined, fazer: () => T): T {
  if (chave && chave in chaves) return chaves[chave] as T;
  const r = fazer();
  if (chave) chaves[chave] = r;
  return r;
}

before(async () => {
  process.env.STRIPE_SECRET_KEY = "sk_" + "test_falsa";
  process.env.STRIPE_WEBHOOK_SECRET = SEGREDO;
  ({ default: Stripe } = await import("stripe"));
  stripe = (await import("./stripe")).getStripe();
  ok = await import("./setup-ok");
  api = await import("./setup-order");
  ({ POST: webhook } = await import("@/app/api/billing/webhook/route"));
  const nada = async () => undefined;
  deps = { ...(await import("./apply-plan")).DEPS, invalidateSite: () => {}, clearSourceAlerts: nada, disconnectMeta: async () => true, disconnectWhatsapp: async () => true };
  Object.assign(stripe, {
    prices: {
      list: async (p: { lookup_keys: string[] }) => (passo("prices.list"), { data: precos.filter((x) => p.lookup_keys.includes(String(x.lookup_key))) }),
      create: async (p: Linha, o: { idempotencyKey: string }) => umaVez(o.idempotencyKey, () => (passo("prices.create"), precos.push({ id: "price_g", ...p, recurring: { interval: "month", interval_count: 1, usage_type: "licensed" } }), precos.at(-1))),
    },
    products: { create: async (p: Linha, o: { idempotencyKey: string }) => umaVez(o.idempotencyKey, () => (passo("products.create"), { id: "prod_g", ...p })) },
    customers: { create: async () => (passo("customers.create"), { id: "cus_novo" }) },
    invoices: { createPreview: async (p: Linha) => (passo("previa"), (previa = p), { amount_due: hoje }) },
    checkout: {
      sessions: {
        list: (p: { status: string }) => cada(sessoes.filter((s) => s.status === p.status).map((s) => ({ ...s, mode: "subscription", metadata: s.params.metadata }))),
        create: async (params: Linha) => (passo("checkout"), sessoes.push({ id: `cs_${sessoes.length}`, url: `https://pagar.exemplo/${sessoes.length}`, status: "open", params }), sessoes.at(-1)),
        expire: async (id: string) => (passo("fecha checkout"), void (sessoes.find((s) => s.id === id)!.status = "expired")),
      },
    },
    subscriptions: {
      list: (p: { customer: string; expand?: string[] }) => {
        if (falha["subs.list"]) throw falha["subs.list"];
        // Sem o expand, a fatura vem só como id, como no Stripe.
        return cada(subs.filter((s) => s.customer === p.customer).map((s) => ({ ...paraFora(s), latest_invoice: p.expand?.includes("data.latest_invoice") ? (s.latest_invoice ?? { status: "paid" }) : "in_1" })));
      },
      retrieve: async (id: string) => paraFora(subs.find((s) => s.id === id)!),
      cancel: async (id: string, p?: Linha) => (passo(`cancela ${id} ${JSON.stringify(p ?? {})}`), void (subs.find((s) => s.id === id)!.status = "canceled")),
      update: async (id: string, p: Linha, o: { idempotencyKey: string }) =>
        umaVez(o.idempotencyKey, () => {
          passo("cobra");
          pedidoDeTroca = p;
          Object.assign(subs.find((s) => s.id === id)!, { price: (p.items as { price: string }[])[0].price, status: "active", metadata: p.metadata });
          return {};
        }),
    },
  });
});
let pedidoDeTroca: Linha = {};
let previa: Linha = {};
beforeEach(() => {
  [feito, subs, precos, sessoes, falha, chaves, pedidoDeTroca] = [[], [], [], [], {}, {}, {}];
  hoje = 50_000;
  segundo = Math.floor(Date.now() / 1000);
  banco.falhar = null;
  banco.tabelas = {
    organizations: [{ id: LOJA, tenant_id: LOJA, status: "active", closed_at: null, stripe_customer_id: "cus_exemplo" }],
    plans: [
      { id: PLANO.p, code: "ESSENCIAL", stripe_price_id: "price_p", active: true, sort_order: 1 },
      { id: PLANO.m, code: "GROWTH", stripe_price_id: "price_m", active: true, sort_order: 2 },
      { id: PLANO.g, code: "PERFORMANCE_MAX", stripe_price_id: null, active: true, sort_order: 3 },
    ],
    subscriptions: [], tenant_settings: [], setup_orders: [], logs: [], admin_alerts: [], ig_flows: [], ig_runs: [], notifications: [], meta_ads_connections: [], journey_whatsapp: [], funnel_events: [],
  };
});
afterEach(() => assert.deepEqual(tentativas, [], "nada saiu para a rede"));

const ordem = () => banco.tabelas.setup_orders.at(-1)!;
const ajustes = () => banco.tabelas.tenant_settings[0];
const linha = () => banco.tabelas.subscriptions[0];
const vezes = (nome: string) => feito.filter((f) => f === nome).length;
const agoraMais = (ms: number) => new Date(Date.now() + ms);

function comPlano(plano: "p" | "m", status = "active") {
  subs.push({ id: "sub_1", status, customer: "cus_exemplo", metadata: { tenant_id: LOJA, plan_id: PLANO[plano], plan_code: plano === "p" ? P.code : M.code }, price: `price_${plano}`, discounts: [], cancel_at_period_end: false });
  banco.tabelas.subscriptions.push({
    id: "linha", tenant_id: LOJA, plan_id: PLANO[plano], status, stripe_subscription_id: "sub_1", stripe_customer_id: "cus_exemplo", stripe_price_id: `price_${plano}`,
    stripe_event_created_at: new Date((segundo - 100) * 1000).toISOString(), cancel_at_period_end: false, canceled_at: null, updated_at: "2026-12-01T00:00:00.000Z", metadata: { stripe_status: status },
  });
}
const naMao = () => void banco.tabelas.subscriptions.push({ id: "linha", tenant_id: LOJA, plan_id: PLANO.m, status: "active", stripe_subscription_id: null, stripe_customer_id: null, cancel_at_period_end: false, canceled_at: null, updated_at: "2026-12-01T00:00:00.000Z", metadata: { manual_grant: { granted_at: "2026-11-01T00:00:00.000Z" } } });
const abrir = async () => assert.equal((await api.openSetup(LOJA, ADMIN, undefined, deps)).ok, true);

async function evento(sub: Sub, type = "customer.subscription.updated"): Promise<number> {
  const corpo = JSON.stringify({ id: `evt_${++segundo}`, created: segundo, type, data: { object: paraFora(sub) } });
  const assinado = stripe.webhooks.generateTestHeaderString({ payload: corpo, secret: SEGREDO });
  return (await webhook(new Request("http://girumo.test/api/billing/webhook", { method: "POST", headers: { "stripe-signature": assinado }, body: corpo }))).status;
}
async function darOk(agora = new Date()) {
  const v = await ok.verOk(stripe, QUEM, agora);
  assert.ok(v.jeito !== "paga");
  return ok.darOk(stripe, QUEM, v, agora);
}
/** Ela paga na página do Stripe: nasce a assinatura com o metadata da sessão. */
function pagarCheckout(i = 0): Sub {
  const s = sessoes[i];
  s.status = "complete";
  subs.push({ id: "sub_g", status: "active", customer: String(s.params.customer), metadata: (s.params.subscription_data as { metadata: Record<string, string> }).metadata, price: "price_g", discounts: [], cancel_at_period_end: false });
  return subs.at(-1)!;
}
function conferirPaga(nome: string) {
  assert.deepEqual([ordem().closed_reason, !!ordem().settled_at, ordem().ok_by], ["paga", true, DONA], nome);
  assert.deepEqual([linha().plan_id, linha().status, ajustes().plan_features, ajustes().instagram_enabled], [PLANO.g, "active", LISTA_G, true], nome);
}

test("os cinco começos, com loja de antes e com lista: cobra uma vez, e só o webhook fecha", async () => {
  for (const lista of [null, []]) {
    for (const comeco of ["sem plano", "à mão", "em teste", "P", "M", "P com add-on"]) {
      const nome = `${comeco}, lista ${lista}`;
      Object.assign(banco.tabelas, { subscriptions: [], tenant_settings: [], setup_orders: [] });
      [subs, sessoes, feito, chaves] = [[], [], [], {}];
      if (comeco === "à mão") naMao();
      if (comeco === "em teste") comPlano("p", "trialing");
      if (comeco === "P" || comeco === "M") comPlano(comeco === "P" ? "p" : "m");
      if (comeco === "P com add-on") {
        comPlano("p");
        subs.push({ id: "sub_ig", status: "active", customer: "cus_exemplo", metadata: { tenant_id: LOJA, addon: "instagram" }, price: "price_ig", discounts: [], cancel_at_period_end: false });
      }
      banco.tabelas.tenant_settings.push({ tenant_id: LOJA, journey_enabled: false, chat_enabled: false, instagram_enabled: comeco === "P com add-on", instagram_disabled_at: null, plan_features: lista });
      await abrir();
      assert.deepEqual(feito, [], `${nome}: nada no Stripe antes do ok`);

      const r = await darOk();
      assert.equal(ordem().closed_at, null, `${nome}: o clique não fecha`);
      if (comeco === "sem plano" || comeco === "à mão") {
        assert.ok("url" in r, nome);
        assert.equal(await evento(pagarCheckout()), 200);
        assert.equal(vezes("cobra"), 0);
      } else {
        assert.deepEqual([r, vezes("cobra"), vezes("checkout")], [{ paga: true }, 1, 0], nome);
        assert.deepEqual([pedidoDeTroca.trial_end, pedidoDeTroca.billing_cycle_anchor], comeco === "em teste" ? ["now", undefined] : [undefined, "now"]);
        assert.deepEqual(pedidoDeTroca.items, [{ id: "si_sub_1", price: "price_g" }]);
        // O valor mostrado só vale se a prévia e a cobrança pedirem a mesma coisa.
        const { metadata, payment_behavior, ...troca } = pedidoDeTroca;
        assert.ok(metadata && payment_behavior);
        assert.deepEqual(previa, { customer: "cus_exemplo", subscription: "sub_1", subscription_details: troca });
        assert.deepEqual([troca.proration_behavior, typeof troca.proration_date], ["create_prorations", comeco === "em teste" ? "undefined" : "number"]);
        assert.equal(pedidoDeTroca.payment_behavior, "error_if_incomplete");
        assert.equal((pedidoDeTroca.metadata as Linha).plan_id, PLANO.g);
        assert.equal(await evento(subs[0]), 200);
      }
      conferirPaga(nome);
      if (comeco === "P com add-on") {
        assert.ok((feito as string[]).includes('cancela sub_ig {"prorate":true,"invoice_now":true}'), "sai na hora, com crédito");
        assert.equal(await evento(subs[1], "customer.subscription.deleted"), 200);
        assert.equal(ajustes().instagram_enabled, true, "o Instagram não pisca");
      }
      assert.equal(vezes("prices.create"), lista === null && comeco === "sem plano" ? 1 : 0, "o preço nasce uma vez só");
    }
  }
  assert.equal(banco.tabelas.plans[2].stripe_price_id, "price_g");
});

test("o checkout sai sem teste, com cartão, com o metadata de sempre e o id da montagem", async () => {
  await abrir();
  await darOk();
  const p = sessoes[0].params;
  assert.deepEqual(p.metadata, { tenant_id: LOJA, plan_id: PLANO.g, plan_code: "PERFORMANCE_MAX", setup_order_id: ordem().id, ok_by: DONA });
  assert.deepEqual(p.subscription_data, { metadata: p.metadata });
  assert.deepEqual([p.payment_method_types, p.line_items], [["card"], [{ price: "price_g", quantity: 1 }]]);
});

test("largou o checkout: a montagem segue aberta, e o próximo ok volta para a mesma página; vencida a página, abre outra", async () => {
  await abrir();
  const a = await darOk();
  assert.deepEqual([ordem().closed_at, ordem().ok_at], [null, null]);
  assert.deepEqual(await darOk(), a);
  assert.equal(vezes("checkout"), 1);
  sessoes[0].status = "expired";
  assert.notDeepEqual(await darOk(), a);
});

test("dois cliques e duas abas ao mesmo tempo: cobra uma vez", async () => {
  comPlano("p");
  await abrir();
  const agora = new Date();
  const v = await ok.verOk(stripe, QUEM, agora);
  assert.ok(v.jeito === "assinatura");
  const rs = await Promise.allSettled([1, 2, 3].map(() => ok.darOk(stripe, QUEM, v, agora)));
  assert.deepEqual([vezes("cobra"), rs.filter((r) => r.status === "fulfilled").length], [1, 1]);
  // De novo, antes de o aviso do Stripe chegar e depois de a vez vencer: ela já paga, e não cobra.
  const depois = agoraMais(3 * 60_000);
  assert.deepEqual(await ok.verOk(stripe, QUEM, depois), { jeito: "paga" });
  assert.deepEqual(await ok.darOk(stripe, QUEM, { hojeCents: v.hojeCents, vistoEm: Math.floor(depois.getTime() / 1000) }, depois), { paga: true });
  assert.equal(vezes("cobra"), 1);
  // O reenvio do Stripe também não.
  assert.deepEqual([await evento(subs[0]), await evento(subs[0])], [200, 200]);
  assert.equal(vezes("cobra"), 1);
  conferirPaga("reenvio");
});

test("fora do prazo, encerrada ou sem montagem: recusa sem falar com o Stripe", async () => {
  await assert.rejects(ok.verOk(stripe, QUEM), /Não há montagem/);
  await abrir();
  const v = { hojeCents: G.priceCents, vistoEm: segundo };
  for (const chamar of [() => ok.verOk(stripe, QUEM, agoraMais(31 * 86_400_000)), () => ok.darOk(stripe, QUEM, v, agoraMais(31 * 86_400_000))]) await assert.rejects(chamar, /prazo do ok passou/);
  await api.closeSetup(LOJA, "cancelada", { deps });
  await assert.rejects(ok.darOk(stripe, QUEM, v), /Não há montagem/);
  assert.deepEqual(feito, []);
});

test("o valor mudou, ou foi visto há tempo demais: não cobra, e ela pode ver de novo", async () => {
  comPlano("p");
  await abrir();
  const v = await ok.verOk(stripe, QUEM);
  assert.ok(v.jeito === "assinatura");
  hoje += 1;
  await assert.rejects(ok.darOk(stripe, QUEM, v), /valor de hoje mudou/);
  await assert.rejects(ok.darOk(stripe, QUEM, { ...v, vistoEm: v.vistoEm - 3600 }), /valor de hoje mudou/);
  await assert.rejects(ok.darOk(stripe, QUEM, { ...v, vistoEm: v.vistoEm + 3600 }), /valor de hoje mudou/);
  assert.equal(vezes("cobra"), 0);
  assert.deepEqual(await darOk(), { paga: true });
});

test("o banco recusou: nada muda, e ela tenta de novo na hora. Sem resposta do Stripe: a vez fica presa e a próxima confere antes", async (t) => {
  t.mock.method(console, "error", () => {});
  comPlano("p");
  await abrir();
  falha.cobra = new Stripe.errors.StripeCardError({ message: "recusado", type: "card_error" } as never);
  await assert.rejects(darOk(), /O banco não aprovou, e nada foi cobrado/);
  assert.deepEqual([linha().plan_id, ordem().closed_at, ordem().ok_at], [PLANO.p, null, null]);
  falha.cobra = new Stripe.errors.StripeConnectionError({ message: "caiu" } as never);
  await assert.rejects(darOk(), /caiu/);
  falha = {};
  await assert.rejects(darOk(), /já está sendo registrado/);
  assert.deepEqual(await darOk(agoraMais(3 * 60_000)), { paga: true });
  assert.equal(vezes("cobra"), 1);
});

test("assinatura que não pode trocar agora: recusa dizendo o que fazer", async () => {
  comPlano("p");
  await abrir();
  for (const [muda, motivo] of [[{ status: "past_due" }, /pagamento pendente/], [{ cancel_at_period_end: true }, /marcada para cancelar/], [{ latest_invoice: { status: "open" } }, /ainda não caiu/]] as const) {
    const antes = { ...subs[0] };
    Object.assign(subs[0], muda);
    await assert.rejects(ok.verOk(stripe, QUEM), motivo);
    Object.assign(subs[0], { latest_invoice: undefined }, antes);
  }
  subs.push({ ...subs[0], id: "sub_2" });
  await assert.rejects(ok.verOk(stripe, QUEM), /duas assinaturas/);
  assert.equal(vezes("cobra"), 0);
});

test("falta nossa: a dona lê uma frase, e o admin recebe o motivo exato", async (t) => {
  t.mock.method(console, "error", () => {});
  await abrir();
  const casos: [() => void, RegExp][] = [
    [() => void (falha = { "products.create": new Error("sem permissão para criar produto") }), /sem permissão para criar produto/],
    [() => void (precos = [{ id: "price_x", lookup_key: "girumo_g_mensal", unit_amount: 1, currency: "brl", recurring: { interval: "month", interval_count: 1 } }]), /price_x.*não bate com o catálogo/],
    [() => void (banco.tabelas.plans[2].stripe_price_id = "price_antigo"), /plans guarda o preço price_antigo/],
  ];
  for (const [preparar, motivo] of casos) {
    [falha, precos, chaves] = [{}, [], {}];
    banco.tabelas.plans[2].stripe_price_id = null;
    preparar();
    await assert.rejects(ok.verOk(stripe, QUEM), /^OkRecusado|Falta um passo do nosso lado, a nossa equipe já foi avisada/);
    assert.match(String(banco.tabelas.admin_alerts.at(-1)!.message), motivo);
  }
  assert.equal(vezes("checkout"), 0);
});

test("desconto antigo na assinatura: quem decide é gente", async (t) => {
  t.mock.method(console, "error", () => {});
  comPlano("p");
  await abrir();
  subs[0].discounts = ["di_1"];
  await assert.rejects(ok.verOk(stripe, QUEM), /Falta um passo/);
  assert.match(String(banco.tabelas.admin_alerts[0].message), /tem desconto/);
});

test("evento atrasado, plano menor e pagamento incompleto não fecham a montagem; erro de leitura pede reenvio", async () => {
  comPlano("p");
  await abrir();
  assert.equal(await evento(subs[0]), 200);
  assert.equal(ordem().closed_at, null, "P ativo não é o G");
  await darOk();
  segundo -= 1000;
  assert.equal(await evento(subs[0]), 200);
  // O gatilho do banco descartaria o atrasado; aqui o que se prova é o incompleto e a leitura.
  Object.assign(ordem(), { closed_at: null, closed_reason: null, settled_at: null });
  segundo += 2000;
  assert.equal(await evento({ ...subs[0], status: "past_due" }), 200);
  assert.equal(ordem().closed_at, null);
  banco.falhar = (metodo, tabela) => metodo === "PATCH" && tabela === "setup_orders";
  assert.equal(await evento(subs[0]), 500);
  banco.falhar = null;
  assert.equal(await evento(subs[0]), 200);
  assert.equal(ordem().closed_reason, "paga");
});

test("venceu com a página de pagamento aberta: ela fecha. Com o ok dado há pouco, a montagem espera o aviso do Stripe", async () => {
  await abrir();
  await darOk();
  const vencida = { deps, onlyExpired: true, now: agoraMais(31 * 86_400_000) };
  ordem().ok_at = agoraMais(31 * 86_400_000 - 60_000).toISOString();
  assert.equal(await api.closeSetup(LOJA, "sem_ok", vencida), null);
  ordem().ok_at = null;
  assert.ok(await api.closeSetup(LOJA, "sem_ok", vencida));
  assert.equal(sessoes[0].status, "expired");
});

test("o nome do produto acompanha o catálogo, menos o do preço antigo, e a falha não segura a venda", async (t) => {
  t.mock.method(console, "error", () => {});
  const { acertarNomeDoProduto } = await import("./nome-do-produto");
  const nomes: string[] = [];
  const porta = (valor: number, irmaos: number[] = [], cai = false) =>
    ({
      prices: { retrieve: async () => (cai ? Promise.reject(new Error("fora")) : { unit_amount: valor, product: { id: "prod_1", name: "Growth" } }), list: async () => ({ data: [valor, ...irmaos].map((unit_amount) => ({ unit_amount })), has_more: false }) },
      products: { update: async (_id: string, p: { name: string }) => void nomes.push(p.name) },
    }) as never;
  await acertarNomeDoProduto(porta(M.priceCents), "price_m", M);
  await acertarNomeDoProduto(porta(49_700), "price_antigo", G);
  await acertarNomeDoProduto(porta(M.priceCents, [49_700]), "price_m", M);
  await acertarNomeDoProduto(porta(M.priceCents, [], true), "price_m", M);
  assert.deepEqual(nomes, ["Girumo M · Grupos e anúncio"]);
});

test("encerraram a montagem no instante em que ela pagou: o G vale, e o add-on não cobra junto. Atrasado sai sem crédito", async () => {
  const addon = (id: string, status: string, customer: string) => subs.push({ id, status, customer, metadata: { tenant_id: LOJA, addon: "instagram" }, price: "price_ig", discounts: [], cancel_at_period_end: false });
  await abrir();
  await darOk();
  const sub = pagarCheckout();
  await api.closeSetup(LOJA, "cancelada", { deps });
  addon("sub_ig", "active", "cus_exemplo");
  addon("sub_ig2", "past_due", "cus_exemplo");
  assert.equal(await evento(sub), 200);
  assert.deepEqual(feito.filter((f) => f.startsWith("cancela")), ['cancela sub_ig {"prorate":true,"invoice_now":true}', "cancela sub_ig2 {}"]);
  assert.deepEqual([linha().plan_id, ajustes().plan_features, ordem().closed_reason], [PLANO.g, LISTA_G, "cancelada"]);
});

test("o Stripe não aceitou o pedido: aviso ao admin, e nada cobrado", async (t) => {
  t.mock.method(console, "error", () => {});
  comPlano("p");
  await abrir();
  falha.previa = Object.assign(new Error("parâmetro recusado"), { type: "StripeInvalidRequestError" });
  await assert.rejects(ok.verOk(stripe, QUEM), /Falta um passo/);
  assert.match(String(banco.tabelas.admin_alerts[0].message), /parâmetro recusado/);
});

test("o ok é só da dona: admin e operador da loja recebem 403, e o Stripe nem é chamado", async () => {
  const { POST } = await import("@/app/api/billing/montagem/route");
  const { signSession, SESSION_COOKIE } = await import("@/lib/auth");
  process.env.AUTH_SECRET ??= "segredo-do-teste";
  await abrir();
  Object.assign(banco.tabelas, { session_revocations: [], "auth.users": [{ id: DONA, email: QUEM.email }] });
  const pedir = async (role: string, corpo: unknown) => {
    banco.tabelas.memberships = [{ tenant_id: LOJA, user_id: DONA, role, modules: [], accepted_at: "2026-10-01T00:00:00Z", created_at: "2026-10-01T00:00:00Z" }];
    return POST(new Request("http://girumo.test/api/billing/montagem", { method: "POST", headers: { cookie: `${SESSION_COOKIE}=${await signSession(DONA)}` }, body: JSON.stringify(corpo) }));
  };
  for (const role of ["admin", "operator", "seller"]) assert.equal((await pedir(role, { etapa: "ver" })).status, 403, role);
  assert.deepEqual(feito, []);
  assert.equal((await pedir("owner", { etapa: "ver", tenantId: "outra" })).status, 400);
  const v = (await (await pedir("owner", { etapa: "ver" })).json()) as { hojeCents: number; vistoEm: number };
  const r = await pedir("owner", { etapa: "ok", hojeCents: v.hojeCents, vistoEm: v.vistoEm });
  assert.deepEqual([r.status, "url" in ((await r.json()) as object)], [200, true]);
});

test("com o preço novo do G gravado, quem paga o G por um preço que saiu do catálogo segue G, com o preço dela e o que tinha", async () => {
  // Outra loja deu o primeiro ok, e o preço novo já está em `plans`.
  banco.tabelas.plans[2].stripe_price_id = "price_g";
  for (const [lista, plan_id] of [[null, PLANO.g], [LISTA_G, PLANO.g], [null, PLANO.m]] as const) {
    subs = [{ id: "sub_1", status: "active", customer: "cus_exemplo", metadata: { tenant_id: LOJA, plan_id, plan_code: plan_id === PLANO.g ? G.code : M.code }, price: "price_antigo", discounts: [], cancel_at_period_end: false }];
    banco.tabelas.subscriptions = [{
      id: "linha", tenant_id: LOJA, plan_id: PLANO.g, status: "active", stripe_subscription_id: "sub_1", stripe_customer_id: "cus_exemplo", stripe_price_id: "price_antigo", stripe_event_created_at: new Date((segundo - 100) * 1000).toISOString(),
      cancel_at_period_end: false, canceled_at: null, updated_at: "2026-12-01T00:00:00.000Z", metadata: { stripe_status: "active", plan_code: G.code, price_cents: 12_300 },
    }];
    banco.tabelas.tenant_settings = [{ tenant_id: LOJA, journey_enabled: true, chat_enabled: false, instagram_enabled: true, instagram_disabled_at: null, plan_features: lista && [...lista] }];
    const antes = structuredClone(ajustes());
    feito = [];
    for (const status of ["active", "past_due", "active"]) assert.equal(await evento({ ...subs[0], status }), 200);
    assert.deepEqual([linha().plan_id, linha().stripe_price_id, (linha().metadata as Linha).price_cents, (linha().metadata as Linha).plan_code], [PLANO.g, "price_antigo", 12_300, G.code]);
    assert.deepEqual([ajustes(), feito], [antes, []], "nenhuma função muda, e nada é pedido ao Stripe");
  }
});

test("dois primeiros oks ao mesmo tempo, em telas diferentes: um produto e um preço só, e ver o valor não cobra", async () => {
  await abrir();
  const vistos = await Promise.all([ok.verOk(stripe, QUEM), ok.verOk(stripe, QUEM), ok.verOk(stripe, QUEM)]);
  assert.ok(vistos.every((v) => v.jeito === "checkout"));
  assert.deepEqual([vezes("products.create"), vezes("prices.create"), vezes("checkout"), vezes("cobra"), vezes("customers.create")], [1, 1, 0, 0, 0]);
  assert.equal(banco.tabelas.plans[2].stripe_price_id, "price_g");
});

test("a tela de pagamento diz P, M e G", async () => {
  const { acertarNomeDoProduto } = await import("./nome-do-produto");
  const { PRODUTO_DO_G } = await import("./preco-do-g");
  const nomes: Record<string, string> = {};
  for (const [plano, antigo] of [[P, "Essencial"], [M, "Growth"]] as const) {
    await acertarNomeDoProduto(
      {
        prices: { retrieve: async () => ({ unit_amount: plano.priceCents, product: { id: plano.code, name: antigo } }), list: async () => ({ data: [{ unit_amount: plano.priceCents }], has_more: false }) },
        products: { update: async (id: string, p: { name: string }) => void (nomes[id] = p.name) },
      } as never, "price", plano);
  }
  assert.deepEqual({ ...nomes, PERFORMANCE_MAX: PRODUTO_DO_G }, { ESSENCIAL: "Girumo P · Grupos", GROWTH: "Girumo M · Grupos e anúncio", PERFORMANCE_MAX: "Girumo G · Tudo montado" });
});

test("a página de pagamento de outro plano fecha antes da do G; a de add-on e a de outra loja, não", async () => {
  const aberta = (id: string, metadata: Linha) => sessoes.push({ id, url: `https://pagar.exemplo/${id}`, status: "open", params: { metadata } });
  aberta("cs_p", { tenant_id: LOJA, plan_id: PLANO.p });
  aberta("cs_ig", { tenant_id: LOJA, addon: "instagram" });
  aberta("cs_outra", { tenant_id: "outra", plan_id: PLANO.p });
  await abrir();
  await darOk();
  assert.deepEqual(sessoes.map((s) => s.status), ["expired", "open", "open", "open"]);
});

test("o Stripe recusou a leitura na hora de ver o valor: o admin também é avisado", async (t) => {
  t.mock.method(console, "error", () => {});
  comPlano("p");
  await abrir();
  falha["subs.list"] = Object.assign(new Error("cliente não existe"), { type: "StripeInvalidRequestError" });
  await assert.rejects(ok.verOk(stripe, QUEM), /Falta um passo/);
  assert.match(String(banco.tabelas.admin_alerts[0].message), /cliente não existe/);
});
