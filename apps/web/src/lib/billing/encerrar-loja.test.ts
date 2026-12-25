import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";

import { aindaCobra, encerrarLoja } from "./encerrar-loja";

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

/** Loja com customer no Stripe, 2 agendamentos pendentes e 3 envios na fila. */
function lojaComTudo(customer: string | null = "cus_loja") {
  return (p: Pedido): Resposta => {
    if (p.tabela === "organizations") return { status: 200, corpo: { stripe_customer_id: customer } };
    if (p.tabela === "schedules") return { status: 200, corpo: [{ id: "ag-1" }, { id: "ag-2" }] };
    if (p.tabela === "engine_commands") return { status: 200, corpo: [{ id: "c-1" }, { id: "c-2" }, { id: "c-3" }] };
    if (p.tabela === "subscriptions") return { status: 200 };
    return { status: 404 };
  };
}

function stripeFalso(assinaturas: Array<{ id: string; status: Stripe.Subscription.Status }>, falha?: string, sessoes: string[] = []) {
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
            if (params.customer === "cus_loja" && params.status === "open") yield* sessoes.map((id) => ({ id }));
          })(),
        expire: async (id: string) => void passos.push(`fecha ${id}`),
      },
    },
    subscriptions: {
      list: (params: unknown) => {
        listagens.push(params);
        return (async function* () {
          yield* assinaturas;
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

  const resultado = await encerrarLoja({ supabase, stripe: stripe.fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada });

  assert.deepEqual(resultado, { error: null, assinaturas: 6, agendamentos: 2, envios: 3, whatsappSaiu: true });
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
  const stripe = stripeFalso([{ id: "sub_plano", status: "active" }], undefined, ["cs_1", "cs_2"]);
  await encerrarLoja({ supabase, stripe: stripe.fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada });
  assert.deepEqual(stripe.passos, ["fecha cs_1", "fecha cs_2", "cancela sub_plano"]);
});

test("aindaCobra lê o Stripe: só assinatura cancelada ou expirada não conta", async () => {
  responder = lojaComTudo();
  const cobra = (...status: Stripe.Subscription.Status[]) =>
    aindaCobra({ supabase, stripe: stripeFalso(status.map((s, n) => ({ id: `sub_${n}`, status: s }))).fabrica, tenantId: LOJA });
  assert.deepEqual([await cobra(), await cobra("canceled", "incomplete_expired")], [false, false]);
  for (const status of ["active", "trialing", "past_due", "unpaid", "incomplete", "paused"] as const) assert.equal(await cobra("canceled", status), true, status);
  assert.deepEqual(filtros(pedidos[0].url), { id: `eq.${LOJA}`, tenant_id: `eq.${LOJA}` });

  responder = lojaComTudo(null);
  const nunca = stripeFalso([{ id: "sub_de_outra", status: "active" }]);
  assert.deepEqual([await aindaCobra({ supabase, stripe: nunca.fabrica, tenantId: LOJA }), nunca.criacoes()], [false, 0]);

  // Sem saber, não diz que não: quem pergunta vai apagar a loja.
  responder = () => ({ status: 500 });
  await assert.rejects(() => aindaCobra({ supabase, stripe: nunca.fabrica, tenantId: LOJA }), /Falha ao ler a loja/);
});

test("cada leitura e escrita no banco filtra pela loja", async () => {
  responder = lojaComTudo();
  await encerrarLoja({ supabase, stripe: stripeFalso([]).fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada });

  const [org, agendamentos, envios, plano] = pedidos;
  assert.equal(pedidos.length, 4);

  assert.equal(org.metodo, "GET");
  assert.equal(org.tabela, "organizations");
  assert.deepEqual(filtros(org.url), { id: `eq.${LOJA}`, tenant_id: `eq.${LOJA}` });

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

  const resultado = await encerrarLoja({ supabase, stripe: stripe.fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada });

  assert.match(String(resultado.error), /Stripe fora do ar/);
  // Quem chamou (apagar a conta) vai desistir; a loja fica inteira, como estava.
  assert.deepEqual(
    pedidos.map((p) => p.tabela),
    ["organizations"],
  );
});

test("loja sem customer no Stripe: não chega a criar o cliente do Stripe e encerra o resto", async () => {
  responder = lojaComTudo(null);
  const stripe = stripeFalso([]);

  const resultado = await encerrarLoja({ supabase, stripe: stripe.fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada });

  assert.deepEqual(resultado, { error: null, assinaturas: 0, agendamentos: 2, envios: 3, whatsappSaiu: true });
  // Dev sem STRIPE_SECRET_KEY: `getStripe()` lançaria e travaria quem nunca assinou.
  assert.equal(stripe.criacoes(), 0);
});

test("falha ao ler a loja vira erro, sem chamar o Stripe", async () => {
  responder = (p) => (p.tabela === "organizations" ? { status: 500 } : lojaComTudo()(p));
  const stripe = stripeFalso([{ id: "sub_plano", status: "active" }]);

  const resultado = await encerrarLoja({ supabase, stripe: stripe.fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada });

  assert.notEqual(resultado.error, null);
  assert.equal(stripe.criacoes(), 0);
  assert.equal(pedidos.length, 1);
});

test("falha ao cancelar agendamentos, fila ou plano vira erro, nunca sucesso calado", async () => {
  for (const tabela of ["schedules", "engine_commands", "subscriptions"]) {
    responder = (p) => (p.tabela === tabela ? { status: 500 } : lojaComTudo()(p));
    const resultado = await encerrarLoja({ supabase, stripe: stripeFalso([]).fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada });
    assert.match(String(resultado.error), new RegExp(`falha em ${tabela}`), tabela);
  }
});

test("desliga a Jornada, a Meta e o WhatsApp no fim; se o Stripe falha, a loja fica inteira", async () => {
  responder = lojaComTudo();
  await encerrarLoja({ supabase, stripe: stripeFalso([]).fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada });
  assert.deepEqual(desligadas, [`jornada ${LOJA}`, `meta ${LOJA}`, `whatsapp ${LOJA}`]);
  desligadas.length = 0;
  await encerrarLoja({ supabase, stripe: stripeFalso([{ id: "sub_1", status: "active" }], "fora").fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada });
  assert.deepEqual(desligadas, []);
});

test("agendamentos, fila ou plano falham: a Jornada continua ligada", async () => {
  for (const tabela of ["schedules", "engine_commands", "subscriptions"]) {
    responder = (p) => (p.tabela === tabela ? { status: 500 } : lojaComTudo()(p));
    await encerrarLoja({ supabase, stripe: stripeFalso([]).fabrica, tenantId: LOJA, desligarMeta, encerrarWhatsapp, desligarJornada });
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
  assert.deepEqual(resultado, { error: null, assinaturas: 0, agendamentos: 2, envios: 3, whatsappSaiu: true });
  assert.deepEqual(desligadas, [`meta ${LOJA}`, `whatsapp ${LOJA}`]);
  assert.match(String(erros.mock.calls[0].arguments[0]), new RegExp(LOJA));
});
