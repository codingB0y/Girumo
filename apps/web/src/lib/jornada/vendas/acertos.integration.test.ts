import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { executarCron } from "@/app/api/cron/bling/executar";
import type { ClienteBling } from "@/lib/bling/cliente";
import { limparJornada } from "@/lib/stores/jornada-fontes";
import { gravarVenda } from "@/lib/stores/jornada-vendas";
import { esquecer, identificar, origemParaCadastro } from "@/lib/stores/jornada-visitas";
import { ultimoCadastroDaPessoa } from "@/lib/stores/site-captures";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { lerDetalhes } from "./detalhe";
import { reprocessar } from "./reprocessar";

/**
 * Os acertos do V2d com o banco de verdade, em lojas descartáveis criadas aqui e apagadas no fim. O Bling é de mentira; o
 * relógio do cron também. As regras de cada função estão em `infra/tests/jornada-acertos-check.sql`.
 */

const LIGADO = Boolean(process.env.E2E_TENANT_ID);
const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const RUN = randomUUID().slice(0, 8);
const DIA = 24 * 3_600_000;
const HA_DIAS = (n: number) => new Date(Date.now() - n * DIA).toISOString();
const criadas: string[] = [];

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
async function lojas(n: number): Promise<string[]> {
  const ids = Array.from({ length: n }, () => randomUUID());
  await certo(db().from("organizations").insert(ids.map((id) => ({ id, tenant_id: id, name: "Loja Exemplo", slug: `jornada-acertos-${RUN}-${id.slice(0, 8)}` }))));
  criadas.push(...ids);
  await certo(db().from("tenant_settings").upsert(ids.map((id) => ({ tenant_id: id, journey_enabled: true })), { onConflict: "tenant_id" }));
  await certo(db().from("bling_connections").insert(ids.map((id) => ({ tenant_id: id, status: "ativa" }))));
  return ids;
}

let loja = "";
before(async () => {
  if (!pular()) [loja] = await lojas(1);
});
after(async () => {
  for (const id of criadas) await db().from("organizations").delete().eq("id", id);
});

const chaves = async (t = loja) =>
  ((await certo(db().from("journey_keys").select("value").eq("tenant_id", t).eq("kind", "telefone").order("value"))) as { value: string }[]).map((k) => k.value);
const cadastrar = (evento: string, whatsapp: string, muda: Record<string, unknown> = {}) =>
  certo(db().from("site_captures").insert({ tenant_id: loja, event_id: evento, whatsapp, utm_source: "ig", utm_campaign: "verao", created_at: HA_DIAS(10), ...muda }));
const refazer = async () => {
  // Uma volta nova, e não a continuação da que terminou.
  await certo(db().from("journey_sources").delete().eq("tenant_id", loja).eq("source", "reprocessar"));
  const r = await reprocessar(loja, 90, { agora: () => Date.now(), acabou: () => false });
  assert.ok("terminou" in r && r.terminou);
  return r;
};

