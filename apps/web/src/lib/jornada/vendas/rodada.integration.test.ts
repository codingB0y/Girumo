import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { novaChave } from "@/lib/jornada/codigo";
import { rastrosDasVendas } from "@/lib/jornada/origem";
import { abrirFonte, avancarFonte, fecharFonte, lojasComJornada } from "@/lib/stores/jornada-fontes";
import { esquecer, gravarPacote, identificar } from "@/lib/stores/jornada-visitas";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { ORIGENS_DECLARADAS } from "@/lib/vendas/tipos";

import { executarRodada, TAREFAS, type ResumoDaRodada } from "./rodada";

/**
 * A rodada do cron contra o Supabase de DEV, em duas lojas descartáveis criadas aqui e apagadas no fim: as tarefas, as
 * stores e as funções do banco de verdade. Só a lista de lojas é trocada, para nenhuma outra loja ser tocada.
 */

const LIGADO = Boolean(process.env.E2E_TENANT_ID);
const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const RUN = randomUUID().slice(0, 8);
const DIA = 24 * 3_600_000;
const HA_DIAS = (n: number) => new Date(Date.now() - n * DIA).toISOString();
const TELEFONE = "+5511900000001";

let loja = "";
let outra = "";

function pular(): boolean {
  if (LIGADO && !EM_PRODUCAO) return false;
  console.log(EM_PRODUCAO ? "SUPABASE_URL é de produção — teste de integração pulado" : "E2E_TENANT_ID ausente — teste de integração pulado");
  return true;
}

const chave = () => novaChave((n) => crypto.getRandomValues(new Uint8Array(n)));
const db = () => getSupabaseAdmin();
async function certo<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}
type Venda = {
  id: string; order_id: string | null; bling_order_id: number | null; person_id: string | null; status: string; first_purchase: boolean | null; credited_at: string | null;
};
const vendas = (tenant: string) =>
  certo(db().from("journey_sales").select("id, order_id, bling_order_id, person_id, status, first_purchase, credited_at").eq("tenant_id", tenant).order("id").limit(100)) as Promise<Venda[]>;
const doBling = async (id: number) => (await vendas(loja)).filter((v) => v.bling_order_id === id);

async function lancar(tenant: string, valor: number, dias: number, telefone: string, source = "manual"): Promise<string> {
  const linhas = await certo(db().from("orders").insert({ tenant_id: tenant, phone: telefone, value: valor, source, created_at: HA_DIAS(dias) }).select("id"));
  return (linhas as { id: string }[])[0].id;
}
let segundo = 0;
/** Cada mudança do pedido ganha uma hora nova, já assentada (mais de 2 min atrás). */
async function pedido(id: number, muda: Record<string, unknown>): Promise<void> {
  segundo += 1;
  await certo(db().from("bling_orders").upsert({
    tenant_id: loja, bling_order_id: id, order_date: HA_DIAS(3).slice(0, 10), total: 100, situacao_id: 9, kind: "venda", pending: false,
    first_seen_at: HA_DIAS(3), sale_at: HA_DIAS(3), updated_at: new Date(Date.now() - 3_600_000 + segundo * 1000).toISOString(), ...muda,
  }, { onConflict: "tenant_id,bling_order_id" }));
}
/** Quem deixou este telefone abriu um link há 5 dias. */
async function visitou(
  telefone: string, link: { utm_source: string; utm_medium: string | null; utm_campaign: string | null; channel: string; kind: "pago" | "grupo" },
): Promise<void> {
  const [visitante, visita] = [chave(), chave()];
  await gravarPacote(loja, {
    visitor_key: visitante, visit_key: visita, at: HA_DIAS(5), device: "celular", consent: "sem_resposta", consent_version: null,
    origin: "servidor", surface: "link", city: null, region: null, events: [], pages: [],
    entry: {
      landing_host: "loja-exemplo.com.br", landing_path: "/", referrer_host: null, utm_term: null, utm_content: null, campaign: link.utm_campaign,
      adset: null, ad: null, ad_id: null, keyword: null, fbclid: null, gclid: null, gbraid: null, wbraid: null, ttclid: null, fbc: null, fbp: null, ...link,
    },
  });
  await identificar(loja, { visitante, visita: null, chaves: [{ tipo: "telefone", valor: telefone }], via: "cadastro", leadId: null, quando: new Date(HA_DIAS(5)) });
}
const rodada = (fontes = ["bling", "vendas", "credito"]): Promise<ResumoDaRodada> =>
  executarRodada({
    agora: () => Date.now(), lojas: async () => [loja], abrir: (t, f) => abrirFonte(t, f), avancar: avancarFonte,
    fechar: (f, fim) => fecharFonte(f, fim), limpar: async () => ({}),
  }, fontes.map((f) => TAREFAS.find((t) => t.fonte === f)!), null);

