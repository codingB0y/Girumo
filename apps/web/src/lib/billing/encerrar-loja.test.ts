import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";

import { aindaCobra, encerrarLoja, resumoDoEncerramento } from "./encerrar-loja";

/**
 * O supabase-js de verdade contra um PostgREST falso (padrão de
 * `lib/stores/leads.test.ts`): a query que sai é a de produção, só a rede é
 * trocada. É o que prova o `tenant_id` em cada escrita — o service-role passa
 * por cima do RLS, então sem o filtro o encerramento de uma loja apagaria os
 * agendamentos de todas.
 *
 * O Stripe é um objeto falso com só o que o encerramento usa: `list` (iterável
 * assíncrono, como o `ApiListPromise` do SDK), `cancel` e `expire`.
 */

type Pedido = { metodo: string; tabela: string; url: URL; corpo: unknown };
type Resposta = { status: number; corpo?: unknown };

const LOJA = "11111111-1111-4111-8111-111111111111";
const pedidos: Pedido[] = [];
let responder: (p: Pedido) => Resposta = () => ({ status: 500 });

function lerCorpo(req: IncomingMessage): Promise<unknown> {
  return new Promise((pronto) => {
    let bruto = "";
    req.on("data", (pedaco) => {
      bruto += pedaco;
    });
    req.on("end", () => pronto(bruto ? JSON.parse(bruto) : undefined));
  });
}

const postgrest = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://postgrest.falso");
  const pedido: Pedido = {
    metodo: req.method ?? "",
    tabela: url.pathname.replace("/rest/v1/", ""),
    url,
    corpo: await lerCorpo(req),
  };
  pedidos.push(pedido);
  const { status, corpo } = responder(pedido);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(corpo ?? (status >= 400 ? { message: `falha em ${pedido.tabela}` } : [])));
});

let supabase: SupabaseClient;

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  const { port } = postgrest.address() as AddressInfo;
  supabase = createClient(`http://127.0.0.1:${port}`, "chave-do-postgrest-falso", {
    auth: { autoRefreshToken: false, persistSession: false },
  });
});

after(() => {
  postgrest.close();
});

beforeEach(() => {
  pedidos.length = 0;
  desligadas.length = 0;
});

/** Loja com customer no Stripe, 2 agendamentos pendentes e 3 envios na fila. `plano`: a linha de `subscriptions` que ainda valia. */
function lojaComTudo(customer: string | null = "cus_loja", { doEspelho = customer, plano }: { doEspelho?: string | null; plano?: Record<string, unknown> } = {}) {
  return (p: Pedido): Resposta => {
    if (p.tabela === "organizations") return { status: 200, corpo: { stripe_customer_id: customer } };
    if (p.tabela === "subscriptions" && p.metodo === "GET") return { status: 200, corpo: { stripe_customer_id: doEspelho } };
    if (p.tabela === "schedules") return { status: 200, corpo: [{ id: "ag-1" }, { id: "ag-2" }] };
    if (p.tabela === "engine_commands") return { status: 200, corpo: [{ id: "c-1" }, { id: "c-2" }, { id: "c-3" }] };
    if (p.tabela === "subscriptions") return { status: 200, corpo: plano ? [plano] : [] };
    return { status: 404 };
  };
}

/** O que vem sem `customer` é do `cus_loja`; sem `loja`, foi criado à mão no Dashboard e não diz de quem é. */
type NoStripe = { id: string; customer?: string; loja?: string };
const doCustomer = <T extends NoStripe>(lista: T[], customer?: string) =>
  lista.filter((o) => (o.customer ?? "cus_loja") === customer).map(({ loja, ...o }) => ({ ...o, metadata: loja ? { tenant_id: loja } : {} }));

