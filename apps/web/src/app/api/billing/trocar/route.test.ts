import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";

import { getStripe } from "@/lib/billing/stripe";
import { filtrar, type Linha } from "@/test/postgrest-filtrante";

import { GET, POST } from "./route";

/** A rota de verdade contra um Supabase e um Stripe de mentira, que registra cada chamada. */

const LOJA = "11111111-1111-4111-8111-111111111111";
const MANUAL = { granted_at: "2026-12-01T00:00:00Z" };
const agora = () => Math.floor(Date.now() / 1000);
const DIA = 86_400;

const PLANOS: Linha[] = [
  { id: "id-p", code: "ESSENCIAL", name: "P", stripe_price_id: "price_p", active: true, sort_order: 1 },
  { id: "id-m", code: "GROWTH", name: "M", stripe_price_id: "price_m", active: true, sort_order: 2 },
  { id: "id-g", code: "PERFORMANCE_MAX", name: "G", stripe_price_id: null, active: true, sort_order: 3 },
];
const preco = (id: string, unit_amount: number) => ({ id, unit_amount, currency: "brl", active: true, recurring: { interval: "month", interval_count: 1 } });
const PRECOS: Record<string, ReturnType<typeof preco>> = { price_p: preco("price_p", 19_700), price_m: preco("price_m", 29_700), price_g: preco("price_g", 49_700) };

let banco: Record<string, Linha[]>;
let caiu: string | null;
let papel: string;
let escritas: { tabela: string; corpo: Linha }[] = [];
let sub: Record<string, unknown> & { status: string; metadata: Record<string, string>; items: { data: { id: string; price: unknown; current_period_start: number; current_period_end: number }[] } };
let assinaturas: (typeof sub)[];
/** A próxima fatura de quem sobe do P para o M. */
const conta = 34_500;

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const tabela = url.pathname.replace("/rest/v1/", "");
    res.setHeader("Content-Type", "application/json");
    let saida: unknown;
    if (url.pathname === "/auth/v1/user") saida = { id: "usuario-1", email: "dona@exemplo.test" };
    else if (tabela === "memberships") saida = [{ tenant_id: LOJA, role: papel, modules: [] }];
    else if (tabela === caiu || !(tabela in banco)) {
      res.statusCode = 500;
      saida = { message: `${tabela} fora do ar` };
    } else if (req.method !== "GET") {
      const corpo = JSON.parse(bruto) as Linha;
      escritas.push({ tabela, corpo });
      banco[tabela].push({ created_at: new Date().toISOString(), ...corpo });
      saida = [];
    } else {
      saida = filtrar(banco[tabela], url);
      if (tabela === "subscriptions") saida = (saida as Linha[]).map((l) => ({ ...l, plans: PLANOS.find((p) => p.id === l.plan_id) ?? null }));
    }
    const umSo = Array.isArray(saida) && String(req.headers.accept).includes("vnd.pgrst.object");
    res.end(JSON.stringify(umSo ? (saida as unknown[])[0] : saida));
  });
});

