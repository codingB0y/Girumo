import assert from "node:assert/strict";
import { afterEach, before, beforeEach, test } from "node:test";

import { tentativas } from "@/test/sem-rede";
import { servirBanco } from "@/test/banco-em-memoria";
import type { Linha } from "@/test/postgrest-filtrante";

import type { ApplyPlanDeps } from "./apply-plan";
import { PLAN_CATALOG } from "./plan-catalog";

/**
 * A montagem do G do começo ao fim, com o banco em memória e os eventos do Stripe assinados por um segredo inventado,
 * entrando pela rota de verdade. O Stripe é um objeto falso, e `sem-rede` barra qualquer saída.
 */

const [P, M, G] = PLAN_CATALOG;
const LOJA = "11111111-1111-4111-8111-111111111111";
const OUTRA = "11111111-1111-4111-8111-222222222222";
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PLANO = { p: "22222222-2222-4222-8222-000000000001", m: "22222222-2222-4222-8222-000000000002", g: "22222222-2222-4222-8222-000000000003" };
// Em pedaços: o scan de segredos do verify casa o literal inteiro, mesmo falso.
const SEGREDO = "whsec_" + "segredo_inventado";
const DIA = 86_400_000;
const LISTA_M = [...M.features];
const LISTA_G = [...G.features];

const banco = servirBanco(
  {
    setup_orders: () => ({ opened_at: new Date().toISOString(), warned_at: null, closed_at: null, closed_reason: null, settled_at: null, ended_notified_at: null, ok_at: null, ok_by: null }),
    subscriptions: () => ({ stripe_subscription_id: null, stripe_customer_id: null, stripe_event_created_at: null, stripe_price_id: null }),
    tenant_settings: () => ({ journey_enabled: false, chat_enabled: false, instagram_enabled: false, instagram_disabled_at: null, plan_features: null }),
  },
  { subscriptions: (a, b) => a.tenant_id === b.tenant_id, setup_orders: (a, b) => a.tenant_id === b.tenant_id && a.closed_at === null && b.closed_at === null },
);

let api: typeof import("./setup-order");
let regra: typeof import("./setup-order-rule");
let aplicar: typeof import("./apply-plan");
let webhook: typeof import("@/app/api/billing/webhook/route").POST;
let stripe: import("stripe").default;
let efeitos: string[] = [];
let addonVivo = false;
let deps: ApplyPlanDeps;

before(async () => {
  process.env.STRIPE_SECRET_KEY = "sk_" + "test_falsa";
  process.env.STRIPE_WEBHOOK_SECRET = SEGREDO;
  api = await import("./setup-order");
  regra = await import("./setup-order-rule");
  aplicar = await import("./apply-plan");
  ({ POST: webhook } = await import("@/app/api/billing/webhook/route"));
  stripe = (await import("./stripe")).getStripe();
  // O fim da assinatura procura add-on para cancelar junto.
  stripe.subscriptions.list = stripe.checkout.sessions.list = (() => (async function* () {})()) as never;
  const anotar = <T>(nome: string, valor: T) => async (): Promise<T> => (efeitos.push(nome), valor);
  deps = {
    ...aplicar.DEPS,
    instagramAddonLive: async () => addonVivo,
    invalidateSite: () => {},
    clearSourceAlerts: anotar("avisos", undefined),
    disconnectMeta: anotar("meta", true),
    disconnectWhatsapp: anotar("whatsapp", true),
    pauseLiveFlows: anotar("pausa", undefined),
    stopActiveRuns: anotar("para", undefined),
  };
});
beforeEach(() => {
  efeitos = [];
  addonVivo = false;
  banco.falhar = null;
  banco.escritas.length = 0;
  segundo = Math.floor(Date.now() / 1000);
  banco.tabelas = {
    organizations: [{ id: LOJA, tenant_id: LOJA, status: "active", closed_at: null, stripe_customer_id: null }],
    plans: [
      { id: PLANO.p, code: "ESSENCIAL", stripe_price_id: "price_p" },
      { id: PLANO.m, code: "GROWTH", stripe_price_id: "price_m" },
      { id: PLANO.g, code: "PERFORMANCE_MAX", stripe_price_id: null },
    ],
    subscriptions: [],
    tenant_settings: [],
    setup_orders: [],
    logs: [],
    ig_flows: [],
    ig_runs: [],
    notifications: [],
    meta_ads_connections: [],
    journey_whatsapp: [],
  };
});

