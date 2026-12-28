import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { dayBR } from "@/lib/date-br";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { aprenderNomes } from "./jornada-gasto";
import { cliquesSabidos, gravarCliques, motivosSemPalavra, preencherPalavras, trocarDias } from "./jornada-palavras";
import { creditarVendas } from "./jornada-vendas";

/**
 * A palavra do clique contra o Supabase de DEV ou o local, em duas lojas criadas aqui e apagadas no fim, com o MESMO
 * gclid nas duas. Na loja A, o navegador dono do clique tem uma visita com a palavra do link e outra sem, e uma terceira
 * visita, de outro navegador, repete o gclid (link copiado).
 */

const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const PULAR = EM_PRODUCAO || !process.env.E2E_TENANT_ID;
const RUN = randomUUID().slice(0, 8);
const GCLID = `gclid-exemplo-${RUN}`;
const AGORA = new Date("2026-12-24T12:00:00Z");

const id = {
  lojaA: randomUUID(), lojaB: randomUUID(), dono: randomUUID(), copia: randomUUID(), daB: randomUUID(),
  doLink: randomUUID(), semPalavra: randomUUID(), copiada: randomUUID(), visitaB: randomUUID(), vendaA: randomUUID(), vendaB: randomUUID(),
};
/** 26 letras do alfabeto da chave. */
const chave = (letra: string) => letra.padEnd(26, "0");

async function inserir(tabela: string, linhas: Record<string, unknown>[]): Promise<void> {
  const { error } = await getSupabaseAdmin().from(tabela).insert(linhas);
  if (error) throw new Error(`${tabela}: ${error.message}`);
}
async function ler(tabela: string, colunas: string, loja: string, ordem: string): Promise<Record<string, unknown>[]> {
  const { data, error } = await getSupabaseAdmin().from(tabela).select(colunas).eq("tenant_id", loja).order(ordem);
  if (error) throw new Error(`${tabela}: ${error.message}`);
  return data as unknown as Record<string, unknown>[];
}
const palavrasDasVisitas = async (loja: string) =>
  new Map((await ler("journey_visits", "id, keyword", loja, "id")).map((v) => [v.id, v.keyword]));

before(async () => {
  if (PULAR) return;
  const { lojaA, lojaB } = id;
  await inserir("organizations", [
    { id: lojaA, name: `palavra ${RUN}`, slug: `jornada-pal-a-${RUN}` }, { id: lojaB, name: `palavra ${RUN}`, slug: `jornada-pal-b-${RUN}` },
  ]);
  await inserir("journey_visitors", [
    { id: id.dono, tenant_id: lojaA, visitor_key: chave("a") }, { id: id.copia, tenant_id: lojaA, visitor_key: chave("b") },
    { id: id.daB, tenant_id: lojaB, visitor_key: chave("a") },
  ]);
  const visita = { surface: "site", kind: "pago", channel: "Google", campaign: "Natal", did: ["pagina"], origin: "etiqueta", gclid: GCLID, keyword: null };
  await inserir("journey_visits", [
    { ...visita, id: id.doLink, tenant_id: lojaA, visitor_id: id.dono, visit_key: chave("a"), keyword: "da url", started_at: "2026-12-22T10:00:00Z" },
    { ...visita, id: id.semPalavra, tenant_id: lojaA, visitor_id: id.dono, visit_key: chave("b"), started_at: "2026-12-23T10:00:00Z" },
    { ...visita, id: id.copiada, tenant_id: lojaA, visitor_id: id.copia, visit_key: chave("c"), started_at: "2026-12-23T11:00:00Z" },
    { ...visita, id: id.visitaB, tenant_id: lojaB, visitor_id: id.daB, visit_key: chave("a"), started_at: "2026-12-23T10:00:00Z" },
  ]);
  const venda = { status: "paga", sold_at: "2026-12-23T12:00:00Z", value: 100.1, credited_at: "2026-12-23T13:00:00Z" };
  await inserir("journey_sales", [
    { ...venda, id: id.vendaA, tenant_id: lojaA, visitor_id: id.dono, visitor_via: "codigo" },
    { ...venda, id: id.vendaB, tenant_id: lojaB, visitor_id: id.daB, visitor_via: "codigo" },
  ]);
  const credito = { model: "ultimo", via: "visita", certainty: "confirmada", kind: "pago", channel: "Google", campaign: "Natal" };
  await inserir("journey_sale_credits", [
    { ...credito, tenant_id: lojaA, sale_id: id.vendaA, visit_id: id.semPalavra },
    { ...credito, tenant_id: lojaB, sale_id: id.vendaB, visit_id: id.visitaB },
  ]);
});

after(async () => {
  if (PULAR) return;
  const { error } = await getSupabaseAdmin().from("organizations").delete().in("id", [id.lojaA, id.lojaB]);
  if (error) throw new Error(`limpeza incompleta: ${error.message}`);
});