before(async () => {
  if (pular()) return;
  const [a, b] = [randomUUID(), randomUUID()];
  await certo(db().from("organizations").insert([a, b].map((id, i) => ({ id, tenant_id: id, name: "Loja Exemplo", slug: `jornada-vendas-${RUN}-${i}` }))));
  [loja, outra] = [a, b];
  await certo(db().from("tenant_settings").upsert([{ tenant_id: a, journey_enabled: true }, { tenant_id: b, journey_enabled: false }], { onConflict: "tenant_id" }));
  await certo(db().from("bling_connections").insert({ tenant_id: a, status: "ativa" }));
  await certo(db().from("bling_contacts").insert([
    { tenant_id: a, bling_contact_id: 1, phone: "5511900000001" },
    { tenant_id: a, bling_contact_id: 2, phone: "5511900000001" },
    { tenant_id: a, bling_contact_id: 3, name: "Consumidor final" },
  ]));
});
after(async () => {
  for (const id of [loja, outra]) if (id) await db().from("organizations").delete().eq("id", id);
});

test("só a loja ligada entra na lista", { skip: pular() }, async () => {
  const lojas = await lojasComJornada();
  assert.ok(lojas.includes(loja) && !lojas.includes(outra));
});

test("Bling, venda à mão e crédito: uma linha por pedido, a mesma pessoa, e a outra loja intocada", { skip: pular() }, async () => {
  await visitou("1100000001", { utm_source: "ig", utm_medium: "paid", utm_campaign: "campanha", channel: "Instagram", kind: "pago" });

  const o1 = await lancar(loja, 100, 3, TELEFONE, "bling");
  const o2 = await lancar(loja, 80, 2, TELEFONE, "bling");
  const o3 = await lancar(loja, 30, 2, "", "bling");
  await lancar(loja, 55.5, 7, TELEFONE);
  await lancar(outra, 999, 1, TELEFONE);
  await pedido(101, { bling_contact_id: 1, order_id: o1 });
  await pedido(102, { bling_contact_id: 2, order_id: o2, total: 80 });
  await pedido(103, { bling_contact_id: 3, order_id: o3, total: 30 });
  await pedido(104, { bling_contact_id: 1, kind: "pedido", situacao_id: 6, sale_at: null, total: 10 });

  const r = await rodada();
  assert.deepEqual([r.erros, r.feitas.bling, r.feitas.vendas], [0, 4, 1]);
  const v = await vendas(loja);
  assert.equal(v.length, 5);
  assert.equal(new Set(v.filter((x) => x.bling_order_id !== 103).map((x) => x.person_id)).size, 1, "dois contatos com o mesmo telefone e a venda à mão: uma pessoa");
  assert.equal(v.find((x) => x.bling_order_id === 103)?.person_id, null);
  assert.equal(v.find((x) => x.bling_order_id === 104)?.status, "aberta");
  assert.ok(v.every((x) => x.credited_at !== null));
  assert.equal(v.filter((x) => x.first_purchase).length, 1);
  assert.equal(v.find((x) => x.first_purchase)?.bling_order_id, null, "a primeira é a lançada à mão, de 7 dias atrás");
  const creditos = await certo(db().from("journey_sale_credits").select("sale_id, model, via, kind, campaign").eq("tenant_id", loja).eq("model", "ultimo"));
  const de = new Map((creditos as { sale_id: string; via: string; campaign: string | null }[]).map((c) => [c.sale_id, c]));
  assert.deepEqual(de.get(v.find((x) => x.bling_order_id === 101)!.id)?.campaign, "campanha");
  assert.equal(de.get(v.find((x) => x.bling_order_id === 103)!.id)?.via, "nenhuma");
  assert.deepEqual(await vendas(outra), []);
});