const loja = (campos: Linha = {}) => void banco.tabelas.tenant_settings.push({ tenant_id: LOJA, journey_enabled: false, chat_enabled: false, instagram_enabled: false, instagram_disabled_at: null, plan_features: null, ...campos });
const ajustes = () => banco.tabelas.tenant_settings.find((l) => l.tenant_id === LOJA)!;
const assinatura = () => banco.tabelas.subscriptions[0];
const ordem = () => banco.tabelas.setup_orders.at(-1)!;
const chaves = () => [ajustes().journey_enabled, ajustes().chat_enabled, ajustes().instagram_enabled];
const paga = (plano: "p" | "m" | "g", status = "active", mais: Linha = {}) =>
  void banco.tabelas.subscriptions.push({
    id: "linha", tenant_id: LOJA, plan_id: PLANO[plano], status: status === "active" || status === "trialing" ? status : "past_due", stripe_subscription_id: "sub_1", stripe_customer_id: "cus_exemplo",
    stripe_price_id: `price_${plano}`, stripe_event_created_at: new Date(segundo * 1000).toISOString(), cancel_at_period_end: false, canceled_at: null, updated_at: "2026-12-01T00:00:00.000Z",
    metadata: { stripe_status: status }, ...mais,
  });
const naMao = (plano: "p" | "m" | "g") =>
  void banco.tabelas.subscriptions.push({
    id: "linha", tenant_id: LOJA, plan_id: PLANO[plano], status: "active", stripe_subscription_id: null, cancel_at_period_end: false, canceled_at: null,
    updated_at: "2026-12-01T00:00:00.000Z", metadata: { manual_grant: { granted_by: ADMIN, granted_at: "2026-11-01T00:00:00.000Z", reason: "parceria" } },
  });

afterEach(() => assert.deepEqual(tentativas, [], "nada saiu para a rede"));

let segundo = 0;
/** Evento de assinatura, assinado com o segredo inventado e entregue na rota de verdade. */
async function evento(plano: "p" | "m" | "g", status: string): Promise<number> {
  const corpo = JSON.stringify({
    id: `evt_${++segundo}`, object: "event", created: segundo, type: status === "canceled" ? "customer.subscription.deleted" : "customer.subscription.updated",
    data: { object: {
      id: "sub_1", object: "subscription", customer: "cus_exemplo", status, cancel_at_period_end: false, cancel_at: null, canceled_at: null,
      metadata: { tenant_id: LOJA, plan_id: PLANO[plano], plan_code: "x" },
      items: { data: [{ current_period_start: segundo, current_period_end: segundo + 1000, price: { id: `price_${plano}`, unit_amount: 1000 } }] },
    } },
  });
  const assinado = stripe.webhooks.generateTestHeaderString({ payload: corpo, secret: SEGREDO });
  return (await webhook(new Request("http://girumo.test/api/billing/webhook", { method: "POST", headers: { "stripe-signature": assinado }, body: corpo }))).status;
}

const abrir = (agora?: Date) => api.openSetup(LOJA, ADMIN, agora, deps);
const encerrar = (o: Partial<Parameters<typeof api.closeSetup>[2]> = {}) => api.closeSetup(LOJA, "cancelada", { deps, ...o });

test("loja nova, sem plano: ganha o G à mão, e encerrar a deixa sem plano e como nasceu", async () => {
  for (const lista of [null, []]) {
    banco.tabelas.tenant_settings = [];
    banco.tabelas.subscriptions = [];
    banco.tabelas.setup_orders = [];
    loja({ plan_features: lista });
    assert.equal((await abrir()).ok, true);
    assert.deepEqual([assinatura().plan_id, assinatura().status, (assinatura().metadata as Linha).manual_grant && true], [PLANO.g, "active", true]);
    assert.equal(((assinatura().metadata as Linha).manual_grant as Linha).reason, regra.SETUP_REASON);
    assert.deepEqual([ajustes().plan_features, chaves()], [LISTA_G, [true, true, true]]);
    assert.equal(Math.round((Date.parse(String(ordem().expires_at)) - Date.now()) / DIA), 30);

    await encerrar({ adminUserId: ADMIN });
    assert.deepEqual([ajustes().plan_features, chaves()], [lista, [false, false, false]]);
    assert.equal(assinatura().status, "canceled");
    assert.deepEqual([ordem().closed_reason, !!ordem().settled_at], ["cancelada", true]);
  }
  assert.ok(["meta", "whatsapp", "pausa", "para"].every((e) => efeitos.includes(e)), "o que a montagem conectou sai junto");
});

