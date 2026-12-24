import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { avisarPrejuizos, corpoAberto } from "./jornada-prejuizo";

/**
 * Os avisos de prejuízo contra o banco de verdade, em duas lojas criadas aqui e apagadas no fim: o que só o PostgREST
 * prova (o embed dos créditos, ordem e intervalo sobre `journey_spend`, a contagem por cabeçalho, o filtro do sino) e o
 * custo por loja, em consultas e em tempo. As regras estão em `jornada-prejuizo.test.ts`.
 *
 * Loja A: sem anúncio. Loja B: 50 anúncios com 90 dias de gasto e 3 visitas por anúncio por dia. Dados inventados.
 */

const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const PULAR = EM_PRODUCAO || !process.env.E2E_TENANT_ID;
const RUN = randomUUID().slice(0, 8);
const ANUNCIOS = 50;
const CONJUNTO = "120210000000000021";
const AGORA = new Date("2026-12-24T12:00:00Z");
const D = 86_400_000;
/** Meio-dia de São Paulo, `n` dias antes de 24/12. */
const dia = (n: number) => new Date(Date.parse("2026-12-24T15:00:00Z") - n * D).toISOString();

const id = { semAnuncio: randomUUID(), comAnuncio: randomUUID() };
let chaves = 0;
const chave = () => String(++chaves).padStart(26, "0");

async function inserir(tabela: string, linhas: Record<string, unknown>[]): Promise<void> {
  for (let i = 0; i < linhas.length; i += 1000) {
    const { error } = await getSupabaseAdmin().from(tabela).insert(linhas.slice(i, i + 1000));
    if (error) throw new Error(`${tabela}: ${error.message}`);
  }
}

before(async () => {
  if (PULAR) return;
  const lojas = [id.semAnuncio, id.comAnuncio];
  await inserir("organizations", lojas.map((loja, i) => ({ id: loja, name: `prejuizo ${RUN}`, slug: `jornada-x2-${i}-${RUN}` })));
  await inserir("journey_sites", lojas.map((tenant_id, i) => ({ tenant_id, site_key: `gs_${RUN}0000000${i}`, created_at: dia(100) })));
  const visitantes = lojas.map((tenant_id) => ({ id: randomUUID(), tenant_id, visitor_key: chave() }));
  await inserir("journey_visitors", visitantes);
  const visita = (i: number, muda: Record<string, unknown>) => ({
    tenant_id: lojas[i], visitor_id: visitantes[i].id, visit_key: chave(), surface: "site", landing_host: "loja-exemplo.com.br",
    landing_path: "/", did: ["pagina"], products: [], origin: "etiqueta", kind: "organico", ad_id: null, ...muda,
  });
  await inserir("journey_visits", [visita(0, { started_at: dia(60) }), visita(1, { started_at: dia(95) })]);
  const anuncios = Array.from({ length: ANUNCIOS }, (_, a) => String(900000 + a));
  await inserir(
    "journey_visits",
    Array.from({ length: 90 }, (_, d) => anuncios.flatMap((ad_id) => [0, 1, 2].map(() => visita(1, { started_at: dia(d + 1), kind: "pago", ad_id })))).flat(),
  );
  const { error: erroDaConta } = await getSupabaseAdmin().from("ad_accounts").insert({
    tenant_id: id.comAnuncio, platform: "meta", account_id: "1", currency: "BRL", timezone: "America/Sao_Paulo",
    last_sync_at: new Date(AGORA.getTime() - 3_600_000).toISOString(),
  });
  if (erroDaConta) throw new Error(erroDaConta.message);
  const { error } = await getSupabaseAdmin().rpc("journey_spend_save", {
    p_tenant: id.comAnuncio, p_platform: "meta", p_account: "1", p_de: dia(90).slice(0, 10), p_ate: dia(1).slice(0, 10),
    p_linhas: Array.from({ length: 90 }, (_, d) => anuncios.map((ad) => ({
      dia: dia(d + 1).slice(0, 10), custo: 20, impressoes: 100, cliques: 10, campanha: { id: "c1", nome: "Natal" },
      conjunto: { id: CONJUNTO, nome: "Conjunto" }, anuncio: { id: ad, nome: `Anúncio ${ad}` },
    }))).flat(),
  });
  if (error) throw new Error(`journey_spend_save: ${error.message}`);
  // Conversas ontem: o 900002 traz tantas quantas as visitas da janela (9) e sai; o 900003, uma a menos, e fica.
  const { error: erroDaConversa } = await getSupabaseAdmin().rpc("journey_spend_save", {
    p_tenant: id.comAnuncio, p_platform: "meta", p_account: "1", p_de: dia(1).slice(0, 10), p_ate: dia(1).slice(0, 10),
    p_linhas: anuncios.map((ad) => ({
      dia: dia(1).slice(0, 10), custo: 20, impressoes: 100, cliques: 10, campanha: { id: "c1", nome: "Natal" },
      conjunto: { id: CONJUNTO, nome: "Conjunto" }, anuncio: { id: ad, nome: `Anúncio ${ad}` },
      ...(ad === "900002" ? { conversas: 9 } : ad === "900003" ? { conversas: 8 } : {}),
    })),
  });
  if (erroDaConversa) throw new Error(`journey_spend_save: ${erroDaConversa.message}`);
  // Cinco vendas de anúncio antes da janela, para a falta de venda dizer alguma coisa.
  const vendas = Array.from({ length: 5 }, (_, i) => ({
    id: randomUUID(), tenant_id: id.comAnuncio, status: "paga", sold_at: dia(10 + i), credited_at: dia(10 + i), value: 100,
  }));
  await inserir("journey_sales", vendas);
  await inserir("journey_sale_credits", vendas.map((v) => ({
    tenant_id: id.comAnuncio, sale_id: v.id, model: "ultimo", via: "visita", certainty: "confirmada", ad_id: "900000", campaign: "Natal",
  })));
  // E uma na janela: o anúncio dela sai do aviso (prova o embed dos créditos).
  const naJanela = { id: randomUUID(), tenant_id: id.comAnuncio, status: "paga", sold_at: dia(1), credited_at: dia(1), value: 100 };
  await inserir("journey_sales", [naJanela]);
  await inserir("journey_sale_credits", [{
    tenant_id: id.comAnuncio, sale_id: naJanela.id, model: "ultimo", via: "visita", certainty: "confirmada", ad_id: "900001", campaign: "Natal",
  }]);
});

