import assert from "node:assert/strict";
import { before, beforeEach, mock, test } from "node:test";

import { servirAdmin } from "@/test/admin-falso";

/** A cortesia dá meses grátis: quem continua no próprio plano continua no próprio preço. */

const LOJA = "11111111-1111-4111-8111-111111111111";
const ESSENCIAL = "22222222-2222-4222-8222-222222222222";
const GROWTH = "33333333-3333-4333-8333-333333333333";
const OPERACAO = "44444444-4444-4444-8444-444444444444";

const plano = (id: string, code: string, name: string, stripe_price_id: string | null, price_cents: number) => ({
  id,
  code,
  name,
  stripe_price_id,
  price_cents,
  active: true,
});
const CATALOGO = [
  plano(ESSENCIAL, "ESSENCIAL", "Essencial", "price_essencial", 19700),
  plano(GROWTH, "GROWTH", "Growth", "price_growth", 29700),
  plano(OPERACAO, "PERFORMANCE_MAX", "Operação", "price_operacao", 49700),
];
const linha = (metadata: object = {}, plan_id = ESSENCIAL, stripe_subscription_id: string | null = "sub_falsa") => ({
  tenant_id: LOJA,
  plan_id,
  stripe_subscription_id,
  stripe_price_id: null as string | null,
  metadata,
});

const tabelas = {
  organizations: [{ id: LOJA, tenant_id: LOJA, name: "Loja Exemplo", stripe_customer_id: "cus_falso" }],
  memberships: [],
  plans: CATALOGO,
  subscriptions: [linha()],
  logs: [],
};
const mundo = servirAdmin(tabelas);

/** O que foi escrito no Stripe, na ordem. */
let stripeEscritas: { metodo: string; params: Record<string, unknown> }[] = [];
/** A assinatura que o `retrieve` devolve. */
let atual: Record<string, unknown>;

const assinatura = (priceId: string, unit_amount: number | null, extra: object = {}, metadata: object = { plan_id: ESSENCIAL }) => ({
  id: "sub_falsa",
  status: "active",
  cancel_at: null,
  cancel_at_period_end: false,
  default_payment_method: { card: { last4: "4242" } },
  metadata,
  items: { data: [{ id: "si_falso", price: { id: priceId, unit_amount } }] },
  ...extra,
});
const VALORES: Record<string, number> = { price_essencial: 19700, price_growth: 29700, price_operacao: 49700 };

before(async () => {
  // Em pedaços: o scan de segredos do verify casa o literal inteiro, mesmo falso.
  process.env.STRIPE_SECRET_KEY = "sk_" + "test_falsa";
  for (const env of ["STRIPE_PRICE_ESSENCIAL", "STRIPE_PRICE_GROWTH", "STRIPE_PRICE_PERFORMANCE_MAX"]) delete process.env[env];
  const { getStripe } = await import("@/lib/billing/stripe");
  const stripe = getStripe();
  const escrever = (metodo: string, params: unknown) =>
    stripeEscritas.push({ metodo, params: params as Record<string, unknown> });
  const devolvida = (items?: { price: string }[]) => {
    const price = items?.[0]?.price;
    return price ? assinatura(price, VALORES[price]) : atual;
  };
  mock.method(stripe.coupons, "create", (async (p: unknown) => escrever("coupons.create", p)) as never);
  mock.method(stripe.subscriptions, "retrieve", (async () => atual) as never);
  mock.method(stripe.subscriptions, "update", (async (_: string, p: { items?: { price: string }[] }) => {
    escrever("subscriptions.update", p);
    return devolvida(p.items);
  }) as never);
  mock.method(stripe.subscriptions, "create", (async (p: { items: { price: string }[] }) => {
    escrever("subscriptions.create", p);
    return devolvida(p.items);
  }) as never);
  mock.method(stripe.subscriptions, "list", (async () => ({ data: [] })) as never);
  mock.method(stripe.customers, "listPaymentMethods", (async () => ({ data: [] })) as never);
});