test("loja sem linha em tenant_settings nem em subscriptions abre e encerra", async () => {
  assert.equal((await abrir()).ok, true);
  assert.deepEqual(ajustes().plan_features, LISTA_G);
  await encerrar();
  assert.deepEqual([ajustes().plan_features, chaves(), assinatura().status], [null, [false, false, false], "canceled"]);
});

test("plano dado à mão: volta o mesmo plano, com o rastro de quem deu", async () => {
  naMao("m");
  loja({ journey_enabled: true, chat_enabled: true, plan_features: LISTA_M });
  const antes = structuredClone(assinatura());
  await abrir();
  assert.equal(assinatura().plan_id, PLANO.g);
  await encerrar();
  assert.deepEqual({ ...assinatura(), updated_at: 0 }, { ...antes, updated_at: 0 });
  assert.deepEqual([ajustes().plan_features, chaves()], [LISTA_M, [true, true, false]]);
});

test("paga P ou M, ou está em teste: a assinatura não é tocada, na abertura nem no fim", async () => {
  for (const [plano, status, lista] of [["p", "active", []], ["m", "active", LISTA_M], ["p", "trialing", []], ["m", "trialing", null], ["p", "active", null]] as const) {
    banco.tabelas.subscriptions = [];
    banco.tabelas.tenant_settings = [];
    banco.tabelas.setup_orders = [];
    paga(plano, status);
    const ligadas = lista?.length ? { journey_enabled: true, chat_enabled: true } : {};
    loja({ plan_features: lista && [...lista], ...ligadas });
    const [linha, antes] = [structuredClone(assinatura()), [structuredClone(ajustes().plan_features), chaves()]];
    assert.equal((await abrir()).ok, true);
    assert.deepEqual([ajustes().plan_features, chaves()], [LISTA_G, [true, true, true]]);
    await encerrar();
    assert.deepEqual([ajustes().plan_features, chaves()], antes, `${plano} ${status}`);
    assert.deepEqual(assinatura(), linha);
  }
  assert.ok(!banco.escritas.some((e) => e.tabela === "subscriptions"));
});

test("troca de P para M no meio da montagem não desliga nada, e no fim vale o M", async () => {
  for (const lista of [[], null]) {
    banco.tabelas.subscriptions = [];
    banco.tabelas.tenant_settings = [];
    banco.tabelas.setup_orders = [];
    paga("p");
    loja({ plan_features: lista });
    await abrir();
    assert.equal(await evento("m", "active"), 200);
    assert.equal(assinatura().plan_id, PLANO.m);
    assert.deepEqual([ajustes().plan_features, chaves()], [LISTA_G, [true, true, true]]);
    await encerrar();
    assert.deepEqual(chaves(), [true, true, false], "ela paga o M: fica com Jornada e chat");
    assert.deepEqual(ajustes().plan_features, lista && LISTA_M, "a de antes não ganha trava");
  }
});

test("sem montagem aberta, o mesmo evento assinado aplica o plano de sempre", async () => {
  paga("m");
  loja({ journey_enabled: true, chat_enabled: true, plan_features: LISTA_M });
  assert.equal(await evento("p", "active"), 200);
  assert.deepEqual([ajustes().plan_features, chaves()], [[], [false, false, false]]);
});

test("cancelou o P no meio: o G segue até o fim, e aí a loja fica sem plano", async () => {
  paga("p");
  loja({ plan_features: [] });
  await abrir();
  assert.equal(await evento("p", "canceled"), 200);
  assert.deepEqual(ajustes().plan_features, LISTA_G);
  await encerrar();
  assert.deepEqual([ajustes().plan_features, chaves(), assinatura().status], [[], [false, false, false], "canceled"]);
});

