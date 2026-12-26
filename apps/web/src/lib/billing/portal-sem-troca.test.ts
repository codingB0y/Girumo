import assert from "node:assert/strict";
import { test } from "node:test";
import type Stripe from "stripe";

import { configuracaoDoPortal, MARCA_DO_APP, type AvisoDoPortal } from "./portal-sem-troca";

type Config = Stripe.BillingPortal.Configuration;
type Mudanca = { features?: Partial<Config["features"]> } & Partial<Omit<Config, "features">>;

function config(id: string, { features, ...resto }: Mudanca = {}): Config {
  return {
    id,
    active: true,
    created: 1,
    is_default: false,
    default_return_url: null,
    metadata: {},
    business_profile: { headline: "Loja Exemplo", privacy_policy_url: "https://exemplo.test/privacidade", terms_of_service_url: null },
    features: {
      customer_update: { enabled: true, allowed_updates: ["email", "address"] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true, payment_method_configuration: null },
      subscription_cancel: {
        enabled: true,
        mode: "at_period_end",
        proration_behavior: "none",
        cancellation_reason: { enabled: false, options: ["other"] },
      },
      subscription_update: { enabled: true, default_allowed_updates: ["price"], products: [] },
      ...features,
    },
    ...resto,
  } as unknown as Config;
}

const TROCA_DESLIGADA = { enabled: false } as Config["features"]["subscription_update"];
const padrao = (over: Mudanca = {}) => config("bpc_padrao", { is_default: true, ...over });
const doApp = (over: Mudanca = {}, id = "bpc_app") =>
  config(id, { metadata: MARCA_DO_APP, ...over, features: { subscription_update: TROCA_DESLIGADA, ...over.features } });

/** Porta falsa: registra o que o app pediu, na ordem, e falha onde mandarem. */
function porta(configs: Config[], falhar?: "list" | "create" | "update") {
  const chamadas: { metodo: string; id?: string; params: Record<string, unknown>; opcoes?: Record<string, unknown> }[] = [];
  const avisos: AvisoDoPortal[] = [];
  const recusa = Object.assign(new Error("texto do Stripe com cus_segredo"), { type: "StripePermissionError", code: "sem_acesso", statusCode: 403 });
  const registrar = (metodo: "list" | "create" | "update", params: unknown, opcoes: unknown, id?: string) => {
    chamadas.push({ metodo, id, params: params as Record<string, unknown>, opcoes: opcoes as Record<string, unknown> });
    if (falhar === metodo) throw recusa;
  };
  const porChave = new Map<string, Config>();
  const stripe = {
    billingPortal: {
      configurations: {
        async *list(params: unknown, opcoes: unknown) {
          registrar("list", params, opcoes);
          yield* configs;
        },
        async create(params: unknown, opcoes: { idempotencyKey: string }) {
          registrar("create", params, opcoes);
          const criada = porChave.get(opcoes.idempotencyKey) ?? doApp({}, `bpc_nova_${porChave.size + 1}`);
          porChave.set(opcoes.idempotencyKey, criada);
          return criada;
        },
        async update(id: string, params: unknown, opcoes: unknown) {
          registrar("update", params, opcoes, id);
          return doApp({}, id);
        },
      },
    },
  } as unknown as Stripe;
  const abrir = () => configuracaoDoPortal(stripe, async (aviso) => void avisos.push(aviso));
  return { abrir, chamadas, avisos, metodos: () => chamadas.map((c) => c.metodo) };
}

const featuresDe = (c: { params: Record<string, unknown> }) => c.params.features as Stripe.BillingPortal.ConfigurationCreateParams.Features;

test("troca desligada na padrão: só a lista, nenhuma configuração e nenhum aviso", async () => {
  const p = porta([padrao({ features: { subscription_update: TROCA_DESLIGADA } }), doApp()]);
  assert.equal(await p.abrir(), undefined);
  assert.deepEqual(p.metodos(), ["list"]);
  assert.deepEqual(p.avisos, []);
});

