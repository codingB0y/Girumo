import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

import { estadoDoPlano, type LinhaDaAssinatura } from "@/components/painel/configuracoes/vitrine/plano-estado";
import type { Linha } from "@/test/postgrest-filtrante";

import { GET } from "./route";

/**
 * O que a loja recebe da própria assinatura, operador incluído: só o que as telas usam. A linha guarda também a concessão
 * manual (quem deu e o motivo, texto que a Girumo escreve para si) e os ids do Stripe.
 */

const AGORA = new Date("2026-10-06T12:00:00.000Z");
const FIM = "2026-10-10T15:00:00.000Z";
const INTEIRA: Linha = {
  id: "55555555-5555-4555-8555-555555555555",
  tenant_id: "loja-a",
  plan_id: "22222222-2222-4222-8222-222222222222",
  status: "active",
  stripe_customer_id: "cliente-no-stripe",
  stripe_subscription_id: "assinatura-no-stripe",
  current_period_end: FIM,
  cancel_at_period_end: false,
  metadata: {
    stripe_status: "active",
    cancel_reason: null,
    manual_grant: {
      granted_by: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      granted_at: "2026-10-01T00:00:00.000Z",
      reason: "motivo que a Girumo escreveu para si",
    },
  },
  plans: { id: "22222222-2222-4222-8222-222222222222", code: "GROWTH", name: "Growth", price_cents: 19700, limits: {} },
};
let linha: Linha | null = INTEIRA;

/** Como o PostgREST: devolve só o que o `select` pediu, embed incluído. */
function projetar(origem: Linha, select: string): Linha {
  const saida: Linha = {};
  for (const [, coluna, , dentro] of select.matchAll(/([\w*]+)(\(([^)]*)\))?/g)) {
    if (coluna === "*") Object.assign(saida, origem);
    else saida[coluna] = dentro && origem[coluna] ? projetar(origem[coluna] as Linha, dentro) : origem[coluna];
  }
  return saida;
}

const supabase = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://supabase.falso");
  const daLoja = linha && url.searchParams.get("tenant_id") === "eq.loja-a";
  const banco: Record<string, unknown> = {
    "/auth/v1/user": { id: "usuario-1" },
    "/rest/v1/memberships": [{ tenant_id: "loja-a", role: "operator", modules: [] }],
    "/rest/v1/subscriptions": daLoja ? [projetar(linha!, url.searchParams.get("select") ?? "*")] : [],
  };
  if (!(url.pathname in banco)) res.statusCode = 500;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(banco[url.pathname] ?? { message: `inesperado: ${url.pathname}` }));
});

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  const { port } = supabase.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.SUPABASE_ANON_KEY = "chave-anon-falsa";
});

after(() => {
  supabase.close();
});

async function comoOperador(banco: Linha | null): Promise<unknown> {
  linha = banco;
  const res = await GET(new Request("http://girumo.test/api/subscription", { headers: { authorization: "Bearer token-falso" } }));
  assert.equal(res.status, 200);
  return res.json();
}

test("o operador recebe só o que as telas usam: nem motivo, nem quem concedeu, nem id do Stripe", async () => {
  assert.deepEqual(await comoOperador(INTEIRA), {
    status: "active",
    current_period_end: FIM,
    cancel_at_period_end: false,
    metadata: { stripe_status: "active", cancel_reason: null },
    plans: { code: "GROWTH", name: "Growth", price_cents: 19700 },
  });
});

test("a aba Plano ainda recebe cada campo que decide o estado", async () => {
  const casos: Array<[string, Linha]> = [
    ["pending_payment", { status: "unpaid", metadata: { stripe_status: "incomplete" } }],
    ["trial_card_reused", { status: "canceled", metadata: { cancel_reason: "trial_card_reused" } }],
    ["canceling", { cancel_at_period_end: true }],
  ];
  for (const [estado, campos] of casos) {
    const resposta = (await comoOperador({ ...INTEIRA, ...campos })) as LinhaDaAssinatura;
    assert.equal(estadoDoPlano(resposta, AGORA)?.state, estado);
  }
});

test("loja sem assinatura continua recebendo null", async () => {
  assert.equal(await comoOperador(null), null);
});

const precoDe = (resposta: unknown) => (resposta as { plans: { price_cents: number } }).plans.price_cents;

test("a loja vê o preço que paga, não o do catálogo, e a linha não vaza", async () => {
  const resposta = await comoOperador({
    ...INTEIRA,
    metadata: { stripe_status: "active", cancel_reason: null, price_cents: 9900 },
  });

  assert.deepEqual(resposta, {
    status: "active",
    current_period_end: FIM,
    cancel_at_period_end: false,
    metadata: { stripe_status: "active", cancel_reason: null },
    plans: { code: "GROWTH", name: "Growth", price_cents: 9900 },
  });
});

test("plano dado à mão custa zero, mesmo com preço de uma assinatura antiga", async () => {
  const metadata = { ...(INTEIRA.metadata as Linha), stripe_status: "canceled", price_cents: 4900 };

  assert.equal(precoDe(await comoOperador({ ...INTEIRA, metadata })), 0);
});

test("assinatura sem plano continua com plans null", async () => {
  const resposta = (await comoOperador({ ...INTEIRA, plans: null })) as { plans: unknown };

  assert.equal(resposta.plans, null);
});