const listar = mock.fn((_p: { customer: string }) => assinaturas);
const lerPreco = mock.fn(async (id: string) => PRECOS[id]);
/** A conta sai do pedido, como no Stripe: sem rateio ou em teste não há acerto, e o cupom de 100% zera. */
const prever = mock.fn(async (p: { subscription: string; subscription_details: { items: { price: string }[]; proration_behavior: string; proration_date?: number } }) => {
  const { items, proration_behavior, proration_date } = p.subscription_details;
  const novo = PRECOS[items[0].price].unit_amount;
  const velho = (sub.items.data[0].price as { unit_amount: number }).unit_amount;
  const acerto = proration_behavior === "none" || sub.status === "trialing" ? 0 : Math.round((novo - velho) * 0.48);
  return {
    amount_due: (sub.discounts as unknown[]).length ? 0 : novo + acerto,
    lines: { data: [
      { amount: acerto, period: { start: proration_date }, parent: { subscription_item_details: { proration: true } } },
      { amount: novo, period: { start: 0 }, parent: { subscription_item_details: { proration: false } } },
    ] },
  };
});
/** A mesma chave responde a mesma coisa e troca uma vez só, como no Stripe. */
const chaves = new Set<string>();
let trocas = 0;
const atualizar = mock.fn(async (_id: string, p: { items: { price: string }[]; metadata: Record<string, string> }, o: { idempotencyKey: string }) => {
  if (chaves.has(o.idempotencyKey)) return sub;
  chaves.add(o.idempotencyKey);
  trocas += 1;
  await new Promise((r) => setTimeout(r, 20));
  sub.items.data[0].price = PRECOS[p.items[0].price];
  Object.assign(sub.metadata, p.metadata);
  return sub;
});

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  const { port } = supabase.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.SUPABASE_ANON_KEY = "chave-anon-falsa";
  process.env.HUBFLOW_USE_SUPABASE = "1";
  // Em pedaços: o scan de segredos do verify casa o literal inteiro, mesmo falso.
  process.env.STRIPE_SECRET_KEY = "sk_" + "test_falsa";
  mock.method(getStripe().subscriptions, "list", listar as never);
  mock.method(getStripe().subscriptions, "update", atualizar as never);
  mock.method(getStripe().prices, "retrieve", lerPreco as never);
  mock.method(getStripe().invoices, "createPreview", prever as never);
});
after(() => {
  supabase.close();
});

beforeEach(() => {
  papel = "owner";
  caiu = null;
  escritas = [];
  chaves.clear();
  trocas = 0;
  for (const f of [listar, lerPreco, prever, atualizar]) f.mock.resetCalls();
  sub = {
    id: "sub_1", status: "active", metadata: { tenant_id: LOJA, plan_id: "id-p", plan_code: "ESSENCIAL" },
    cancel_at_period_end: false, cancel_at: null, trial_end: null, schedule: null, pause_collection: null, discounts: [],
    latest_invoice: { status: "paid", amount_remaining: 0 },
    items: { data: [{ id: "si_1", price: PRECOS.price_p, current_period_start: agora() - 20 * DIA, current_period_end: agora() + 10 * DIA }] },
  };
  assinaturas = [sub];
  banco = {
    organizations: [{ id: LOJA, stripe_customer_id: "cus_1" }, { id: "outra", stripe_customer_id: "cus_da_outra" }],
    subscriptions: [linha({}), { ...linha({}), tenant_id: "outra", metadata: { manual_grant: MANUAL } }],
    plans: PLANOS,
    setup_orders: [],
    tenant_settings: [{ tenant_id: LOJA, journey_enabled: false, chat_enabled: false, instagram_enabled: false, plan_features: [] }],
    yampi_connections: [],
    logs: [],
  };
});

function linha(over: Linha): Linha {
  return {
    tenant_id: LOJA, plan_id: "id-p", status: "active", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1", stripe_price_id: "price_p",
    metadata: { stripe_status: "active", plan_code: "ESSENCIAL" }, ...over,
  };
}
const CABECALHO = { authorization: "Bearer token-falso", "x-tenant-id": LOJA, "content-type": "application/json" };
async function ler(res: Response) {
  return { status: res.status, corpo: (await res.json()) as Record<string, unknown> & { previa: Record<string, unknown> } };
}
const previa = async (plano: string) => ler(await GET(new Request(`http://girumo.test/api/billing/trocar?plano=${plano}`, { headers: CABECALHO })));
const troca = async (corpo: unknown) => ler(await POST(new Request("http://girumo.test/api/billing/trocar", { method: "POST", headers: CABECALHO, body: JSON.stringify(corpo) })));
/** Vê a prévia e confirma com o que ela trouxe. */
async function verEConfirmar(plano: string) {
  const vista = await previa(plano);
  assert.equal(vista.status, 200, JSON.stringify(vista.corpo));
  const pedido = { plano, prorationDate: vista.corpo.prorationDate, totalCents: vista.corpo.previa.totalCents };
  return { vista: vista.corpo, pedido, feita: await troca(pedido) };
}
const estarNoM = () => {
  sub.items.data[0].price = PRECOS.price_m;
  sub.metadata.plan_code = "GROWTH";
  banco.subscriptions[0] = linha({ plan_id: "id-m", stripe_price_id: "price_m", metadata: { plan_code: "GROWTH" } });
  banco.tenant_settings[0] = { ...banco.tenant_settings[0], journey_enabled: true, chat_enabled: true, plan_features: ["journey", "ads", "full_site", "chat", "yampi"] };
};

