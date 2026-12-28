import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import type Stripe from "stripe";

import { levarEmailParaCobranca } from "./email-da-cobranca";

/** O supabase-js de verdade contra um PostgREST falso; o Stripe é um objeto de mentira, que guarda o e-mail de cada cliente. */

const PESSOA = "33333333-3333-4333-8333-333333333333";
const [LOJA_A, LOJA_B] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
const [ATUAL, NOVO] = ["dona@loja.test", "nova@loja.test"];

type Linha = { tenant_id: string; level: string; event: string; message: string; metadata: unknown; actor_user_id?: string };
let lojas: string[] = [];
let naLoja: Record<string, string | null> = {};
let noEspelho: Record<string, string | null> = {};
let quebrada = "";
let registros: Linha[] = [];
let adesoes: URL[] = [];
const saida: string[] = [];

const postgrest = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://postgrest.falso");
    const tabela = url.pathname.replace("/rest/v1/", "");
    const responde = (status: number, dados: unknown) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(dados));
    };
    if (quebrada === tabela || (quebrada && url.search.includes(quebrada))) return responde(400, { code: "57014", message: `banco fora: ${ATUAL}` });
    const linha = (de: Record<string, string | null>, coluna: string) => {
      const id = url.searchParams.get(coluna)?.replace("eq.", "") ?? "";
      return responde(200, id in de ? [{ stripe_customer_id: de[id] }] : []);
    };
    if (tabela === "memberships") {
      adesoes.push(url);
      return responde(200, lojas.map((tenant_id) => ({ tenant_id })));
    }
    if (tabela === "organizations") return linha(naLoja, "id");
    if (tabela === "subscriptions") return linha(noEspelho, "tenant_id");
    if (tabela === "logs") {
      registros.push(JSON.parse(bruto));
      return responde(201, null);
    }
    return responde(500, { message: "inesperado" });
  });
});

type Cliente = { email: string | null } | { deleted: true };
let clientes: Record<string, Cliente> = {};
let falhaNoStripe: Record<string, object> = {};
let abertos = 0;
let trocas: [string, unknown][] = [];
const prazos: (Stripe.RequestOptions | undefined)[] = [];
const stripe = () => {
  abertos++;
  return {
    customers: {
      retrieve: async (id: string, _params: unknown, opcoes?: Stripe.RequestOptions) => {
        prazos.push(opcoes);
        if (falhaNoStripe[id]) throw Object.assign(new Error(`falhou para ${ATUAL}`), falhaNoStripe[id]);
        return { id, ...clientes[id] };
      },
      update: async (id: string, dados: { email: string }, opcoes?: Stripe.RequestOptions) => {
        prazos.push(opcoes);
        trocas.push([id, dados]);
        clientes[id] = { ...dados };
        return { id, ...dados };
      },
    },
  } as unknown as Stripe;
};

const levar = () => levarEmailParaCobranca({ authUserId: PESSOA, novo: NOVO, saiDe: (e) => e?.toLowerCase() === ATUAL }, stripe);
const eventos = () => registros.map((r) => [r.tenant_id, r.level, r.event]);

const erroOriginal = console.error;
before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-do-falso";
  console.error = (...partes: unknown[]) => void saida.push(partes.map(String).join(" "));
});
after(() => {
  console.error = erroOriginal;
  postgrest.close();
});
beforeEach(() => {
  lojas = [LOJA_A];
  naLoja = { [LOJA_A]: "cus_a", [LOJA_B]: "cus_b" };
  noEspelho = {};
  quebrada = "";
  clientes = { cus_a: { email: ATUAL }, cus_b: { email: ATUAL } };
  falhaNoStripe = {};
  abertos = 0;
  registros = [];
  adesoes = [];
  trocas = [];
  saida.length = prazos.length = 0;
});
/** Vale para todos os casos: nem o registro nem o log do servidor levam endereço, e o registro não diz quem fez. */
function semEndereco() {
  assert.doesNotMatch(JSON.stringify(registros) + saida.join(), /@/);
  assert.ok(registros.every((r) => !("actor_user_id" in r)));
}

test("o cliente ainda com o e-mail antigo passa para o novo, com registro na loja", async () => {
  clientes.cus_a = { email: "Dona@Loja.test" };
  await levar();
  assert.deepEqual(trocas, [["cus_a", { email: NOVO }]]);
  assert.deepEqual(eventos(), [[LOJA_A, "info", "billing.customer_email.updated"]]);
  // Só as lojas em que a pessoa entrou e cuida da cobrança.
  assert.deepEqual(["user_id", "accepted_at", "role"].map((c) => adesoes[0].searchParams.get(c)), [`eq.${PESSOA}`, "not.is.null", "in.(owner,admin)"]);
  assert.ok(prazos.length === 2 && prazos.every((p) => Number(p?.timeout) <= 10_000), "sem prazo, vale o de 80 s da biblioteca");
  semEndereco();
});

test("na segunda vez não há troca nem registro novo", async () => {
  await levar();
  await levar();
  assert.equal(trocas.length, 1);
  assert.equal(registros.length, 1);
});

test("outro e-mail na cobrança, cliente sem e-mail ou apagado: não mexe", async () => {
  for (const cliente of [{ email: "financeiro@loja.test" }, { email: null }, { deleted: true as const }]) {
    clientes.cus_a = cliente;
    await levar();
  }
  assert.deepEqual([trocas, registros], [[], []]);
});

test("loja sem cliente: nem abre o Stripe; só no espelho da assinatura, vale o de lá", async () => {
  naLoja[LOJA_A] = null;
  await levar();
  assert.deepEqual([abertos, trocas, registros], [0, [], []]);
  noEspelho[LOJA_A] = "cus_b";
  await levar();
  assert.deepEqual(trocas, [["cus_b", { email: NOVO }]]);
});

test("duas lojas: uma falha e a outra troca", async () => {
  lojas = [LOJA_A, LOJA_B];
  falhaNoStripe.cus_a = { type: "StripeInvalidRequestError", code: "resource_missing" };
  await levar();
  assert.deepEqual(trocas, [["cus_b", { email: NOVO }]]);
  assert.deepEqual(eventos().sort(), [[LOJA_A, "error", "billing.customer_email.failed"], [LOJA_B, "info", "billing.customer_email.updated"]]);
  assert.deepEqual(registros.find((r) => r.level === "error")?.metadata, { code: "resource_missing" });
  semEndereco();
});

test("Stripe fora do ar: registra a falha, e o mesmo link depois troca", async () => {
  falhaNoStripe.cus_a = { type: "StripeConnectionError" };
  await levar();
  assert.deepEqual(registros.map((r) => [r.event, r.metadata]), [["billing.customer_email.failed", { code: "StripeConnectionError" }]]);
  semEndereco();
  falhaNoStripe = {};
  await levar();
  assert.equal(trocas.length, 1);
});

test("banco fora do ar: não lança, não troca, e a outra loja segue", async () => {
  quebrada = "memberships";
  await levar();
  assert.deepEqual([trocas, registros], [[], []]);
  assert.match(saida.join(), /57014/);
  semEndereco();

  lojas = [LOJA_A, LOJA_B];
  quebrada = LOJA_A;
  await levar();
  assert.deepEqual(trocas, [["cus_b", { email: NOVO }]]);
  assert.deepEqual(registros.find((r) => r.tenant_id === LOJA_A)?.metadata, { code: "banco" });
  semEndereco();
});

test("o registro não gravou: a troca vale, e o log do servidor diz", async () => {
  quebrada = "logs";
  await levar();
  assert.equal(trocas.length, 1);
  assert.match(saida.join(), /57014/);
  semEndereco();
});