test("Instagram: ligado à mão continua, pago à parte continua, e o que o G ligou desliga", async () => {
  for (const [ligado, addon, noFim] of [[true, false, true], [true, true, true], [false, false, false]] as const) {
    banco.tabelas.subscriptions = [];
    banco.tabelas.tenant_settings = [];
    banco.tabelas.setup_orders = [];
    paga("p");
    loja({ instagram_enabled: ligado, plan_features: [] });
    addonVivo = addon;
    await abrir();
    assert.equal(ordem().previous_instagram_by_hand, ligado && !addon);
    assert.ok((ajustes().plan_features as string[]).includes("instagram"));
    await encerrar();
    assert.deepEqual([ajustes().instagram_enabled, ajustes().plan_features], [noFim, []]);
  }
  // Contratou o add-on durante a montagem: também continua.
  await abrir();
  addonVivo = true;
  await encerrar();
  assert.equal(ajustes().instagram_enabled, true);
});

test("Jornada e chat que o admin já tinha ligado à mão atravessam a montagem", async () => {
  paga("p");
  loja({ journey_enabled: true, plan_features: [] });
  await abrir();
  assert.ok(!(ajustes().plan_features as string[]).includes("journey"));
  await encerrar();
  assert.deepEqual([chaves(), ajustes().plan_features], [[true, false, false], []]);
  assert.ok(!efeitos.includes("meta"), "a Jornada não saiu: a conexão da Meta fica");
});

test("recusa com o motivo, e não grava nada", async () => {
  const casos: [() => void, RegExp][] = [
    [() => paga("p", "past_due"), /cobrança pendente/],
    [() => paga("p", "incomplete", { status: "unpaid" }), /cobrança pendente/],
    [() => paga("m", "active", { cancel_at_period_end: true }), /cancelamento/],
    [() => paga("g"), /já paga o G/],
    [() => void (banco.tabelas.organizations[0].status = "suspended"), /encerrada/],
    [() => void (banco.tabelas.organizations[0].closed_at = "2026-12-01T00:00:00Z"), /encerrada/],
  ];
  for (const [preparar, motivo] of casos) {
    Object.assign(banco.tabelas.organizations[0], { status: "active", closed_at: null });
    banco.tabelas.subscriptions = [];
    preparar();
    const r = await abrir();
    assert.ok(!r.ok && r.status === 409 && motivo.test(r.error), String(motivo));
  }
  assert.equal((await api.openSetup(OUTRA, ADMIN, undefined, deps)).ok, false);
  assert.deepEqual(banco.escritas, []);
});

test("G dado à mão por cima de um P pago: não é quem paga o G, e a linha segue como estava", async () => {
  paga("g", "active", { metadata: { stripe_status: "active", plan_code: "ESSENCIAL", manual_grant: { granted_at: "2026-11-01T00:00:00.000Z" } } });
  loja({ journey_enabled: true, chat_enabled: true, instagram_enabled: true, plan_features: LISTA_G });
  const [linha, antes] = [structuredClone(assinatura()), structuredClone(ajustes())];
  assert.equal((await abrir()).ok, true);
  await encerrar();
  assert.deepEqual([assinatura(), { ...ajustes(), updated_at: 0 }], [linha, { ...antes, updated_at: 0, site_enabled: true }]);
});

test("abrir de novo não muda o prazo nem o retrato de antes", async () => {
  loja();
  await abrir(new Date(Date.now() - 3 * DIA));
  const antes = structuredClone(ordem());
  const r = await abrir();
  assert.ok(r.ok && r.already);
  assert.equal(banco.tabelas.setup_orders.length, 1);
  assert.deepEqual([ordem().expires_at, ordem().previous_plan_features, ordem().previous_subscription], [antes.expires_at, null, null]);
});

