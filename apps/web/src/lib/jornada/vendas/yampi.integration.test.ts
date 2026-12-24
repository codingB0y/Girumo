import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";

import { novaChave } from "@/lib/jornada/codigo";
import { abrirFonte, avancarFonte, fecharFonte } from "@/lib/stores/jornada-fontes";
import { esquecer, gravarPacote } from "@/lib/stores/jornada-visitas";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { executarRodada, TAREFAS, type ResumoDaRodada } from "./rodada";

/**
 * A tarefa `yampi` contra o Supabase de DEV, com as funções do banco de verdade, em três lojas descartáveis: duas com
 * Bling, o mesmo telefone e o mesmo código no link, e uma sem Bling. O que mais importa: nenhuma venda em dobro.
 */

const LIGADO = Boolean(process.env.E2E_TENANT_ID);
const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const RUN = randomUUID().slice(0, 8);
const HORA = 3_600_000;
/** Meio-dia de Brasília: nenhum pedido daqui vira de dia. */
const DIA0 = new Date(new Date(Date.now() - 5 * 24 * HORA).toISOString().slice(0, 10) + "T15:00:00Z").getTime();
const FIXTURE = JSON.parse(readFileSync(new URL("../../yampi/__fixtures__/aviso-order-created.json", import.meta.url), "utf8")).resource as Record<string, unknown>;
const CARRINHO = JSON.parse(readFileSync(new URL("../../yampi/__fixtures__/aviso-cart-reminder.json", import.meta.url), "utf8")).resource as Record<string, unknown>;
const TELEFONE = "11999990002";

let [a, b, semBling] = ["", "", ""];
const conexoes = new Map<string, string>();

function pular(): boolean {
  if (LIGADO && !EM_PRODUCAO) return false;
  console.log(EM_PRODUCAO ? "SUPABASE_URL é de produção — teste de integração pulado" : "E2E_TENANT_ID ausente — teste de integração pulado");
  return true;
}

const db = () => getSupabaseAdmin();
async function certo<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}
const chave = () => novaChave((n) => crypto.getRandomValues(new Uint8Array(n)));
const meta = (m: Record<string, unknown>) => ({ data: Object.entries(m).map(([key, value]) => ({ key, value })) });
/** Como a Yampi manda: hora de Brasília, sem fuso no texto. */
const hora = (minutos: number) => ({ date: new Date(DIA0 - 3 * HORA + minutos * 60_000).toISOString().slice(0, 19).replace("T", " ") + ".000000", timezone_type: 3, timezone: "America/Sao_Paulo" });

type Venda = {
  id: string; order_id: string | null; bling_order_id: number | null; yampi_order_id: string | null; person_id: string | null; status: string;
  value: number | string; visitor_id: string | null; visitor_via: string | null; paid_at: string | null; items: unknown[] | null; forgotten_at: string | null;
};
const vendas = (loja: string) => certo(db().from("journey_sales").select("*").eq("tenant_id", loja).order("id").limit(200)) as Promise<Venda[]>;
const daYampi = async (loja: string, id: number) => (await vendas(loja)).filter((v) => v.yampi_order_id === String(id));

let segundo = 0;
async function avisar(loja: string, evento: string, resource: Record<string, unknown>): Promise<void> {
  segundo += 1;
  await certo(db().from("yampi_events").insert({
    tenant_id: loja, connection_id: conexoes.get(loja), event: evento, resource_id: String(resource.id), dedupe_key: `${RUN}:${segundo}`, payload: { event: evento, resource },
    processed_at: new Date().toISOString(), received_at: new Date(Date.now() - HORA + segundo * 1000).toISOString(),
  }));
}
/** `mudou` em minutos depois de criado. */
const pedido = (id: number, alias: string, mudou: number, muda: Record<string, unknown> = {}) => ({
  ...FIXTURE, id, number: 9_000_000 + id, cart_token: `cesta-${id}`, value_total: 100, created_at: hora(0), updated_at: hora(mudou), status: { data: { alias } },
  statuses: { data: [{ alias: "waiting_payment", created_at: hora(0) }, ...(mudou >= 10 ? [{ alias: "paid", created_at: hora(10) }] : [])] }, metadata: { data: [] }, ...muda,
});
async function noBling(loja: string, id: number, valor = 100, contato = 1): Promise<string> {
  const [o] = (await certo(db().from("orders").insert({ tenant_id: loja, phone: TELEFONE, value: valor, source: "bling", created_at: new Date(DIA0).toISOString() }).select("id"))) as { id: string }[];
  segundo += 1;
  await certo(db().from("bling_orders").insert({
    tenant_id: loja, bling_order_id: id, order_date: new Date(DIA0).toISOString().slice(0, 10), total: valor, situacao_id: 9, kind: "venda", pending: false, bling_contact_id: contato,
    order_id: o.id, first_seen_at: new Date(DIA0).toISOString(), sale_at: new Date(DIA0).toISOString(), updated_at: new Date(Date.now() - HORA + segundo * 1000).toISOString(),
  }));
  return o.id;
}
const rodada = (lojas: string[], fontes = ["bling", "yampi", "vendas", "credito"]): Promise<ResumoDaRodada> =>
  executarRodada({
    agora: () => Date.now(), lojas: async () => lojas, abrir: (t, f) => abrirFonte(t, f), avancar: avancarFonte, fechar: (f, fim) => fecharFonte(f, fim), limpar: async () => ({}),
  }, fontes.map((f) => TAREFAS.find((t) => t.fonte === f)!), null);