test("troca ligada e sem configuração do app: cria a cópia com a troca desligada e o cancelamento da padrão", async () => {
  const p = porta([padrao()]);
  assert.equal(await p.abrir(), "bpc_nova_1");
  assert.deepEqual(p.metodos(), ["list", "create"]);
  const { params } = p.chamadas[1];
  assert.deepEqual(params, {
    metadata: MARCA_DO_APP,
    business_profile: { headline: "Loja Exemplo", privacy_policy_url: "https://exemplo.test/privacidade" },
    features: {
      customer_update: { enabled: true, allowed_updates: ["address", "email"] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: {
        enabled: true,
        mode: "at_period_end",
        proration_behavior: "none",
      },
      subscription_update: { enabled: false },
    },
  });
  assert.deepEqual(p.avisos, [{ evento: "troca_ligada", resultado: "criada" }]);
});

test("recurso desligado ou lista vazia na padrão: vai só o interruptor, sem lista vazia", async () => {
  const p = porta([
    padrao({
      features: {
        customer_update: { enabled: false, allowed_updates: [] },
        payment_method_update: { enabled: false, payment_method_configuration: null },
        subscription_cancel: { enabled: false } as Config["features"]["subscription_cancel"],
      },
    }),
  ]);
  await p.abrir();
  const f = featuresDe(p.chamadas[1]);
  assert.deepEqual(f.customer_update, { enabled: false });
  assert.deepEqual(f.payment_method_update, { enabled: false });
  assert.deepEqual(f.subscription_cancel, { enabled: false });
});

test("cancelamento imediato com rateio e motivos: a cópia leva tudo", async () => {
  const subscription_cancel = {
    enabled: true,
    mode: "immediately",
    proration_behavior: "create_prorations",
    cancellation_reason: { enabled: true, options: ["unused", "other"] },
  } as Config["features"]["subscription_cancel"];
  const p = porta([padrao({ features: { subscription_cancel } })]);
  await p.abrir();
  assert.deepEqual(featuresDe(p.chamadas[1]).subscription_cancel, {
    ...subscription_cancel,
    cancellation_reason: { enabled: true, options: ["other", "unused"] },
  });
});

test("a do app igual à padrão: só usa, mesmo com as listas em outra ordem", async () => {
  const p = porta([padrao(), doApp({ features: { customer_update: { enabled: true, allowed_updates: ["address", "email"] } } })]);
  assert.equal(await p.abrir(), "bpc_app");
  assert.deepEqual(p.metodos(), ["list"]);
  assert.deepEqual(p.avisos, [{ evento: "troca_ligada", resultado: "em_uso" }]);
});

test("a padrão mudou: atualiza a do app, limpando o que saiu", async () => {
  const p = porta([
    padrao({ features: { invoice_history: { enabled: false } }, business_profile: { headline: null, privacy_policy_url: null, terms_of_service_url: null } }),
    doApp(),
  ]);
  assert.equal(await p.abrir(), "bpc_app");
  assert.deepEqual(p.metodos(), ["list", "update"]);
  assert.equal(p.chamadas[1].id, "bpc_app");
  assert.deepEqual(p.chamadas[1].params.business_profile, { headline: "", privacy_policy_url: "", terms_of_service_url: "" });
  assert.deepEqual(featuresDe(p.chamadas[1]).invoice_history, { enabled: false });
  assert.deepEqual(featuresDe(p.chamadas[1]).subscription_cancel?.cancellation_reason, { enabled: false });
  assert.deepEqual(featuresDe(p.chamadas[1]).subscription_update, { enabled: false });
  assert.deepEqual(p.avisos, [{ evento: "troca_ligada", resultado: "atualizada" }]);
});

test("alguém ligou a troca na do app: volta a desligar", async () => {
  const p = porta([padrao(), doApp({ features: { subscription_update: padrao().features.subscription_update } })]);
  assert.equal(await p.abrir(), "bpc_app");
  assert.deepEqual(p.metodos(), ["list", "update"]);
});

test("configuração de outra origem não é a do app, e entre duas do app vale a mais antiga", async () => {
  const alheia = config("bpc_alheia", { metadata: { app: "outro" } });
  const p = porta([doApp({ created: 9 }, "bpc_depois"), alheia, padrao(), doApp({ created: 3 }, "bpc_antes")]);
  assert.equal(await p.abrir(), "bpc_antes");
});

for (const [etapa, configs] of [
  ["list", [padrao()]],
  ["create", [padrao()]],
  ["update", [padrao({ features: { invoice_history: { enabled: false } } }), doApp()]],
] as const) {
  test(`falha em ${etapa}: fica a padrão, com o motivo e sem o texto do Stripe`, async () => {
    const p = porta([...configs], etapa);
    assert.equal(await p.abrir(), undefined);
    const falha = p.avisos.find((a) => a.evento === "falhou");
    assert.deepEqual(falha, {
      evento: "falhou",
      etapa: { list: "listar", create: "criar", update: "atualizar" }[etapa],
      motivo: { tipo: "StripePermissionError", codigo: "sem_acesso", status: 403, campo: null },
    });
    assert.doesNotMatch(JSON.stringify(p.avisos), /cus_|texto do Stripe/);
    assert.equal(p.avisos.some((a) => a.evento === "troca_ligada" && a.resultado === "nao_protegida"), etapa !== "list");
  });
}

test("conta sem configuração padrão: segue como hoje, com aviso", async () => {
  const p = porta([doApp()]);
  assert.equal(await p.abrir(), undefined);
  assert.deepEqual(p.metodos(), ["list"]);
  assert.equal(p.avisos[0].evento, "sem_padrao");
});

test("duas aberturas ao mesmo tempo: mesma chave, uma configuração só", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-26T12:00:00Z") });
  const p = porta([padrao()]);
  assert.deepEqual(await Promise.all([p.abrir(), p.abrir()]), ["bpc_nova_1", "bpc_nova_1"]);
  const criacoes = p.chamadas.filter((c) => c.metodo === "create");
  assert.equal(criacoes.length, 2);
  assert.equal(criacoes[0].opcoes?.idempotencyKey, criacoes[1].opcoes?.idempotencyKey);
  assert.ok(Number(criacoes[0].opcoes?.maxNetworkRetries) >= 3, "a segunda recebe 409 enquanto a primeira cria");

  // Uma hora depois a chave é outra: resposta guardada de configuração arquivada não volta o dia todo.
  t.mock.timers.setTime(Date.parse("2026-12-26T13:00:00Z"));
  await p.abrir();
  assert.notEqual(p.chamadas.at(-1)?.opcoes?.idempotencyKey, criacoes[0].opcoes?.idempotencyKey);
});