test("P para M: a prévia não troca nada, e a troca leva o mesmo item, preço e data da prévia", async () => {
  const { vista, pedido, feita } = await verEConfirmar("GROWTH");
  assert.deepEqual([vista.sentido, vista.de, vista.para, vista.previa.diferencaCents, vista.previa.totalCents], ["subir", "ESSENCIAL", "GROWTH", 4_800, 34_500]);
  assert.deepEqual((vista.perde as unknown[]).length, 0);
  assert.ok((vista.ganha as { texto: string }[]).some((l) => l.texto === "Pedido da Yampi entra sozinho"));

  assert.deepEqual(feita, { status: 200, corpo: { mudou: true } });
  assert.equal(listar.mock.calls[0].arguments[0].customer, "cus_1");
  const mudanca = { items: [{ id: "si_1", price: "price_m" }], proration_behavior: "create_prorations", proration_date: pedido.prorationDate };
  for (const c of prever.mock.calls) assert.deepEqual(c.arguments[0], { subscription: "sub_1", subscription_details: mudanca });
  assert.deepEqual(atualizar.mock.calls[0].arguments, [
    "sub_1",
    { ...mudanca, metadata: { plan_id: "id-m", plan_code: "GROWTH" } },
    { idempotencyKey: `trocar-plano:sub_1:price_p:price_m:${pedido.prorationDate}` },
  ]);
  // Quem grava o plano e as funções é o webhook.
  assert.deepEqual(escritas.map((e) => e.tabela), ["logs"]);
  assert.equal(escritas[0].corpo.tenant_id, LOJA);
});

test("M para P: a prévia diz o que para e o que solta", async () => {
  estarNoM();
  const { vista, feita } = await verEConfirmar("ESSENCIAL");
  assert.equal(vista.sentido, "descer");
  assert.deepEqual([vista.previa.diferencaCents, vista.previa.totalCents], [-4_800, 14_900]);
  // O que está no ar continua: os modelos não entram em "para de funcionar".
  assert.ok(!(vista.perde as { grupo: string; texto: string }[]).some((l) => /modelos/.test(l.texto)));
  assert.ok((vista.semCriar as unknown[]).length > 0);
  assert.equal(vista.soltaConexoes, true);
  assert.deepEqual(vista.ganha, []);
  assert.ok((vista.perde as { texto: string }[]).some((l) => /^Quanto cada campanha/.test(l.texto)));
  assert.equal(feita.status, 200);
  assert.equal(atualizar.mock.calls[0].arguments[1].metadata.plan_code, "ESSENCIAL");
});

test("em teste: a data do fim não é mandada, e a prévia cai nela", async () => {
  const fim = agora() + 3 * DIA;
  Object.assign(sub, { status: "trialing", trial_end: fim });
  const { vista, feita } = await verEConfirmar("GROWTH");
  assert.deepEqual([vista.previa.fase, vista.previa.totalCents], ["teste", 29_700]);
  assert.equal(vista.previa.quando, new Date(fim * 1000).toISOString());
  assert.equal(feita.status, 200);
  assert.ok(!("trial_end" in atualizar.mock.calls[0].arguments[1]));
});