test("a palavra entra só no navegador dono, a do link fica, e a venda volta à fila sem mudar o valor", { skip: PULAR }, async () => {
  const gravadas = await gravarCliques(id.lojaA, [
    { gclid: GCLID, dia: "2026-12-23", campanhaId: "11", conjuntoId: "21", anuncioId: "31", palavra: "vestido", correspondencia: "BROAD" },
  ]);
  assert.deepEqual(await cliquesSabidos(id.lojaA, "2026-12-21"), gravadas);
  assert.deepEqual(await cliquesSabidos(id.lojaB, "2026-12-21"), new Map());
  assert.equal(await preencherPalavras(id.lojaA, gravadas), 1);

  assert.deepEqual(
    await palavrasDasVisitas(id.lojaA),
    new Map([[id.doLink, "da url"], [id.semPalavra, "vestido"], [id.copiada, null]]),
  );
  const [pendente] = await ler("journey_sales", "credited_at, value", id.lojaA, "id");
  assert.deepEqual([pendente.credited_at, Number(pendente.value)], [null, 100.1]);

  assert.equal(await creditarVendas(id.lojaA, [id.vendaA]), 1);
  const creditos = await ler("journey_sale_credits", "model, visit_id, keyword", id.lojaA, "model");
  assert.deepEqual(creditos.map((c) => [c.model, c.visit_id, c.keyword]), [["primeiro", id.doLink, "da url"], ["ultimo", id.semPalavra, "vestido"]]);
  const [creditada] = await ler("journey_sales", "credited_at, value", id.lojaA, "id");
  assert.ok(creditada.credited_at);
  assert.equal(Number(creditada.value), 100.1);
  // De novo: nada a marcar.
  assert.equal(await preencherPalavras(id.lojaA, gravadas), 0);

  // A loja B, com o mesmo gclid, não foi tocada.
  assert.deepEqual(await palavrasDasVisitas(id.lojaB), new Map([[id.visitaB, null]]));
  const [vendaB] = await ler("journey_sales", "credited_at", id.lojaB, "id");
  assert.ok(vendaB.credited_at);
  assert.deepEqual(await ler("google_click_keywords", "gclid", id.lojaB, "gclid"), []);

  const [de, ate] = [new Date("2026-12-01T03:00:00Z"), new Date("2026-12-25T03:00:00Z")];
  assert.equal((await motivosSemPalavra(id.lojaA, de, ate, AGORA)).link_repetido, 1);
  assert.equal((await motivosSemPalavra(id.lojaB, de, ate, AGORA)).esperando, 1);
});

test("trocarDias não apaga a outra conta da loja", { skip: PULAR }, async () => {
  const contas = ["1000000001", "1000000002"];
  await inserir("ad_accounts", contas.map((account_id) => ({ tenant_id: id.lojaA, platform: "google", account_id })));
  await inserir("ad_entities", contas.map((account_id, i) => ({ tenant_id: id.lojaA, platform: "google", kind: "campanha", external_id: `c${i}`, account_id })));
  const termo = (campanhaId: string, texto: string) => ({ dia: "2026-12-23", campanhaId, conjuntoId: "21", termo: texto, custo: 1.5, impressoes: 3, cliques: 1 });
  const trocar = (conta: string, linhas: ReturnType<typeof termo>[]) => trocarDias(id.lojaA, "search_terms_daily", conta, "2026-12-18", "2026-12-24", linhas);
  await trocar(contas[0], [termo("c0", "vestido")]);
  await trocar(contas[1], [termo("c1", "saia")]);
  const estranho = 'saia "curta", (nova). *&=%';
  await trocar(contas[0], [termo("c0", estranho), termo("c0", "vestido")]);
  await trocar(contas[0], [termo("c0", "blusa"), { ...termo("c0", "vestido"), custo: 9 }]);
  const linhas = await ler("search_terms_daily", "term, cost", id.lojaA, "term");
  assert.deepEqual(linhas.map((l) => [l.term, Number(l.cost)]), [["blusa", 1.5], ["saia", 1.5], ["vestido", 9]]);
  assert.deepEqual(await ler("search_terms_daily", "term", id.lojaB, "term"), []);
});

test("a campanha do Google aprende o texto do link pelo clique, e só a da loja do clique", { skip: PULAR }, async () => {
  // Um dia que o banco ainda conte como recente, seja quando for que o teste rode. A loja B não tem outro clique.
  const ontem = new Date(Date.now() - 86_400_000);
  const gclid = `${GCLID}-nome`;
  for (const loja of [id.lojaA, id.lojaB]) {
    await inserir("ad_accounts", [{ tenant_id: loja, platform: "google", account_id: "1000000009", currency: "BRL", timezone: "America/Sao_Paulo" }]);
    await inserir("ad_entities", [{ tenant_id: loja, platform: "google", kind: "campanha", external_id: "99", account_id: "1000000009", name: "Campanha Exemplo" }]);
  }
  await inserir("journey_visits", [{
    tenant_id: id.lojaB, visitor_id: id.daB, visit_key: chave("d"), started_at: ontem.toISOString(), surface: "site", kind: "pago",
    channel: "Google", campaign: " Nome-do-Link ", did: ["pagina"], origin: "etiqueta", gclid,
  }]);
  await gravarCliques(id.lojaB, [
    { gclid, dia: dayBR(ontem), campanhaId: "99", conjuntoId: null, anuncioId: null, palavra: null, correspondencia: null },
  ]);

  await aprenderNomes(id.lojaA);
  assert.equal(await aprenderNomes(id.lojaB), 1);
  const campanha = async (loja: string) =>
    (await ler("ad_entities", "external_id, picks, click_names", loja, "external_id")).filter((c) => c.external_id === "99");
  assert.deepEqual(await campanha(id.lojaB), [{ external_id: "99", picks: ["nome-do-link"], click_names: ["nome-do-link"] }]);
  assert.deepEqual(await campanha(id.lojaA), [{ external_id: "99", picks: [], click_names: [] }]);
  assert.equal(await aprenderNomes(id.lojaB), 0);
});