before(async () => {
  if (pular()) return;
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  await certo(db().from("organizations").insert(ids.map((id, i) => ({ id, tenant_id: id, name: "Loja Exemplo", slug: `jornada-yampi-${RUN}-${i}` }))));
  [a, b, semBling] = ids;
  await certo(db().from("tenant_settings").upsert(ids.map((tenant_id) => ({ tenant_id, journey_enabled: true })), { onConflict: "tenant_id" }));
  for (const tenant_id of ids) {
    const id = randomUUID();
    // Desconectada não precisa de credencial, e o que já chegou continua valendo.
    await certo(db().from("yampi_connections").insert({ id, tenant_id, status: "desconectada", alias: `loja-exemplo-${RUN}-${id.slice(0, 4)}` }));
    conexoes.set(tenant_id, id);
  }
  for (const tenant_id of [a, b]) {
    await certo(db().from("bling_connections").insert({ tenant_id, status: "ativa" }));
    await certo(db().from("bling_contacts").insert({ tenant_id, bling_contact_id: 1, phone: `55${TELEFONE}` }));
  }
});
after(async () => {
  for (const id of [a, b, semBling]) if (id) await db().from("organizations").delete().eq("id", id);
});

test("Yampi antes, Bling antes ou os dois juntos: uma linha, com a situação e o id dos dois", { skip: pular() }, async () => {
  for (const [i, ordem] of [["yampi", "bling"], ["bling", "yampi"], ["juntos"]].entries()) {
    const [id, valor] = [101 + i, 100 + i];
    const order = await noBling(a, id, valor);
    await avisar(a, "order.paid", pedido(id, "paid", 10, { value_total: valor }));
    const rodadas = ordem[0] === "juntos" ? await Promise.all([rodada([a], ["yampi"]), rodada([a], ["bling"])]) : [await rodada([a], [ordem[0]]), await rodada([a], [ordem[1]])];
    assert.ok(rodadas.every((r) => r.erros === 0));
    const linhas = (await vendas(a)).filter((v) => Number(v.value) === valor);
    assert.deepEqual(linhas.map((v) => [v.yampi_order_id, v.bling_order_id, v.order_id, v.status]), [[String(id), id, order, "paga"]], ordem.join(" → "));
  }
});

test("dois pedidos de verdade, iguais, no mesmo dia: dois pares, em qualquer ordem", { skip: pular() }, async () => {
  for (const [i, ordem] of [["yampi", "bling"], ["bling", "yampi"]].entries()) {
    const valor = 200 + i;
    for (const n of [0, 1]) {
      await noBling(a, 210 + i * 10 + n, valor);
      await avisar(a, "order.paid", pedido(210 + i * 10 + n, "paid", 10, { value_total: valor }));
    }
    await rodada([a], ordem);
    const linhas = (await vendas(a)).filter((v) => Number(v.value) === valor);
    assert.equal(linhas.length, 2);
    assert.ok(linhas.every((v) => v.yampi_order_id && v.bling_order_id && v.order_id));
  }
});

test("criado, pago, separado, enviado e entregue, embaralhados e repetidos: a mesma linha", { skip: pular() }, async () => {
  const passos: [string, number][] = [["waiting_payment", 0], ["paid", 10], ["handling_products", 20], ["on_carriage", 30], ["delivered", 40]];
  const fotos: unknown[] = [];
  for (const [n, ordem] of [[0, 1, 2, 3, 4], [4, 2, 0, 3, 1], [3, 3, 1, 4, 0, 2, 4], [1, 4, 3, 2, 0]].entries()) {
    const id = 300 + n;
    for (const i of ordem) await avisar(a, "order.status.updated", pedido(id, ...passos[i], { value_total: 300 + n, metadata: meta({ pagina: "kit-azul" }) }));
    assert.equal((await rodada([a], ["yampi"])).erros, 0);
    const linhas = await daYampi(a, id);
    assert.equal(linhas.length, 1);
    const [v] = linhas;
    fotos.push([v.status, v.paid_at, v.visitor_via, v.items?.length, v.person_id !== null]);
  }
  assert.ok(fotos.every((f) => JSON.stringify(f) === JSON.stringify(fotos[0])), JSON.stringify(fotos));
  await avisar(a, "order.status.updated", pedido(300, "cancelled", 50, { value_total: 300 }));
  await avisar(a, "order.status.updated", pedido(300, "paid", 10, { value_total: 300 }));
  await rodada([a], ["yampi"]);
  assert.equal((await daYampi(a, 300))[0].status, "cancelada", "reembolso cancela, e o aviso velho não desfaz");
});