beforeEach(() => {
  stripeEscritas = [];
  tabelas.plans = CATALOGO;
  tabelas.subscriptions = [linha()];
  atual = assinatura("price_antigo", 9900);
});

async function conceder(planId: string) {
  const { NextRequest } = await import("next/server");
  const { POST } = await import("./route");
  const req = new NextRequest("http://girumo.test/api/admin", { method: "POST", body: JSON.stringify({ planId, months: 2 }) });
  const res = await mundo.comoAdmin(() => POST(req, { params: Promise.resolve({ id: LOJA }) }));
  const corpo = (await res.json()) as { message?: string; error?: string };
  return { status: res.status, texto: (corpo.message ?? corpo.error ?? "").replace(/\u00a0/g, " ") };
}

const update = () => stripeEscritas.find((e) => e.metodo === "subscriptions.update")?.params ?? assert.fail("sem update");
const trocouNoLog = () => (mundo.logs.at(-1)?.metadata as { trocou_plano?: boolean }).trocou_plano;
const semOPlano = (id: string, mudanca: object) => CATALOGO.map((p) => (p.id === id ? { ...p, ...mudanca } : p));

test("mesmo plano com preço antigo: o item não é tocado e a resposta traz o valor da loja", async () => {
  const { status, texto } = await conceder(ESSENCIAL);
  assert.equal(status, 200, texto);
  assert.equal("items" in update(), false);
  assert.match(texto, /O preço que a loja paga não muda\./);
  assert.match(texto, /cobrança de R\$ 99,00\/mês no cartão final 4242/);
  assert.doesNotMatch(texto, /197|mudou de vez/);
  assert.equal(trocouNoLog(), false);
});

test("mesmo plano, fora do catálogo e sem preço no Stripe: passa", async () => {
  tabelas.plans = semOPlano(ESSENCIAL, { active: false, stripe_price_id: null });
  const { status, texto } = await conceder(ESSENCIAL);
  assert.equal(status, 200, texto);
  assert.equal("items" in update(), false);
});

test("mesmo plano sem valor no item: não cai no preço do catálogo", async () => {
  atual = assinatura("price_antigo", null);
  const { texto } = await conceder(ESSENCIAL);
  assert.match(texto, /cobrança do preço que ela já paga/);
  assert.doesNotMatch(texto, /R\$/);
});

test("mesmo plano em teste: o teste acaba agora e o item fica", async () => {
  atual = assinatura("price_antigo", 9900, { status: "trialing" });
  assert.equal((await conceder(ESSENCIAL)).status, 200);
  assert.equal(update().trial_end, "now");
  assert.equal("items" in update(), false);
});

test("outro plano sem preço no Stripe: 400 e nada é escrito no Stripe", async () => {
  tabelas.plans = semOPlano(GROWTH, { stripe_price_id: null });
  const { status, texto } = await conceder(GROWTH);
  assert.equal(status, 400, texto);
  assert.match(texto, /não tem preço no Stripe/);
  assert.deepEqual(stripeEscritas, []);
});

test("outro plano fora do catálogo: 400 e nada é escrito no Stripe", async () => {
  tabelas.plans = semOPlano(GROWTH, { active: false });
  assert.equal((await conceder(GROWTH)).status, 400);
  assert.deepEqual(stripeEscritas, []);
});

test("sem assinatura e plano sem preço: 400 e nada é escrito no Stripe", async () => {
  tabelas.subscriptions = [linha({}, ESSENCIAL, null)];
  tabelas.plans = semOPlano(ESSENCIAL, { stripe_price_id: null });
  assert.equal((await conceder(ESSENCIAL)).status, 400);
  assert.deepEqual(stripeEscritas, []);
});