test("a abertura caiu no meio: repetir completa, e encerrar também desfaz", async () => {
  loja();
  banco.falhar = (metodo, tabela) => metodo === "POST" && tabela === "subscriptions";
  await assert.rejects(abrir(), /subscriptions/);
  banco.falhar = null;
  assert.equal((await abrir()).ok, true);
  assert.equal(assinatura().plan_id, PLANO.g);

  banco.tabelas.subscriptions = [];
  banco.tabelas.setup_orders = [];
  Object.assign(ajustes(), { journey_enabled: false, chat_enabled: false, instagram_enabled: false, plan_features: null });
  banco.falhar = (metodo, tabela) => metodo === "POST" && tabela === "tenant_settings";
  await assert.rejects(abrir());
  banco.falhar = null;
  await encerrar();
  assert.deepEqual([ajustes().plan_features, chaves(), banco.tabelas.subscriptions], [null, [false, false, false], []]);
});

test("o encerramento caiu no meio: repetir termina, e abrir outra antes disso também", async () => {
  for (const terminar of ["encerrar", "abrir"] as const) {
    for (const tabela of ["tenant_settings", "subscriptions"]) {
      banco.tabelas.subscriptions = [];
      banco.tabelas.tenant_settings = [];
      banco.tabelas.setup_orders = [];
      loja();
      await abrir();
      banco.falhar = (metodo, t) => t === tabela && metodo === (tabela === "subscriptions" ? "PATCH" : "POST");
      await assert.rejects(encerrar());
      banco.falhar = null;
      assert.deepEqual([!!ordem().closed_at, ordem().settled_at], [true, null]);
      if (terminar === "abrir") {
        await abrir();
        assert.equal(banco.tabelas.setup_orders.length, 2);
        assert.equal(ordem().previous_plan_features, null, "o retrato é o da loja desfeita, e não o do G");
      }
      await encerrar();
      assert.deepEqual([ajustes().plan_features, chaves(), assinatura().status, !!ordem().settled_at], [null, [false, false, false], "canceled", true]);
    }
  }
});

test("ela assinou entre a leitura e a volta: a linha do Stripe não é desfeita, e repetir acerta", async () => {
  loja({ plan_features: [] });
  await abrir();
  const compra = { ...deps, disconnectMeta: async () => (Object.assign(assinatura(), { plan_id: PLANO.m, stripe_subscription_id: "sub_9", metadata: { stripe_status: "active" }, updated_at: "2027-01-01T00:00:00.000Z" }), true) };
  await assert.rejects(encerrar({ deps: compra }), /mudou no meio/);
  assert.equal(assinatura().status, "active");
  await encerrar();
  assert.deepEqual([assinatura().plan_id, assinatura().status, ajustes().plan_features], [PLANO.m, "active", LISTA_M]);
});

test("só vencida: no prazo não fecha, e a de outra loja não é tocada", async () => {
  loja();
  await abrir();
  banco.tabelas.setup_orders.unshift({ ...ordem(), id: "outra", tenant_id: OUTRA });
  assert.equal(await encerrar({ onlyExpired: true }), null);
  assert.equal(ordem().closed_at, null);
  await encerrar({ onlyExpired: true, now: new Date(Date.now() + 31 * DIA) });
  assert.ok(ordem().closed_at);
  assert.equal(banco.tabelas.setup_orders[0].closed_at, null);
});

test("não deu para ler a montagem: o plano não é aplicado no escuro, e o webhook pede reenvio", async () => {
  paga("m");
  loja({ journey_enabled: true, chat_enabled: true, plan_features: LISTA_M });
  banco.falhar = (metodo, tabela) => metodo === "GET" && tabela === "setup_orders";
  await assert.rejects(aplicar.applyPlan(LOJA, P, deps), /setup_orders/);
  assert.equal(await evento("p", "active"), 500);
  assert.deepEqual(ajustes().plan_features, LISTA_M);
});

test("encerrar a loja encerra a montagem antes de tirar o plano, e reativada ela não volta com trava nem com função", async () => {
  Object.assign(banco.tabelas, { schedules: [], engine_commands: [], journey_whatsapp_access: [] });
  loja();
  await abrir();
  const { encerrarLoja } = await import("./encerrar-loja");
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const r = await encerrarLoja({
    supabase: getSupabaseAdmin(), stripe: () => stripe, tenantId: LOJA, desligarMeta: async () => true, encerrarWhatsapp: async () => true, desligarJornada: async () => {},
    encerrarMontagem: (id) => api.closeSetup(id, "cancelada", { deps }), tirarPlano: (id) => aplicar.applyPlan(id, null, deps),
  });
  assert.ok(r.error === null && r.planoDado);
  assert.deepEqual([ordem().closed_reason, !!ordem().settled_at, ajustes().plan_features, chaves(), assinatura().status], ["cancelada", true, null, [false, false, false], "canceled"]);
});