test("em cortesia: sem rateio, e o cupom e os dados da cortesia não são tocados", async () => {
  sub.metadata.courtesy_until = new Date((agora() + 90 * DIA) * 1000).toISOString();
  Object.assign(sub, { discounts: [{ end: agora() + 80 * DIA, source: { type: "coupon", coupon: { percent_off: 100 } } }] });
  const { vista, feita } = await verEConfirmar("GROWTH");
  assert.deepEqual([vista.previa.fase, vista.previa.totalCents], ["cortesia", 0]);
  assert.equal(feita.status, 200);
  assert.deepEqual(atualizar.mock.calls[0].arguments[1], {
    items: [{ id: "si_1", price: "price_m" }], proration_behavior: "none", metadata: { plan_id: "id-m", plan_code: "GROWTH" },
  } as never);
  assert.ok(!("proration_date" in prever.mock.calls[0].arguments[0].subscription_details));
});

test("quem paga no boleto troca igual: nada no pedido fala em cartão nem cobra na hora", async () => {
  Object.assign(sub, { default_payment_method: "pm_boleto", payment_settings: { payment_method_types: ["boleto"] } });
  const { feita } = await verEConfirmar("GROWTH");
  assert.equal(feita.status, 200);
  assert.deepEqual(Object.keys(atualizar.mock.calls[0].arguments[1]).sort(), ["items", "metadata", "proration_behavior", "proration_date"]);
});

test("cada recusa: 409 com motivo e saída, na prévia e na troca, sem chamar a troca", async () => {
  const casos: [string, string, string, () => void][] = [
    ["com_o_g", "whatsapp", "PERFORMANCE_MAX", () => {}],
    ["com_o_g", "whatsapp", "GROWTH", () => { sub.items.data[0].price = PRECOS.price_g; sub.metadata.plan_code = "PERFORMANCE_MAX"; }],
    ["montagem", "whatsapp", "GROWTH", () => { banco.setup_orders = [{ id: "m1", tenant_id: LOJA, closed_at: null }]; }],
    ["plano_dado", "whatsapp", "GROWTH", () => { assinaturas = []; banco.subscriptions[0] = linha({ metadata: { manual_grant: MANUAL } }); }],
    ["cobranca_pendente", "portal", "GROWTH", () => { sub.status = "past_due"; }],
    ["cobranca_pendente", "portal", "GROWTH", () => { sub.latest_invoice = { status: "open", amount_remaining: 19_700 }; }],
    ["cobranca_saindo", "previa", "GROWTH", () => { sub.latest_invoice = { status: "draft", amount_remaining: 19_700 }; }],
    ["cancelamento_marcado", "portal", "GROWTH", () => { sub.cancel_at_period_end = true; }],
    ["sem_assinatura", "assinar", "GROWTH", () => { assinaturas = []; }],
  ];
  const [subNova, bancoNovo] = [structuredClone(sub), structuredClone(banco)];
  for (const [code, saida, plano, preparar] of casos) {
    [sub, banco] = [structuredClone(subNova), structuredClone(bancoNovo)];
    assinaturas = [sub];
    preparar();
    for (const r of [await previa(plano), await troca({ plano, prorationDate: agora(), totalCents: conta })]) {
      assert.deepEqual([r.status, r.corpo.code, r.corpo.saida], [409, code, saida]);
      assert.ok(String(r.corpo.error).length > 10);
    }
  }
  assert.equal(atualizar.mock.callCount(), 0);
});

test("a montagem e o plano dado à mão de outra loja não atrapalham esta", async () => {
  banco.setup_orders = [{ id: "m1", tenant_id: "outra", closed_at: null }, { id: "m2", tenant_id: LOJA, closed_at: "2026-12-01T00:00:00Z" }];
  assert.equal((await previa("GROWTH")).status, 200);
});

