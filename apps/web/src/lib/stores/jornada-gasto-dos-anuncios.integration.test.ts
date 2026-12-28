import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { lerRelatorioAnuncios } from "@/lib/resultados/relatorio-anuncios";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { relatorioComGastoDaJornada } from "./jornada-gasto-dos-anuncios";
import { nomesDosAnuncios } from "./jornada-nomes-dos-anuncios";

/**
 * A aba Anúncios contra o banco de verdade (Jornada T10), em duas lojas criadas aqui e apagadas no fim: o cadastro que traz o
 * número do conjunto ou do anúncio acha a campanha da conta, que tem outro nome no link. As regras estão em
 * `lib/resultados/gasto-da-jornada.test.ts`. Dados inventados.
 *
 * Loja A: conta da Meta em reais. Loja B: a conta dela é em dólar, fora da soma, e o gasto é lançado à mão com o nome do link.
 */
const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const PULAR = EM_PRODUCAO || !process.env.E2E_TENANT_ID;
const RUN = randomUUID().slice(0, 8);
const PERIODO = { de: "2026-12-01", ate: "2026-12-20" };
const id = { a: randomUUID(), b: randomUUID() };
const numero = (n: number) => `12021${String(n).padStart(13, "0")}`;
const MUITOS = 1000;

async function inserir(tabela: string, linhas: Record<string, unknown>[]): Promise<void> {
  const { error } = await getSupabaseAdmin().from(tabela).insert(linhas);
  if (error) throw new Error(`${tabela}: ${error.message}`);
}

let cadastros = 0;
const cadastro = (tenant_id: string, utm_campaign: string, utm_term: string, utm_content = "Vídeo 1") => ({
  tenant_id, event_id: `t10-${RUN}-${++cadastros}`, whatsapp: `+55629${String(80000000 + cadastros)}`,
  created_at: "2026-12-10T12:00:00-03:00", utm_source: "ig", utm_campaign, utm_term, utm_content,
});

/** Um dia de gasto da conta: `[campanha, conjunto, custo]`, com um anúncio por conjunto (o número dele é o do conjunto + 5.000). */
async function gastar(loja: string, moeda: string, linhas: [campanha: [number, string], conjunto: number, custo: number][]): Promise<void> {
  await inserir("ad_accounts", [{
    tenant_id: loja, platform: "meta", account_id: "1", currency: moeda, timezone: "America/Sao_Paulo", last_sync_at: "2026-12-20T12:00:00Z",
  }]);
  const { error } = await getSupabaseAdmin().rpc("journey_spend_save", {
    p_tenant: loja, p_platform: "meta", p_account: "1", p_de: PERIODO.de, p_ate: PERIODO.ate,
    p_linhas: linhas.map(([[campanha, nome], conjunto, custo]) => ({
      dia: "2026-12-10", custo, impressoes: 100, cliques: 10, conversas: 0, campanha: { id: numero(campanha), nome },
      conjunto: { id: numero(conjunto), nome: `Conjunto ${conjunto}` }, anuncio: { id: numero(conjunto + 5000), nome: `Anúncio ${conjunto}` },
    })),
  });
  if (error) throw new Error(`journey_spend_save: ${error.message}`);
}

async function linhasDaAba(loja: string) {
  const { data, error } = await getSupabaseAdmin().rpc("attribution_report", { p_tenant: loja, p_de: PERIODO.de, p_ate: PERIODO.ate });
  if (error) throw new Error(error.message);
  const r = await relatorioComGastoDaJornada(loja, PERIODO, lerRelatorioAnuncios(data));
  const linhas = r.linhas.filter((l) => l.nivel === "campanha").map((l) => [l.campanha, l.cadastros, l.gasto]);
  return { total: r.total.gasto, linhas: linhas.sort((x, y) => String(x[0]).localeCompare(String(y[0]), "pt-BR")) };
}

before(async () => {
  if (PULAR) return;
  await inserir("organizations", [id.a, id.b].map((loja, i) => ({ id: loja, name: `anuncios ${RUN}`, slug: `jornada-t10-${i}-${RUN}` })));
  const muitos = Array.from({ length: MUITOS }, (_, i) => 1000 + i);
  await gastar(id.a, "BRL", [
    [[1, "Natal · quem já comprou"], 21, 40], [[1, "Natal · quem já comprou"], 22, 10], [[2, "Natal · público novo"], 23, 20], [[3, "Parada"], 24, 5],
    ...muitos.map((n): [[number, string], number, number] => [[4, "Muitos conjuntos"], n, 0.01]),
    [[5, "Última"], 25, 7],
  ]);
  await inserir("site_captures", [
    cadastro(id.a, "promo-natal", numero(21)), cadastro(id.a, "promo-natal", numero(22)),
    cadastro(id.a, "promo-natal", "Público frio", `Vídeo 2|${numero(5023)}`),
    cadastro(id.a, "sem-numero", "Público frio"),
    // Mil pares antes do último: a ligação de "zz-ultima" só vem na segunda página.
    ...muitos.map((n) => cadastro(id.a, "muitos", numero(n))), cadastro(id.a, "zz-ultima", numero(25)),
  ]);

  await gastar(id.b, "USD", [[[1, "Christmas"], 41, 90]]);
  await inserir("ad_spend", [{ tenant_id: id.b, utm_campaign: "Promo-Natal", starts_on: "2026-12-10", ends_on: "2026-12-10", amount: 30 }]);
  await inserir("site_captures", [
    cadastro(id.b, "promo-natal", numero(41)),
    // O conjunto é da conta da loja A: aqui não quer dizer nada.
    cadastro(id.b, "da-outra-loja", numero(21)),
  ]);
});

after(async () => {
  if (PULAR) return;
  await getSupabaseAdmin().from("organizations").delete().in("id", [id.a, id.b]);
});

test("o número do link acha a campanha da conta, em quantos pares a loja tiver", { skip: PULAR }, async () => {
  assert.deepEqual(await linhasDaAba(id.a), {
    total: 92,
    linhas: [
      ["muitos", MUITOS, 10], ["Parada", 0, 5], ["promo-natal", 3, 70], ["sem-numero", 1, null], ["zz-ultima", 1, 7],
    ],
  });
});

test("o nome de cada conjunto e anúncio, em quantos números a loja tiver, e nada de outra loja", { skip: PULAR }, async () => {
  const numeros = [numero(21), numero(5021), ...Array.from({ length: MUITOS }, (_, i) => numero(1000 + i)), numero(41), numero(99)];
  const nomes = await nomesDosAnuncios(id.a, numeros);
  assert.equal(nomes.size, MUITOS + 2);
  assert.deepEqual([nomes.get(numero(21)), nomes.get(numero(5021)), nomes.get(numero(1999))], ["Conjunto 21", "Anúncio 21", "Conjunto 1999"]);
  assert.deepEqual([...(await nomesDosAnuncios(id.b, [numero(21), numero(41)]))], [[numero(41), "Conjunto 41"]]);
});

test("conta fora da soma: vale o lançado à mão com o nome do link, e o número de outra loja não liga nada", { skip: PULAR }, async () => {
  assert.deepEqual(await linhasDaAba(id.b), { total: 30, linhas: [["da-outra-loja", 1, null], ["promo-natal", 1, 30]] });
});