test("o código do link liga a visita certa, e só na loja dele", { skip: pular() }, async () => {
  const [gj, antiga, visita] = [chave(), chave(), chave()];
  for (const loja of [a, b]) {
    for (const [visit_key, dias] of [[antiga, 3], [visita, 0]] as const) {
      await gravarPacote(loja, {
        visitor_key: gj, visit_key, at: new Date(DIA0 - dias * 24 * HORA - 60_000).toISOString(), device: "celular", consent: "sem_resposta", consent_version: null,
        origin: "etiqueta", surface: "site", city: null, region: null, events: [], pages: [],
        entry: {
          landing_host: "loja-exemplo.com.br", landing_path: "/kit", referrer_host: null, utm_source: "ig", utm_medium: "paid", utm_campaign: "natal", utm_term: null, utm_content: null,
          channel: "Instagram", kind: "pago", campaign: "natal", adset: null, ad: null, ad_id: null, keyword: null, fbclid: null, gclid: null, gbraid: null, wbraid: null, ttclid: null, fbc: null, fbp: null,
        },
      });
    }
  }
  await avisar(a, "cart.reminder", { ...CARRINHO, id: 400, token: "cesta-400", created_at: hora(0), updated_at: hora(1), metadata: meta({ gj, pagina: "kit" }) });
  await avisar(a, "order.paid", pedido(400, "paid", 10, { value_total: 400, metadata: meta({ gj, pagina: "kit" }) }));
  assert.equal((await rodada([a, b], ["yampi", "credito"])).erros, 0);
  type Visita = { visit_key: string; did: string[]; cart_at: string | null; person_id: string | null; origin: string; visitor_id: string };
  const ler = (loja: string) => certo(db().from("journey_visits").select("visit_key, did, cart_at, person_id, origin, visitor_id").eq("tenant_id", loja).in("visit_key", [antiga, visita]).order("started_at")) as Promise<Visita[]>;
  const [velha, nova] = await ler(a);
  assert.deepEqual([velha.did, nova.did], [[], ["sacola"]]);
  assert.ok(nova.cart_at && nova.person_id && velha.person_id === nova.person_id);
  const [v] = await daYampi(a, 400);
  assert.deepEqual([v.visitor_id, v.visitor_via, v.person_id], [nova.visitor_id, "yampi", nova.person_id]);
  const [credito] = (await certo(db().from("journey_sale_credits").select("via, certainty, campaign").eq("tenant_id", a).eq("sale_id", v.id).eq("model", "ultimo"))) as object[];
  assert.deepEqual(credito, { via: "visita", certainty: "confirmada", campaign: "natal" });
  assert.ok((await ler(b)).every((x) => x.person_id === null && x.did.length === 0), "a outra loja, com o mesmo código, intocada");
});

test("sem código: o carrinho e o pedido viram uma visita retroativa só, com a campanha", { skip: pular() }, async () => {
  const origem = { utm_source: "ig", utm_medium: "paid", utm_campaign: "verao", metadata: meta({ pagina: "kit-verde" }) };
  await avisar(b, "order.paid", pedido(500, "paid", 10, { value_total: 500, ...origem }));
  await avisar(b, "cart.reminder", { ...CARRINHO, id: 500, token: "cesta-500", created_at: hora(-5), updated_at: hora(-4), ...origem });
  await rodada([b], ["yampi", "credito"]);
  const visitas = (await certo(db().from("journey_visits").select("campaign, did, landing_host, person_id").eq("tenant_id", b).eq("origin", "retroativo"))) as Record<string, unknown>[];
  assert.equal(visitas.length, 1);
  assert.deepEqual([visitas[0].campaign, visitas[0].did, visitas[0].landing_host], ["verao", ["sacola"], null], "sem site autorizado, não se inventa endereço");
  const [v] = await daYampi(b, 500);
  assert.deepEqual([v.status, v.order_id, v.visitor_via, v.person_id], ["paga", null, "retroativo", visitas[0].person_id], "com Bling, paga e ainda fora de orders");
});