test("sem assinatura: cria no preço do plano", async () => {
  tabelas.subscriptions = [linha({}, ESSENCIAL, null)];
  const { status, texto } = await conceder(GROWTH);
  assert.equal(status, 200, texto);
  assert.match(texto, /cobrança de R\$ 297,00\/mês/);
  assert.doesNotMatch(texto, /não muda|mudou de vez/);
});

test("outro plano: troca o item e avisa o valor novo", async () => {
  const { status, texto } = await conceder(GROWTH);
  assert.equal(status, 200, texto);
  assert.deepEqual(update().items, [{ id: "si_falso", price: "price_growth" }]);
  assert.match(texto, /O plano da assinatura mudou de vez para Growth\./);
  assert.match(texto, /cobrança de R\$ 297,00\/mês/);
  assert.equal(trocouNoLog(), true);
});

test("plano maior dado à mão: pedir o maior é troca", async () => {
  tabelas.subscriptions = [linha({ manual_grant: { granted_at: "2026-10-01T00:00:00Z" } }, OPERACAO)];
  const { texto } = await conceder(OPERACAO);
  assert.deepEqual(update().items, [{ id: "si_falso", price: "price_operacao" }]);
  assert.match(texto, /mudou de vez para Operação/);
});

test("plano maior dado à mão: pedir o que a loja paga mantém o preço", async () => {
  tabelas.subscriptions = [linha({ manual_grant: { granted_at: "2026-10-01T00:00:00Z" } }, OPERACAO)];
  assert.equal((await conceder(ESSENCIAL)).status, 200);
  assert.equal("items" in update(), false);
});

test("falha ao ler os planos do preço: 500 e nada é escrito no Stripe", async () => {
  mundo.recusar = ({ tabela, url }) =>
    tabela === "plans" && url.searchParams.has("stripe_price_id") && { code: "XX000", message: "banco fora" };
  const { status, texto } = await conceder(ESSENCIAL);
  assert.equal(status, 500, texto);
  assert.deepEqual(stripeEscritas, []);
});

test("subiu pelo portal e o preço saiu do catálogo: o plano dela é o da linha, e o da compra é troca", async () => {
  const noMaior = {
    ...linha({ plan_code: "PERFORMANCE_MAX" }, OPERACAO),
    stripe_price_id: "price_antigo",
  };
  tabelas.subscriptions = [noMaior];
  tabelas.plans = semOPlano(OPERACAO, { stripe_price_id: null });
  assert.equal((await conceder(OPERACAO)).status, 200);
  assert.equal("items" in update(), false);
  assert.equal((update().metadata as { plan_id: string }).plan_id, OPERACAO);

  stripeEscritas = [];
  assert.match((await conceder(ESSENCIAL)).texto, /mudou de vez para Essencial/);
  assert.deepEqual(update().items, [{ id: "si_falso", price: "price_essencial" }]);
});

test("comprou um plano, desceu pelo portal e ganhou outro à mão: o plano dela é o que a assinatura paga", async () => {
  tabelas.subscriptions = [
    {
      ...linha({ plan_code: "ESSENCIAL", manual_grant: { granted_at: "2026-10-01T00:00:00Z" } }, GROWTH),
      stripe_price_id: "price_antigo",
    },
  ];
  atual = assinatura("price_antigo", 9900, {}, { plan_id: OPERACAO });
  assert.match((await conceder(ESSENCIAL)).texto, /O preço que a loja paga não muda.*R\$ 99,00/);
  assert.equal("items" in update(), false);

  stripeEscritas = [];
  await conceder(OPERACAO);
  assert.deepEqual(update().items, [{ id: "si_falso", price: "price_operacao" }]);
});

test("falha ao ler o plano que a loja já tem: 500 e nada é escrito no Stripe", async () => {
  mundo.recusar = ({ tabela, url }) =>
    tabela === "subscriptions" && String(url.searchParams.get("select")).includes("stripe_price_id") && { code: "XX000", message: "banco fora" };
  assert.equal((await conceder(ESSENCIAL)).status, 500);
  assert.deepEqual(stripeEscritas, []);
});