function stripeFalso(assinaturas: Array<NoStripe & { status: Stripe.Subscription.Status }>, falha?: string, sessoes: NoStripe[] = []) {
  const listagens: unknown[] = [];
  const canceladas: string[] = [];
  /** O que mudou no Stripe, na ordem. */
  const passos: string[] = [];
  let criacoes = 0;
  const stripe = {
    checkout: {
      sessions: {
        list: (params: { customer?: string; status?: string }) =>
          (async function* () {
            if (params.status === "open") yield* doCustomer(sessoes, params.customer);
          })(),
        expire: async (id: string) => void passos.push(`fecha ${id}`),
      },
    },
    subscriptions: {
      list: (params: { customer?: string }) => {
        listagens.push(params);
        return (async function* () {
          yield* doCustomer(assinaturas, params.customer);
        })();
      },
      cancel: async (id: string) => {
        if (falha) throw new Error(falha);
        canceladas.push(id);
        passos.push(`cancela ${id}`);
        return { id, status: "canceled" };
      },
    },
  } as unknown as Stripe;
  const fabrica = () => {
    criacoes += 1;
    return stripe;
  };
  return { fabrica, listagens, canceladas, passos, criacoes: () => criacoes };
}

const desligadas: string[] = [];
const desligarMeta = async (t: string) => void desligadas.push(`meta ${t}`);
const encerrarWhatsapp = async (t: string) => desligadas.push(`whatsapp ${t}`) > 0;
const desligarJornada = async (t: string) => void desligadas.push(`jornada ${t}`);
const tirarPlano = async (t: string) => void desligadas.push(`plano ${t}`);
const encerrarMontagem = async (t: string) => void desligadas.push(`montagem ${t}`);

/** Os filtros da query, sem `select`. */
function filtros(url: URL): Record<string, string> {
  return Object.fromEntries([...url.searchParams].filter(([chave]) => chave !== "select"));
}

test("cancela no Stripe toda assinatura viva do customer da loja (plano e add-on), e só as vivas", async () => {
  responder = lojaComTudo();
  const stripe = stripeFalso([
    { id: "sub_plano", status: "active" },
    { id: "sub_addon", status: "past_due" },
    { id: "sub_teste", status: "trialing" },
    { id: "sub_inadimplente", status: "unpaid" },
    { id: "sub_incompleta", status: "incomplete" },
    { id: "sub_pausada", status: "paused" },
    { id: "sub_velha", status: "canceled" },
    { id: "sub_expirada", status: "incomplete_expired" },
  ]);

  const resultado = await encerrarLoja({ supabase, stripe: stripe.fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada, tirarPlano, encerrarMontagem });

  assert.deepEqual(resultado, { error: null, assinaturas: 6, agendamentos: 2, envios: 3, planoDado: false, whatsappSaiu: true });
  // Mutante: listar sem `status: "all"` esconde `past_due`/`unpaid`, que ainda cobram.
  assert.deepEqual(stripe.listagens, [{ customer: "cus_loja", status: "all", limit: 100 }]);
  assert.deepEqual(stripe.canceladas, [
    "sub_plano",
    "sub_addon",
    "sub_teste",
    "sub_inadimplente",
    "sub_incompleta",
    "sub_pausada",
  ]);
});

test("fecha a página de pagamento aberta antes de cancelar: paga depois, ela viraria uma cobrança nova", async () => {
  responder = lojaComTudo();
  const stripe = stripeFalso([{ id: "sub_plano", status: "active" }], undefined, [{ id: "cs_1" }, { id: "cs_2" }]);
  await encerrarLoja({ supabase, stripe: stripe.fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada, tirarPlano, encerrarMontagem });
  assert.deepEqual(stripe.passos, ["fecha cs_1", "fecha cs_2", "cancela sub_plano"]);
});

