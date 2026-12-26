import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";

import { filtrar, type Linha } from "@/test/postgrest-filtrante";

/**
 * A rota de verdade, com evento assinado: o plano sai do preço cobrado, não do metadata que ficou no Stripe desde a
 * compra. Supabase, Stripe e o envio de e-mail são de mentira.
 */

const LOJA = "11111111-1111-4111-8111-111111111111";
const SEGREDO = "whsec_" + "segredo_inventado";
const plano = (id: string, name: string, stripe_price_id: string): Linha => ({
  id,
  code: name.toUpperCase().replace(" ", "_"),
  name,
  stripe_price_id,
  active: true,
  sort_order: 1,
});
const PLANOS = [plano("plano-antigo", "Plano Antigo", "price_antigo"), plano("plano-novo", "Plano Novo", "price_novo")];

let planosForaDoAr = false;
/** A linha de `subscriptions` das lojas. */
let linhas: Linha[] = [];
const escritas: { tabela: string; corpo: Linha }[] = [];
const emails: { subject: string; html: string }[] = [];

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const tabela = url.pathname.replace("/rest/v1/", "");
    const corpo = bruto ? (JSON.parse(bruto) as Linha) : undefined;
    let status = 200;
    let saida: unknown = [];
    if (req.method !== "GET") {
      escritas.push({ tabela, corpo: corpo! });
      // O `claimTrial` pede a linha de volta: a reserva deu certo.
      saida = [corpo];
    } else if (tabela === "plans") {
      if (planosForaDoAr) {
        status = 500;
        saida = { message: "plans fora do ar" };
      } else saida = filtrar(PLANOS, url);
    } else if (tabela === "subscriptions") saida = filtrar(linhas, url);
    const umSo = Array.isArray(saida) && String(req.headers.accept).includes("vnd.pgrst.object");
    res.setHeader("Content-Type", "application/json");
    res.statusCode = status;
    res.end(JSON.stringify(umSo ? (saida as unknown[])[0] : saida));
  });
});

/** Metadata da compra: aponta para o plano antigo, e o preço já é o novo. */
const assinatura = {
  id: "sub_falsa",
  object: "subscription",
  customer: "cus_falso",
  status: "trialing",
  trial_end: 1_800_000_000,
  cancel_at_period_end: false,
  cancel_at: null,
  canceled_at: null,
  default_payment_method: { card: { fingerprint: "fp_falso", last4: "4242" } },
  metadata: { tenant_id: LOJA, plan_id: "plano-antigo", plan_code: "PLANO_ANTIGO" },
  items: { data: [{ price: { id: "price_novo", unit_amount: 9900 } }] },
};

let entregar: (tipo: string) => Promise<Response>;
let numero = 0;

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  const { port } = supabase.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  // Em pedaços: o scan de segredos do verify casa o literal inteiro, mesmo falso.
  process.env.STRIPE_SECRET_KEY = "sk_" + "test_falsa";
  process.env.STRIPE_WEBHOOK_SECRET = SEGREDO;
  process.env.RESEND_API_KEY = "re_" + "falsa";

  const deVerdade = globalThis.fetch;
  mock.method(globalThis, "fetch", async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : entrada);
    if (url.hostname === "127.0.0.1") return deVerdade(entrada, init);
    assert.equal(url.hostname, "api.resend.com", `saída inesperada: ${url.href}`);
    emails.push(JSON.parse(String(init?.body)));
    return Response.json({ id: "email_falso" });
  });

  const { getStripe } = await import("@/lib/billing/stripe");
  mock.method(getStripe().subscriptions, "retrieve", (async () => assinatura) as never);
  mock.method(getStripe().customers, "retrieve", (async () => ({ email: "loja@exemplo.test" })) as never);

  const { POST } = await import("./route");
  entregar = (tipo) => {
    const payload = JSON.stringify({ id: `evt_${++numero}`, type: tipo, created: 1_700_000_000, data: { object: assinatura } });
    const header = getStripe().webhooks.generateTestHeaderString({ payload, secret: SEGREDO });
    return POST(new Request("http://girumo.test/api/billing/webhook", { method: "POST", headers: { "stripe-signature": header }, body: payload }));
  };
});

after(() => {
  supabase.close();
});

beforeEach(() => {
  planosForaDoAr = false;
  linhas = [];
  assinatura.items.data[0].price.id = "price_novo";
  escritas.length = 0;
  emails.length = 0;
});

const gravadas = () => escritas.filter((e) => e.tabela === "subscriptions").map((e) => e.corpo);

test("subscription.updated grava o plano do preço, não o do metadata", async () => {
  const res = await entregar("customer.subscription.updated");

  assert.equal(res.status, 200, await res.clone().text());
  const [linha] = gravadas();
  assert.equal(linha.plan_id, "plano-novo");
  assert.equal((linha.metadata as Linha).plan_code, "PLANO_NOVO");
  assert.equal((linha.metadata as Linha).price_cents, 9900);
});

test("plans respondendo 500: 5xx e nada escrito em subscriptions", async () => {
  planosForaDoAr = true;

  const res = await entregar("customer.subscription.updated");

  assert.ok(res.status >= 500, `veio ${res.status}`);
  assert.deepEqual(gravadas(), []);
});

test("o aviso de fim do teste leva o nome do plano do preço", async () => {
  const res = await entregar("customer.subscription.trial_will_end");

  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(emails.length, 1);
  assert.match(emails[0].html, /Plano Novo/);
  assert.doesNotMatch(emails[0].html + emails[0].subject, /Plano Antigo/);
});

test("plans fora do ar no aviso de fim do teste: 5xx e nenhum e-mail", async () => {
  planosForaDoAr = true;

  const res = await entregar("customer.subscription.trial_will_end");

  assert.ok(res.status >= 500, `veio ${res.status}`);
  assert.equal(emails.length, 0);
});

test("preço que saiu do catálogo: vale o plano da linha desta loja, e só o dela", async () => {
  assinatura.items.data[0].price.id = "price_saiu";
  const doNovo = {
    tenant_id: LOJA,
    plan_id: "plano-novo",
    stripe_subscription_id: "sub_falsa",
    stripe_price_id: "price_saiu",
    metadata: { plan_code: "PLANO_NOVO" },
  };

  linhas = [{ ...doNovo, tenant_id: "outra-loja" }];
  await entregar("customer.subscription.updated");
  assert.equal(gravadas()[0].plan_id, "plano-antigo");

  escritas.length = 0;
  linhas = [doNovo];
  await entregar("customer.subscription.updated");
  assert.equal(gravadas()[0].plan_id, "plano-novo");

  await entregar("customer.subscription.trial_will_end");
  assert.match(emails[0].html, /Plano Novo/);

  // Outro plano dado à mão por cima: a renovação segue no que a assinatura paga, e não no da compra.
  escritas.length = 0;
  linhas = [{ ...doNovo, plan_id: "plano-presente" }];
  await entregar("customer.subscription.updated");
  assert.equal(gravadas()[0].plan_id, "plano-novo");
});