test("repetir a rodada não grava nada de novo", { skip: pular() }, async () => {
  const antes = await vendas(loja);
  const r = await rodada();
  assert.deepEqual([r.erros, r.feitas.bling, r.feitas.vendas, r.feitas.credito], [0, 0, 0, 0]);
  assert.deepEqual(await vendas(loja), antes);
});

test("deixou de ser venda e voltou com outro id em orders: a mesma linha, com `vendas` antes ou depois de `bling`", { skip: pular() }, async () => {
  const [linha] = await doBling(101);
  for (const ordem of [["vendas", "bling"], ["bling", "vendas"]]) {
    await certo(db().from("orders").delete().eq("tenant_id", loja).eq("id", (await doBling(101))[0].order_id!));
    await pedido(101, { bling_contact_id: 1, kind: "pedido", situacao_id: 6, order_id: null });
    await rodada();
    const [aberta, ...sobra] = await doBling(101);
    assert.deepEqual([aberta.id, aberta.status, aberta.order_id, sobra.length], [linha.id, "aberta", null, 0]);
    const novo = await lancar(loja, 100, 3, TELEFONE, "bling");
    await pedido(101, { bling_contact_id: 1, order_id: novo });
    assert.equal((await rodada(ordem)).erros, 0);
    const [paga, ...mais] = await doBling(101);
    assert.deepEqual([paga.id, paga.status, paga.order_id, mais.length], [linha.id, "paga", novo, 0]);
  }
});

test("nova tentativa do Bling com o `kind` antigo não desfaz a venda que já está em orders", { skip: pular() }, async () => {
  const [antes] = await doBling(101);
  await pedido(101, { bling_contact_id: 1, kind: "pedido", situacao_id: 12, order_id: antes.order_id });
  await rodada();
  assert.deepEqual((await doBling(101)).map((v) => [v.id, v.status]), [[antes.id, "paga"]]);
});

test("vendido por dia igual ao de orders", { skip: pular() }, async () => {
  const total = async (tabela: string, coluna: string, soPagas: boolean) => {
    let q = db().from(tabela).select(`value, ${coluna}`).eq("tenant_id", loja);
    if (soPagas) q = q.eq("status", "paga").not("order_id", "is", null);
    const dias = new Map<string, number>();
    for (const l of (await certo(q)) as unknown as Record<string, string | number>[]) {
      const dia = new Date(Date.parse(String(l[coluna])) - 3 * 3_600_000).toISOString().slice(0, 10);
      dias.set(dia, (dias.get(dia) ?? 0) + Number(l.value));
    }
    return Object.fromEntries([...dias].sort());
  };
  assert.deepEqual(await total("journey_sales", "sold_at", true), await total("orders", "created_at", false));
});

test("esquecida não volta por pedido antigo do mesmo contato que chega depois", { skip: pular() }, async () => {
  await certo(db().from("bling_contacts").insert({ tenant_id: loja, bling_contact_id: 7, phone: "5511900000007" }));
  const ordem = await lancar(loja, 21, 4, "+5511900000007", "bling");
  await pedido(701, { bling_contact_id: 7, order_id: ordem, total: 21 });
  await rodada();
  const pessoa = (await doBling(701))[0].person_id!;
  assert.equal(await esquecer(loja, pessoa), true);
  const antiga = await lancar(loja, 22, 30, "+5511900000007", "bling");
  await pedido(702, { bling_contact_id: 7, order_id: antiga, total: 22 });
  assert.equal((await rodada()).erros, 0);
  const [v] = await doBling(702);
  assert.deepEqual([v.status, v.person_id], ["paga", null]);
  assert.deepEqual(await certo(db().from("journey_keys").select("kind").eq("tenant_id", loja).in("value", ["1100000007", "7"])), []);
});