test("o espelho aponta outro customer (montado à mão no Dashboard): cancela e fecha lá também, menos o que diz ser de outra loja", async () => {
  const OUTRA = "22222222-2222-4222-8222-222222222222";
  const stripe = stripeFalso(
    [
      { id: "sub_dela", status: "active", loja: LOJA },
      { id: "sub_sem_dono", status: "active", customer: "cus_da_mao" },
      { id: "sub_da_vizinha", status: "active", customer: "cus_da_mao", loja: OUTRA },
    ],
    undefined,
    [{ id: "cs_dela", customer: "cus_da_mao", loja: LOJA }, { id: "cs_da_vizinha", customer: "cus_da_mao", loja: OUTRA }],
  );
  const cobra = () => aindaCobra({ supabase, stripe: stripe.fabrica, tenantId: LOJA });
  responder = lojaComTudo("cus_loja", { doEspelho: "cus_da_mao" });
  const resultado = await encerrarLoja({ supabase, stripe: stripe.fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada, tirarPlano, encerrarMontagem });
  assert.equal(resultado.error === null && resultado.assinaturas, 2);
  assert.deepEqual(stripe.passos, ["fecha cs_dela", "cancela sub_dela", "cancela sub_sem_dono"]);

  // A loja sem customer próprio, com a assinatura só no espelho: antes de apagar, ela ainda cobra.
  responder = lojaComTudo(null, { doEspelho: "cus_da_mao" });
  assert.equal(await cobra(), true);
  // Só sobrou a da vizinha: não segura esta.
  responder = lojaComTudo(null, { doEspelho: "cus_da_vizinha" });
  const soDaVizinha = stripeFalso([{ id: "sub_da_vizinha", status: "active", customer: "cus_da_vizinha", loja: OUTRA }]);
  assert.equal(await aindaCobra({ supabase, stripe: soDaVizinha.fabrica, tenantId: LOJA }), false);
});

test("o plano dado à mão acabou junto: quem suspende fica sabendo que reativar não o traz de volta", async () => {
  const rastro = { granted_at: "2026-12-01T12:00:00Z", reason: "parceria" };
  const encerrar = async (plano: Record<string, unknown> | undefined, assinaturas: Parameters<typeof stripeFalso>[0] = []) => {
    responder = lojaComTudo("cus_loja", { plano });
    const r = await encerrarLoja({ supabase, stripe: stripeFalso(assinaturas).fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada, tirarPlano, encerrarMontagem });
    assert.ok(r.error === null);
    return r;
  };
  const dado = await encerrar({ stripe_subscription_id: null, metadata: { manual_grant: rastro } });
  assert.equal(dado.planoDado, true);
  assert.match(resumoDoEncerramento(dado), /^Canceladas: 0 assinatura.* O plano dado à mão também acabou: se reativar a loja, dê de novo\.$/);
  // Assinou depois de ganhar: o rastro continua na linha, e o que acabou foi o plano pago.
  const pago = await encerrar({ stripe_subscription_id: "sub_plano", metadata: { manual_grant: rastro } }, [{ id: "sub_plano", status: "active" }]);
  const revogado = await encerrar({ stripe_subscription_id: null, metadata: { manual_grant: { ...rastro, revoked_at: "2026-12-02T12:00:00Z" } } });
  const semRastro = await encerrar({ stripe_subscription_id: null, metadata: null });
  const semPlano = await encerrar(undefined);
  assert.deepEqual([pago, revogado, semRastro, semPlano].map((r) => r.planoDado), [false, false, false, false]);
  assert.doesNotMatch(resumoDoEncerramento(pago), /à mão/);
});