after(async () => {
  if (PULAR) return;
  const lojas = [id.semAnuncio, id.comAnuncio];
  await getSupabaseAdmin().from("notifications").delete().in("tenant_id", lojas);
  await getSupabaseAdmin().from("organizations").delete().in("id", lojas);
});

/** Roda uma loja contando os pedidos HTTP ao banco e o tempo de parede. */
async function medir(loja: string): Promise<{ criados: number; consultas: number; ms: number }> {
  const original = globalThis.fetch;
  let consultas = 0;
  globalThis.fetch = (...args) => (consultas++, original(...args));
  const inicio = performance.now();
  try {
    const criados = await avisarPrejuizos(loja, AGORA);
    return { criados, consultas, ms: Math.round(performance.now() - inicio) };
  } finally {
    globalThis.fetch = original;
  }
}

test("loja sem anúncio: 14 consultas e nenhum aviso", { skip: PULAR }, async (t) => {
  const r = await medir(id.semAnuncio);
  t.diagnostic(`sem anúncio: ${r.consultas} consultas, ${r.ms} ms`);
  assert.deepEqual([r.criados, r.consultas], [0, 14]);
});

test("50 anúncios com 90 dias: um aviso só, com 48 deles, e a segunda rodada não grava", { skip: PULAR }, async (t) => {
  const primeira = await medir(id.comAnuncio);
  const segunda = await medir(id.comAnuncio);
  t.diagnostic(`50 anúncios: ${primeira.consultas} consultas, ${primeira.ms} ms; de novo: ${segunda.consultas}, ${segunda.ms} ms`);
  assert.deepEqual([primeira.criados, segunda.criados], [1, 0]);
  const { data } = await getSupabaseAdmin().from("notifications").select("title, body, href").eq("tenant_id", id.comAnuncio);
  assert.equal(data?.length, 1);
  const [aviso] = data!;
  // Ficam de fora o da venda na janela e o que traz conversa.
  assert.equal(aviso.title, "48 anúncios gastando sem venda");
  assert.ok(!aviso.href.includes("meta-900001"));
  assert.ok(!aviso.href.includes("meta-900002"));
  assert.ok(aviso.href.includes("meta-900003"));
  assert.match(corpoAberto(id.comAnuncio, aviso.href, aviso.body) ?? "", /nenhuma venda foi ligada a eles/);
});

test("venda com número que a Meta não conhece vale para a campanha do conjunto: o aviso dela sai", { skip: PULAR }, async () => {
  const venda = { id: randomUUID(), tenant_id: id.comAnuncio, status: "paga", sold_at: dia(1), credited_at: dia(1), value: 100 };
  await inserir("journey_sales", [venda]);
  await inserir("journey_sale_credits", [{
    tenant_id: id.comAnuncio, sale_id: venda.id, model: "ultimo", via: "visita", certainty: "confirmada", ad_id: "7891234567890", adset: CONJUNTO,
    campaign: "texto-do-link",
  }]);
  await avisarPrejuizos(id.comAnuncio, AGORA);
  const { data } = await getSupabaseAdmin().from("notifications").select("title").eq("tenant_id", id.comAnuncio);
  assert.deepEqual(data, []);
});

test("o filtro de quem não vê gasto, no PostgREST de verdade: mantém o href nulo e tira o de gasto", { skip: PULAR }, async () => {
  await inserir("notifications", [{ tenant_id: id.comAnuncio, type: "info", title: "sem href", href: null }]);
  const { data, error } = await getSupabaseAdmin()
    .from("notifications")
    .select("title")
    .eq("tenant_id", id.comAnuncio)
    .or("href.is.null,href.not.like.*aviso=gasto_*");
  assert.equal(error, null);
  assert.deepEqual(data, [{ title: "sem href" }]);
});