test("pedido que passa de uma cliente para o balcão deixa de ser dela", { skip: pular() }, async () => {
  const ordem = await lancar(loja, 33, 2, TELEFONE, "bling");
  await pedido(801, { bling_contact_id: 1, order_id: ordem, total: 33 });
  await rodada();
  assert.ok((await doBling(801))[0].person_id);
  await pedido(801, { bling_contact_id: 3, order_id: ordem, total: 33 });
  assert.equal((await rodada()).erros, 0);
  const [v] = await doBling(801);
  assert.deepEqual([v.status, v.person_id, v.credited_at !== null], ["paga", null, true]);
});

test("quem já estava no grupo quando comprou: o crédito é do grupo, e a venda antiga entra na volta da regra nova", { skip: pular() }, async () => {
  const credito = async (id: number) => {
    const [v] = await doBling(id);
    const [c] = (await certo(db().from("journey_sale_credits").select("via, kind, channel, certainty").eq("tenant_id", loja).eq("sale_id", v.id).eq("model", "ultimo"))) as Record<string, string>[];
    return Object.values(c);
  };
  await certo(db().from("bling_contacts").insert([8, 9].map((n) => ({ tenant_id: loja, bling_contact_id: n, phone: `551190000000${n}` }))));
  await pedido(901, { bling_contact_id: 8, order_id: await lancar(loja, 41, 20, "+5511900000008", "bling"), total: 41, sale_at: HA_DIAS(20) });
  assert.equal((await rodada()).erros, 0);
  assert.deepEqual(await credito(901), ["nenhuma", null, null, "nenhuma"]);

  // A lista do grupo chega depois. A pessoa 9 só apareceu nela depois de comprar.
  const grupo = `v5-${RUN}@g.us`;
  await certo(db().from("groups").insert({ tenant_id: loja, whatsapp_group_id: grupo, name: "Grupo Exemplo", is_admin: true }));
  await certo(db().from("group_participants").insert([
    { tenant_id: loja, whatsapp_group_id: grupo, participant_lid: "lid-8", phone: "5511900000008@s.whatsapp.net", first_seen_at: HA_DIAS(30) },
    { tenant_id: loja, whatsapp_group_id: grupo, participant_lid: "lid-9", phone: "5511900000009@s.whatsapp.net", first_seen_at: HA_DIAS(1) },
  ]));
  await pedido(902, { bling_contact_id: 8, order_id: await lancar(loja, 42, 2, "+5511900000008", "bling"), total: 42 });
  await pedido(903, { bling_contact_id: 9, order_id: await lancar(loja, 43, 2, "+5511900000009", "bling"), total: 43 });
  assert.equal((await rodada()).erros, 0);
  // A venda nova refaz as outras da mesma pessoa.
  assert.deepEqual(await credito(901), ["grupo", "grupo", "WhatsApp", "telefone"]);
  assert.deepEqual(await credito(902), ["recompra", "grupo", "WhatsApp", "telefone"]);
  assert.deepEqual(await credito(903), ["nenhuma", null, null, "nenhuma"]);

  // Sem venda nova: o que já tinha crédito só muda na volta que a regra nova faz por todas.
  await certo(db().from("group_participants").update({ first_seen_at: HA_DIAS(30) }).eq("tenant_id", loja).eq("participant_lid", "lid-9"));
  await rodada();
  assert.deepEqual(await credito(903), ["nenhuma", null, null, "nenhuma"]);
  const [fonte] = (await certo(db().from("journey_sources").select("state").eq("tenant_id", loja).eq("source", "credito"))) as { state: Record<string, unknown> }[];
  await certo(db().from("journey_sources").update({ state: { ...fonte.state, regra: 1 } }).eq("tenant_id", loja).eq("source", "credito"));
  assert.equal((await rodada()).feitas.credito, 1);
  assert.deepEqual(await credito(903), ["grupo", "grupo", "WhatsApp", "telefone"]);
  assert.equal((await rodada()).feitas.credito, 0);
});