test("listar, criar e atualizar têm prazo curto: o portal não espera a configuração", async () => {
  const p = porta([padrao()]);
  await p.abrir();
  for (const c of p.chamadas) assert.ok(Number(c.opcoes?.timeout) <= 5000, c.metodo);
});

test("o que foi criado ou atualizado não é atualizado de novo na abertura seguinte", async () => {
  const semNada = padrao({
    business_profile: { headline: null, privacy_policy_url: null, terms_of_service_url: null },
    features: { customer_update: { enabled: false, allowed_updates: [] } },
  });
  for (const inicio of [[semNada], [semNada, doApp({ features: { invoice_history: { enabled: false } } })]]) {
    const ida = porta(inicio);
    await ida.abrir();
    // O Stripe devolve o que recebeu, com "" virando null e o que não foi mandado no padrão dele.
    const enviado = ida.chamadas[1].params as { features: Config["features"]; business_profile: Record<string, string> };
    const { headline, privacy_policy_url, terms_of_service_url } = enviado.business_profile;
    const gravada = doApp({
      business_profile: { headline: headline || null, privacy_policy_url: privacy_policy_url || null, terms_of_service_url: terms_of_service_url || null },
      features: {
        ...enviado.features,
        customer_update: { enabled: false, allowed_updates: ["email"] },
        subscription_cancel: { ...enviado.features.subscription_cancel, cancellation_reason: { enabled: false, options: ["unused"] } },
      },
    });
    const volta = porta([semNada, gravada]);
    assert.equal(await volta.abrir(), "bpc_app");
    assert.deepEqual(volta.metodos(), ["list"]);
  }
});