test("esquecer e reprocessar: ninguém volta, com um ou dois telefones, com ou sem compra", { skip: pular() }, async () => {
  // Ana: um telefone, sem compra. Bia: dois, sem compra. Cida: dois, com compra pelo segundo. Dora fica.
  await cadastrar("ana", "+5511900000011");
  await cadastrar("bia-1", "+5511900000021");
  await cadastrar("bia-2", "+5511900000022");
  await cadastrar("cida-1", "+5511900000031");
  await cadastrar("cida-2", "+5511900000032");
  await cadastrar("dora", "+5511900000041");
  assert.equal((await refazer()).visitas, 6);
  const pessoa = async (...telefones: string[]) => {
    const id = await identificar(loja, { visitante: null, visita: null, chaves: telefones.map((valor) => ({ tipo: "telefone", valor })), via: "bling", leadId: null, quando: new Date() });
    assert.ok(id);
    return id;
  };
  const ana = await pessoa("1100000011");
  const bia = await pessoa("1100000021", "1100000022");
  const cida = await pessoa("1100000031", "1100000032");
  await gravarVenda(loja, { fonte: { blingOrderId: 900 }, situacao: "paga", em: new Date(HA_DIAS(5)), valor: 100, telefone: "+5511900000032", pessoaId: cida });
  assert.equal((await chaves()).length, 6);

  for (const p of [ana, bia, cida]) assert.equal(await esquecer(loja, p), true);
  assert.deepEqual(await chaves(), ["1100000041"]);
  const r = await refazer();
  assert.deepEqual([r.visitas, r.puladas], [1, 5]);
  assert.deepEqual(await chaves(), ["1100000041"], "reprocessar trouxe de volta quem pediu para ser esquecida");
  const [venda] = (await certo(db().from("journey_sales").select("person_id, phone_key, value").eq("tenant_id", loja).eq("bling_order_id", 900))) as Record<string, unknown>[];
  assert.deepEqual([venda.person_id, venda.phone_key, Number(venda.value)], [null, null, 100]);
  const guardados = (await certo(db().from("site_captures").select("event_id, whatsapp, forgotten_at").eq("tenant_id", loja).order("event_id"))) as { event_id: string; whatsapp: string; forgotten_at: string | null }[];
  assert.equal(guardados.length, 6, "marcar, sem apagar");
  assert.deepEqual(guardados.filter((c) => !c.forgotten_at).map((c) => c.event_id), ["dora"]);

  // O cadastro marcado não passa campanha nem cookie adiante, nem para o próximo cadastro nem para a venda do Bling.
  const herda = async (whatsapp: string, phoneKey: string) => [
    (await origemParaCadastro(loja, "", { whatsapp }))?.utm.campaign ?? null,
    (await ultimoCadastroDaPessoa(loja, { phoneKey, emailHashes: [] }, new Date()))?.utmCampaign ?? null,
  ];
  assert.deepEqual(await herda("+5511900000011", "1100000011"), [null, null]);
  assert.deepEqual(await herda("+5511900000041", "1100000041"), ["verao", "verao"]);

  // Voltou por vontade própria depois: é cadastro novo.
  await cadastrar("ana-de-novo", "+5511900000011", { created_at: HA_DIAS(0) });
  assert.equal((await refazer()).visitas, 2);
  assert.deepEqual(await chaves(), ["1100000011", "1100000041"]);
});

/** O Bling de mentira: o detalhe de cada pedido, e o relógio que anda a cada leitura. */
function blingFalso(detalhe: (pedido: number) => Record<string, unknown>, lido: () => void = () => {}): ClienteBling {
  return {
    async get(caminho: string) {
      lido();
      const id = Number(caminho.split("/").at(-1));
      return { data: { id, itens: [{ descricao: "Do Bling", quantidade: 1, valor: 10 }], ...detalhe(id) } };
    },
  };
}
const vendaDe = async (t: string, pedido: number) =>
  ((await certo(db().from("journey_sales").select("items, items_source, store_number, yampi_order_id, detail_pending").eq("tenant_id", t).eq("bling_order_id", pedido))) as {
    items: { nome: string }[] | null; items_source: string | null; store_number: string | null; yampi_order_id: string | null; detail_pending: boolean;
  }[])[0];
/** Um pedido do Bling à espera do detalhe. O valor diferente em cada um é o que deixa cada par sozinho. */
const doBling = (t: string, n: number) =>
  gravarVenda(t, { fonte: { blingOrderId: n }, situacao: "paga", em: new Date(HA_DIAS(2)), valor: n, telefone: "+5511900000051", detalhePendente: true });
const daYampi = (t: string, n: number, id = `y${n}`, situacao: "paga" | "cancelada" = "paga", minuto = 0) =>
  gravarVenda(t, {
    fonte: { yampiOrderId: id, numero: id.replace("y", ""), em: new Date(Date.parse(HA_DIAS(1)) + minuto * 60_000) }, situacao, em: new Date(HA_DIAS(2)), valor: n, telefone: "+5511900000051",
    itens: [{ nome: "Da Yampi", sku: null, quantidade: 1, preco: 10 }],
  });
const ler = (t: string, cliente: ClienteBling) => lerDetalhes(t, cliente, { agora: () => Date.now(), prazo: Date.now() + 60_000 });