test("cancelada com o status antigo do Stripe: encerrar tira o G assim mesmo", async () => {
  paga("p", "active", { status: "canceled" });
  loja({ plan_features: [] });
  await abrir();
  assert.equal(assinatura().plan_id, PLANO.g);
  await encerrar();
  assert.deepEqual([assinatura().status, ajustes().plan_features, chaves()], ["canceled", [], [false, false, false]]);
});

test("loja sem plano que assina o P no meio: no fim vale o P comprado, com as travas dele", async () => {
  loja();
  await abrir();
  assert.equal(await evento("p", "active"), 200);
  await encerrar();
  assert.deepEqual([assinatura().status, assinatura().plan_id, ajustes().plan_features, chaves()], ["active", PLANO.p, [], [false, false, false]]);
});

test("encerraram enquanto abria: o G não fica ligado", async () => {
  loja();
  let vez = 0;
  const corrida = { ...deps, setupOpen: async () => (++vez === 1 && (await encerrar()), true) };
  const r = await api.openSetup(LOJA, ADMIN, undefined, corrida);
  assert.ok(!r.ok && r.status === 409);
  assert.deepEqual([assinatura().status, ajustes().plan_features, chaves()], ["canceled", null, [false, false, false]]);
});

test("cancelou o P no meio: completar dá o G à mão, e encerrar o tira", async () => {
  paga("p");
  loja({ plan_features: [] });
  await abrir();
  await evento("p", "canceled");
  const r = await abrir();
  assert.ok(r.ok && r.already);
  assert.deepEqual([assinatura().status, assinatura().plan_id], ["active", PLANO.g]);
  await encerrar();
  assert.deepEqual([assinatura().status, ajustes().plan_features, chaves()], ["canceled", [], [false, false, false]]);
});

test("trocou para o M enquanto a loja voltava: não carimba, e repetir deixa o M inteiro", async () => {
  paga("p");
  loja({ plan_features: [] });
  await abrir();
  let trocou = false;
  const corrida = { ...deps, instagramAddonLive: async () => (trocou ||= (await evento("m", "active")) === 200, false) };
  await assert.rejects(encerrar({ deps: corrida }), /mudou no meio/);
  assert.equal(ordem().settled_at, null);
  await encerrar();
  assert.deepEqual([assinatura().plan_id, ajustes().plan_features, chaves()], [PLANO.m, LISTA_M, [true, true, false]]);
});

test("comprou o P enquanto a montagem abria: a assinatura não é coberta, e repetir segue por ela", async () => {
  for (const comLinha of [false, true]) {
    Object.assign(banco.tabelas, { subscriptions: [], tenant_settings: [], setup_orders: [] });
    if (comLinha) paga("p", "active", { status: "canceled", metadata: { stripe_status: "canceled" } });
    loja({ plan_features: [] });
    let comprou = false;
    await assert.rejects(api.openSetup(LOJA, ADMIN, undefined, { ...deps, setupOpen: async () => (comprou ||= (await evento("p", "active")) === 200, true) }), /subscriptions/);
    assert.deepEqual([assinatura().status, assinatura().stripe_subscription_id, assinatura().plan_id], ["active", "sub_1", PLANO.p]);
    assert.equal((await abrir()).ok, true);
    await encerrar();
    assert.deepEqual([assinatura().status, assinatura().plan_id, ajustes().plan_features], ["active", PLANO.p, []]);
  }
});

test("a lista velha do cron não desfaz a montagem nova", async () => {
  loja();
  await abrir();
  banco.falhar = (metodo, tabela) => metodo === "POST" && tabela === "tenant_settings";
  await assert.rejects(encerrar());
  banco.falhar = null;
  const velha = structuredClone(ordem()) as unknown as Parameters<typeof api.settleSetup>[0];
  await abrir();
  await api.settleSetup(velha, null, new Date(), deps);
  assert.deepEqual([assinatura().status, chaves()], ["active", [true, true, true]]);
});