test("a frase da venda: de um grupo pela lista de membros ou pela marca do link; sem a marca, só do WhatsApp", { skip: pular() }, async () => {
  const doWhatsApp = { utm_medium: null, utm_campaign: null, channel: "WhatsApp", kind: "grupo" } as const;
  for (const [n, utm_source] of [[21, "grupo-ofertas"], [22, "wa"]] as const) {
    await certo(db().from("bling_contacts").insert({ tenant_id: loja, bling_contact_id: n, phone: `5511000000${n}` }));
    await visitou(`11000000${n}`, { ...doWhatsApp, utm_source });
    await pedido(900 + n, { bling_contact_id: n, order_id: await lancar(loja, n, 2, `+5511000000${n}`, "bling"), total: n });
  }
  assert.equal((await rodada()).erros, 0);
  const pedidos = await Promise.all([901, 902, 921, 922].map(async (id) => (await doBling(id))[0].order_id!));
  const rastros = await rastrosDasVendas(loja, pedidos.map((id) => ({ id, podeMarcar: false })));
  assert.deepEqual(pedidos.map((id) => rastros.get(id)?.texto), [
    "Veio de um grupo do WhatsApp", "Recompra: veio de um grupo do WhatsApp", "Veio de um grupo do WhatsApp", "Veio do WhatsApp",
  ]);
});

test("o que a cliente contou: toda resposta cabe no banco e vira crédito, e quem já era cliente não faz primeira compra", { skip: pular() }, async () => {
  const telefone = "+5511900000010";
  await certo(db().from("bling_contacts").insert({ tenant_id: loja, bling_contact_id: 10, phone: telefone.slice(1) }));
  await pedido(911, { bling_contact_id: 10, order_id: await lancar(loja, 51, 4, telefone, "bling"), total: 51, sale_at: HA_DIAS(4) });
  await pedido(912, { bling_contact_id: 10, order_id: await lancar(loja, 52, 2, telefone, "bling"), total: 52 });
  assert.equal((await rodada()).erros, 0);
  const ler = async (id: number) => {
    const [v] = await doBling(id);
    const [c] = (await certo(db().from("journey_sale_credits").select("via, channel").eq("tenant_id", loja).eq("sale_id", v.id).eq("model", "ultimo"))) as { via: string; channel: string | null }[];
    return [v.first_purchase, c.via, c.channel !== null];
  };
  assert.deepEqual([await ler(911), await ler(912)], [[true, "nenhuma", false], [false, "nenhuma", false]]);

  const [{ id }] = await doBling(911);
  for (const resposta of ORIGENS_DECLARADAS) {
    await certo(db().from("journey_sales").update({ declared: resposta, credited_at: null }).eq("tenant_id", loja).eq("id", id));
    assert.equal((await rodada()).erros, 0);
    assert.deepEqual([await ler(911), await ler(912)], [[resposta !== "ja_era_cliente", "declarada", true], [false, "recompra", true]], resposta);
  }
});

test("duas rodadas ao mesmo tempo não dobram nada; conexão caída fica anotada", { skip: pular() }, async () => {
  await certo(db().from("bling_connections").update({ status: "reconectar" }).eq("tenant_id", loja));
  const novo = await lancar(loja, 12, 1, TELEFONE, "bling");
  await pedido(105, { bling_contact_id: 1, order_id: novo, total: 12 });
  const [a, b] = await Promise.all([rodada(), rodada()]);
  assert.equal(a.erros + b.erros, 0);
  assert.equal((await doBling(105)).length, 1);
  await rodada();
  const [fonte] = (await certo(db().from("journey_sources").select("last_error, last_ok_at, cursor").eq("tenant_id", loja).eq("source", "bling"))) as {
    last_error: string; last_ok_at: string | null; cursor: string;
  }[];
  assert.equal(fonte.last_error, "O Bling precisa ser conectado de novo.");
  assert.ok(fonte.last_ok_at);
  assert.match(fonte.cursor, /\|105$/);
});