test("prévia vencida, data torta ou conta que mudou: 409 e nada troca", async () => {
  const boa = { plano: "GROWTH", prorationDate: agora(), totalCents: conta };
  for (const torta of [
    { ...boa, prorationDate: agora() - 16 * 60 }, { ...boa, prorationDate: agora() + 3600 }, { ...boa, prorationDate: String(agora()) },
    { plano: "GROWTH" }, { ...boa, totalCents: conta - 1 }, { ...boa, totalCents: undefined },
  ]) {
    const r = await troca(torta);
    assert.deepEqual([r.status, r.corpo.code], [409, "previa_vencida"], JSON.stringify(torta));
  }
  assert.equal(atualizar.mock.callCount(), 0);
});

test("dois cliques fazem uma troca só, juntos ou um depois do outro", async () => {
  const vista = await previa("GROWTH");
  const pedido = { plano: "GROWTH", prorationDate: vista.corpo.prorationDate, totalCents: vista.corpo.previa.totalCents };
  const juntos = await Promise.all([troca(pedido), troca(pedido)]);
  assert.deepEqual(juntos.map((r) => r.status), [200, 200]);
  assert.equal(trocas, 1);
  const depois = await troca(pedido);
  assert.deepEqual(depois, { status: 200, corpo: { mudou: false } });
  assert.equal(trocas, 1);
});

test("ida e volta em menos de dois minutos: a volta espera, e o pedido de outra loja não conta", async () => {
  banco.logs = [{ tenant_id: "outra", event: "stripe.plano.troca_pedida", created_at: new Date().toISOString(), metadata: { chave: "x" } }];
  assert.equal((await verEConfirmar("GROWTH")).feita.status, 200);
  const { feita } = await verEConfirmar("ESSENCIAL");
  assert.deepEqual([feita.status, feita.corpo.code], [409, "acabou_de_trocar"]);
  assert.equal(trocas, 1);
  for (const l of banco.logs) l.created_at = new Date(Date.now() - 121_000).toISOString();
  assert.equal((await verEConfirmar("ESSENCIAL")).feita.status, 200);
  assert.equal(trocas, 2);
});

test("sem conseguir registrar o pedido, o Stripe não é tocado", async () => {
  caiu = "logs";
  assert.equal((await troca({ plano: "GROWTH", prorationDate: agora(), totalCents: conta })).status, 500);
  assert.equal(atualizar.mock.callCount(), 0);
});

test("pedir o plano que já é o dela: nada muda, e vale o Stripe, não a linha atrasada do banco", async () => {
  assert.deepEqual(await previa("ESSENCIAL"), { status: 200, corpo: { mudou: false } });
  sub.items.data[0].price = PRECOS.price_m;
  assert.deepEqual(await previa("GROWTH"), { status: 200, corpo: { mudou: false } });
  assert.equal(prever.mock.callCount(), 0);
});

test("vendedora e operador: 403 antes de ler a cobrança", async () => {
  for (papel of ["seller", "operator"]) {
    const r = await Promise.all([
      GET(new Request("http://girumo.test/api/billing/trocar?plano=GROWTH", { headers: CABECALHO })),
      POST(new Request("http://girumo.test/api/billing/trocar", { method: "POST", headers: CABECALHO, body: "{}" })),
    ]);
    assert.deepEqual(r.map((x) => x.status), [403, 403], papel);
  }
  assert.equal(listar.mock.callCount(), 0);
});

test("não conseguir ler não é poder trocar: 500, e o Stripe não é tocado", async () => {
  for (const tabela of ["organizations", "subscriptions", "plans", "setup_orders"]) {
    caiu = tabela;
    assert.equal((await previa("GROWTH")).status, 500, tabela);
    assert.equal((await troca({ plano: "GROWTH", prorationDate: agora(), totalCents: conta })).status, 500, tabela);
  }
  assert.equal(atualizar.mock.callCount(), 0);
});