test("aindaCobra lê o Stripe: só assinatura cancelada ou expirada não conta", async () => {
  responder = lojaComTudo();
  const cobra = (...status: Stripe.Subscription.Status[]) =>
    aindaCobra({ supabase, stripe: stripeFalso(status.map((s, n) => ({ id: `sub_${n}`, status: s }))).fabrica, tenantId: LOJA });
  assert.deepEqual([await cobra(), await cobra("canceled", "incomplete_expired")], [false, false]);
  for (const status of ["active", "trialing", "past_due", "unpaid", "incomplete", "paused"] as const) assert.equal(await cobra("canceled", status), true, status);
  assert.deepEqual(pedidos.slice(0, 2).map((p) => [p.tabela, filtros(p.url)]), [
    ["organizations", { id: `eq.${LOJA}`, tenant_id: `eq.${LOJA}` }], ["subscriptions", { tenant_id: `eq.${LOJA}` }],
  ]);

  responder = lojaComTudo(null);
  const nunca = stripeFalso([{ id: "sub_de_outra", status: "active" }]);
  assert.deepEqual([await aindaCobra({ supabase, stripe: nunca.fabrica, tenantId: LOJA }), nunca.criacoes()], [false, 0]);

  // Sem saber, não diz que não: quem pergunta vai apagar a loja.
  responder = () => ({ status: 500 });
  await assert.rejects(() => aindaCobra({ supabase, stripe: nunca.fabrica, tenantId: LOJA }), /Falha ao ler a loja/);
  responder = (p) => (p.tabela === "subscriptions" ? { status: 500 } : lojaComTudo()(p));
  await assert.rejects(() => aindaCobra({ supabase, stripe: nunca.fabrica, tenantId: LOJA }), /Falha ao ler a assinatura da loja/);
});

test("cada leitura e escrita no banco filtra pela loja", async () => {
  responder = lojaComTudo();
  await encerrarLoja({ supabase, stripe: stripeFalso([]).fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada, tirarPlano, encerrarMontagem });

  const [org, espelho, agendamentos, envios, plano] = pedidos;
  assert.equal(pedidos.length, 5);

  assert.equal(org.metodo, "GET");
  assert.equal(org.tabela, "organizations");
  assert.deepEqual(filtros(org.url), { id: `eq.${LOJA}`, tenant_id: `eq.${LOJA}` });

  assert.equal(espelho.metodo, "GET");
  assert.equal(espelho.tabela, "subscriptions");
  assert.deepEqual(filtros(espelho.url), { tenant_id: `eq.${LOJA}` });

  // Pendente nunca virou fila; o que já está rodando não volta atrás.
  assert.equal(agendamentos.metodo, "DELETE");
  assert.equal(agendamentos.tabela, "schedules");
  assert.deepEqual(filtros(agendamentos.url), { tenant_id: `eq.${LOJA}`, status: "eq.pending" });

  // Só `queued`: `processing` já saiu para o WhatsApp.
  assert.equal(envios.metodo, "PATCH");
  assert.equal(envios.tabela, "engine_commands");
  assert.deepEqual(filtros(envios.url), { tenant_id: `eq.${LOJA}`, status: "eq.queued" });
  assert.deepEqual(envios.corpo, { status: "canceled" });

  // O plano que o admin deu à mão, e o grátis antigo, não têm assinatura no Stripe para o webhook cancelar.
  assert.equal(plano.metodo, "PATCH");
  assert.equal(plano.tabela, "subscriptions");
  assert.deepEqual(filtros(plano.url), { tenant_id: `eq.${LOJA}`, status: "neq.canceled" });
  assert.deepEqual(plano.corpo, { status: "canceled" });
});

test("o Stripe falha: devolve o erro e não mexe nos agendamentos nem na fila", async () => {
  responder = lojaComTudo();
  const stripe = stripeFalso([{ id: "sub_plano", status: "active" }], "Stripe fora do ar");

  const resultado = await encerrarLoja({ supabase, stripe: stripe.fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada, tirarPlano, encerrarMontagem });

  assert.match(String(resultado.error), /Stripe fora do ar/);
  // Quem chamou (apagar a conta) vai desistir; a loja fica inteira, como estava.
  assert.deepEqual(
    pedidos.map((p) => `${p.metodo} ${p.tabela}`),
    ["GET organizations", "GET subscriptions"],
  );
});