test("loja sem Bling: a venda lançada à mão é a mesma da Yampi", { skip: pular() }, async () => {
  for (const [i, ordem] of [["yampi", "vendas"], ["vendas", "yampi"]].entries()) {
    const valor = 600 + i;
    await avisar(semBling, "order.paid", pedido(600 + i, "paid", 10, { value_total: valor }));
    await certo(db().from("orders").insert({ tenant_id: semBling, phone: TELEFONE, value: valor, source: "manual", created_at: new Date(DIA0 + HORA).toISOString() }));
    await rodada([semBling], ordem);
    const linhas = (await vendas(semBling)).filter((v) => Number(v.value) === valor);
    assert.deepEqual(linhas.map((v) => [v.yampi_order_id, v.order_id !== null, v.status]), [[String(600 + i), true, "paga"]]);
  }
});

test("esquecida continua esquecida quando o pedido e o carrinho dela voltam", { skip: pular() }, async () => {
  const [antes] = await daYampi(b, 500);
  assert.equal(await esquecer(b, antes.person_id!), true);
  const origem = { metadata: meta({ pagina: "kit-verde" }) };
  await avisar(b, "order.status.updated", pedido(500, "delivered", 60, { value_total: 500, ...origem }));
  await avisar(b, "cart.reminder", { ...CARRINHO, id: 500, token: "cesta-500", created_at: hora(-5), updated_at: hora(90), ...origem });
  // O mesmo carrinho com o código do link, e um pedido velho da mesma cliente que só chegou agora.
  await avisar(b, "cart.reminder", { ...CARRINHO, id: 501, token: "cesta-501", created_at: hora(-9), updated_at: hora(95), metadata: meta({ gj: chave(), pagina: "kit-verde" }) });
  await avisar(b, "order.created", pedido(502, "paid", 10, { value_total: 502, ...origem }));
  assert.equal((await rodada([b], ["yampi"])).erros, 0);
  assert.equal((await daYampi(b, 502))[0].person_id, null);
  const [v] = await daYampi(b, 500);
  assert.deepEqual([v.id, v.person_id, v.visitor_id, v.status], [antes.id, null, null, "paga"]);
  assert.deepEqual(await certo(db().from("journey_keys").select("kind").eq("tenant_id", b)), []);
});

test("duas clientes com o mesmo telefone de enfeite continuam duas", { skip: pular() }, async () => {
  const cliente = (id: number) => ({ customer: { data: { id, email: `cliente${id}@example.com`, phone: { full_number: "11999999999" } } } });
  await avisar(semBling, "order.paid", pedido(801, "paid", 10, { value_total: 801, ...cliente(1801) }));
  await avisar(semBling, "order.paid", pedido(802, "paid", 10, { value_total: 802, ...cliente(1802) }));
  assert.equal((await rodada([semBling], ["yampi"])).erros, 0);
  const [[x], [y]] = [await daYampi(semBling, 801), await daYampi(semBling, 802)];
  assert.ok(x.person_id && y.person_id && x.person_id !== y.person_id);
});

test("situação desconhecida e aviso torto: aparecem em last_error, sem dado de pessoa, e a fila anda", { skip: pular() }, async () => {
  await avisar(a, "order.status.updated", { id: 1 });
  await avisar(a, "order.status.updated", pedido(700, "em_analise", 5, { value_total: 700 }));
  await rodada([a], ["yampi"]);
  assert.equal((await daYampi(a, 700))[0].status, "aberta");
  const [f] = (await certo(db().from("journey_sources").select("last_error, cursor").eq("tenant_id", a).eq("source", "yampi"))) as { last_error: string; cursor: string }[];
  assert.equal(f.last_error, "Situação de pedido da Yampi que a Girumo não conhece: em_analise. 1 aviso da Yampi não pôde ser lido.");
  const antes = await vendas(a);
  assert.equal((await rodada([a], ["yampi"])).feitas.yampi, 0);
  assert.deepEqual(await vendas(a), antes, "repetir a rodada não grava nada");
});

test("documento, endereço, IP, nome e e-mail não estão em nenhuma tabela da Jornada", { skip: pular() }, async () => {
  const cliente = (FIXTURE.customer as { data: Record<string, string> }).data;
  const endereco = (FIXTURE.shipping_address as { data: Record<string, string> }).data;
  const proibidos = [cliente.cpf, cliente.ip, cliente.name, cliente.first_name, cliente.email, cliente.token, String(FIXTURE.ip), endereco.street, endereco.zipcode, endereco.neighborhood, endereco.city, TELEFONE];
  for (const tabela of ["journey_sales", "journey_sale_credits", "journey_sources", "journey_visitors", "journey_visits", "journey_events", "journey_people", "journey_keys", "journey_pages"]) {
    for (const loja of [a, b, semBling]) {
      const tudo = JSON.stringify(await certo(db().from(tabela).select("*").eq("tenant_id", loja).limit(1000)));
      for (const p of proibidos) assert.ok(!tudo.includes(p), `dado de pessoa em ${tabela}`);
    }
  }
});