test("a venda que perde o par antes de o número da loja existir fica com os itens lidos", { skip: pular() }, async () => {
  await doBling(loja, 100);
  await daYampi(loja, 100);
  await ler(loja, blingFalso(() => ({})));
  assert.deepEqual([(await vendaDe(loja, 100)).items?.[0].nome, (await vendaDe(loja, 100)).items_source], ["Do Bling", "bling"]);
  await daYampi(loja, 100, "y100", "cancelada", 1);
  await daYampi(loja, 100, "y777", "paga", 2);
  const v = await vendaDe(loja, 100);
  assert.deepEqual([v.yampi_order_id, v.store_number, v.detail_pending], ["y777", null, false]);
  assert.deepEqual([v.items?.[0].nome, v.items_source], ["Do Bling", "bling"]);
});

test("a loja com um par errado volta a gravar o número sozinha", { skip: pular() }, async () => {
  const [t] = await lojas(1);
  const cliente = blingFalso((id) => ({ loja: { id: 7 }, numeroLoja: id === 201 ? "outro" : String(id) }));
  const par = async (n: number) => { await doBling(t, n); await daYampi(t, n); };
  await par(201);
  await ler(t, cliente);
  for (let n = 210; n < 229; n += 1) await par(n);
  await ler(t, cliente);
  assert.equal((await vendaDe(t, 228)).store_number, null, "dezenove ainda não bastam");
  await par(230);
  await ler(t, cliente);
  await doBling(t, 231);
  await ler(t, cliente);
  assert.deepEqual([(await vendaDe(t, 201)).store_number, (await vendaDe(t, 230)).store_number, (await vendaDe(t, 231)).store_number], [null, "230", "231"]);
});

test("20 lojas com a fila cheia: o detalhe anda em todas na mesma execução", { skip: pular() }, async () => {
  const ids = await lojas(20);
  await certo(db().from("journey_sales").insert(ids.flatMap((t) => Array.from({ length: 30 }, (_, i) => ({
    tenant_id: t, bling_order_id: 300 + i, status: "paga", sold_at: HA_DIAS(2), value: 10 + i, detail_pending: true,
  })))));
  let relogio = Date.now();
  const cliente = blingFalso(() => ({}), () => { relogio += 900; });
  const resumo = await executarCron({
    agora: () => relogio,
    listar: async () => ids.map((tenantId) => ({ tenantId, historicoPendente: false })),
    // O motor de verdade tem os testes dele (`sincronizar-detalhe.test.ts`): aqui, 3 s de trabalho e o último passo.
    sincronizar: async (tenantId, _gatilho, _orcamento, _vida, detalhesMs) => {
      relogio += 3_000;
      if (detalhesMs > 0) await lerDetalhes(tenantId, cliente, { agora: () => relogio, prazo: relogio + detalhesMs });
      return { tenantId, trava: true, processados: 0, falhas: 0, varredura: 0, historico: 0 };
    },
    listarSemAlerta: async () => [],
    avisarReconectar: async () => {},
  });
  assert.deepEqual([resumo.lojas, resumo.adiadas], [20, 0]);
  for (const t of ids) {
    const { count, error } = await db().from("journey_sales").select("id", { count: "exact", head: true }).eq("tenant_id", t).is("detail_pending", false);
    assert.equal(error, null);
    assert.ok((count ?? 0) > 0, `loja ${ids.indexOf(t) + 1} não andou`);
  }
});

test("termo e clique do Google vencidos saem na faxina, e os novos ficam", { skip: pular() }, async () => {
  const dia = (n: number) => HA_DIAS(n).slice(0, 10);
  await certo(db().from("search_terms_daily").insert([402, 398, 1].map((n) => ({ tenant_id: loja, day: dia(n), campaign_id: "c", adset_id: "a", term: `termo ${n}` }))));
  await certo(db().from("google_click_keywords").insert([402, 398, 1].map((n) => ({ tenant_id: loja, day: dia(n), gclid: `g${n}` }))));
  const r = await limparJornada(90, 400, 5000);
  assert.ok(r.termos >= 1 && r.cliques >= 1, JSON.stringify(r));
  const ficaram = async (tabela: string, coluna: string) =>
    ((await certo(db().from(tabela).select(coluna).eq("tenant_id", loja).order("day"))) as unknown as Record<string, string>[]).map((l) => l[coluna]);
  assert.deepEqual([await ficaram("search_terms_daily", "term"), await ficaram("google_click_keywords", "gclid")], [["termo 398", "termo 1"], ["g398", "g1"]]);
});