test("loja sem customer no Stripe: não chega a criar o cliente do Stripe e encerra o resto", async () => {
  responder = lojaComTudo(null);
  const stripe = stripeFalso([]);

  const resultado = await encerrarLoja({ supabase, stripe: stripe.fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada, tirarPlano, encerrarMontagem });

  assert.deepEqual(resultado, { error: null, assinaturas: 0, agendamentos: 2, envios: 3, planoDado: false, whatsappSaiu: true });
  // Dev sem STRIPE_SECRET_KEY: `getStripe()` lançaria e travaria quem nunca assinou.
  assert.equal(stripe.criacoes(), 0);
});

test("falha ao ler a loja, ou a assinatura dela, vira erro, sem chamar o Stripe nem gravar", async () => {
  for (const [n, tabela] of ["organizations", "subscriptions"].entries()) {
    pedidos.length = 0;
    responder = (p) => (p.tabela === tabela ? { status: 500 } : lojaComTudo()(p));
    const stripe = stripeFalso([{ id: "sub_plano", status: "active" }]);

    const resultado = await encerrarLoja({ supabase, stripe: stripe.fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada, tirarPlano, encerrarMontagem });

    assert.match(String(resultado.error), new RegExp(`Falha ao ler .*: falha em ${tabela}`));
    assert.equal(stripe.criacoes(), 0);
    assert.deepEqual(pedidos.map((p) => p.metodo), ["GET", "GET"].slice(0, n + 1));
  }
});

test("falha ao cancelar agendamentos, fila ou plano vira erro, nunca sucesso calado", async () => {
  for (const tabela of ["schedules", "engine_commands", "subscriptions"]) {
    responder = (p) => (p.tabela === tabela && p.metodo !== "GET" ? { status: 500 } : lojaComTudo()(p));
    const resultado = await encerrarLoja({ supabase, stripe: stripeFalso([]).fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada, tirarPlano, encerrarMontagem });
    assert.match(String(resultado.error), new RegExp(`falha em ${tabela}`), tabela);
  }
});

test("desliga a Jornada, a Meta e o WhatsApp no fim; se o Stripe falha, a loja fica inteira", async () => {
  responder = lojaComTudo();
  await encerrarLoja({ supabase, stripe: stripeFalso([]).fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada, tirarPlano, encerrarMontagem });
  assert.deepEqual(desligadas, [`jornada ${LOJA}`, `meta ${LOJA}`, `whatsapp ${LOJA}`, `montagem ${LOJA}`, `plano ${LOJA}`]);
  desligadas.length = 0;
  await encerrarLoja({ supabase, stripe: stripeFalso([{ id: "sub_1", status: "active" }], "fora").fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada, tirarPlano, encerrarMontagem });
  assert.deepEqual(desligadas, []);
});

test("agendamentos, fila ou plano falham: a Jornada continua ligada", async () => {
  for (const tabela of ["schedules", "engine_commands", "subscriptions"]) {
    responder = (p) => (p.tabela === tabela && p.metodo !== "GET" ? { status: 500 } : lojaComTudo()(p));
    await encerrarLoja({ supabase, stripe: stripeFalso([]).fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada, tirarPlano, encerrarMontagem });
    assert.deepEqual(desligadas, [], tabela);
  }
});

test("desligar a Jornada lança: o encerramento segue, a Meta e o WhatsApp também", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  responder = lojaComTudo();
  const resultado = await encerrarLoja({
    supabase,
    stripe: stripeFalso([]).fabrica,
    tenantId: LOJA,
    desligarMeta,
    encerrarWhatsapp,
    desligarJornada: async () => {
      throw new Error("banco fora");
    },
  });
  assert.deepEqual(resultado, { error: null, assinaturas: 0, agendamentos: 2, envios: 3, planoDado: false, whatsappSaiu: true });
  assert.deepEqual(desligadas, [`meta ${LOJA}`, `whatsapp ${LOJA}`]);
  assert.match(String(erros.mock.calls[0].arguments[0]), new RegExp(LOJA));
});
