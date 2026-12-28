import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import type { PedidoDePessoas } from "@/lib/jornada/pessoas";
import type { PedidoDoRelatorio } from "@/lib/jornada/relatorio";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  cortesDaJornada, esquecerPessoa, fichaDaPessoa, medidaDesde, PedidoRecusado, pessoasDaJornada, relatorioDaJornada, unirPessoas,
} from "./jornada-relatorio";

/**
 * As funções do relatório da Jornada contra o Supabase de DEV, pelo caminho do app, em duas lojas criadas aqui e apagadas
 * no fim. A conta de cada regra está em infra/tests/jornada-relatorio-check.sql; aqui se prova o que só aparece pelo
 * PostgREST: números, datas, mais de 1.000 linhas, privilégio e isolamento.
 *
 * Loja A: Um visitou pelo anúncio e comprou R$ 100,10; Dois visitou e não comprou; um navegador anônimo; 1.500 vendas de
 * R$ 0,01 sem linha na Jornada. Loja B: o mesmo telefone e o mesmo código, com R$ 7.777.
 */

const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const PULAR = EM_PRODUCAO || !process.env.E2E_TENANT_ID;
const RUN = randomUUID().slice(0, 8);
const LOTE = 1500;
const CHAVE = "7k3f2000000000000000000001";

const id = { lojaA: randomUUID(), lojaB: randomUUID(), um: randomUUID(), dois: randomUUID(), daB: randomUUID(),
  g1: randomUUID(), g2: randomUUID(), g3: randomUUID(), gB: randomUUID(), v1: randomUUID(), venda: randomUUID(), pedido: randomUUID() };

const pedido: PedidoDoRelatorio = {
  periodo: { de: "2026-12-01", ate: "2026-12-20" }, funil: "todos", credito: "ultimo", compras: "todas",
};
const lista = (muda: Partial<PedidoDePessoas> = {}): PedidoDePessoas => ({
  periodo: pedido.periodo, funil: "todos", filtro: "todos", busca: null, depois: null, limite: 50, ...muda,
});

async function inserir(tabela: string, linhas: Record<string, unknown>[]): Promise<void> {
  const { error } = await getSupabaseAdmin().from(tabela).insert(linhas);
  if (error) throw new Error(`${tabela}: ${error.message}`);
}

before(async () => {
  if (PULAR) return;
  const { lojaA, lojaB } = id;
  await inserir("organizations", [
    { id: lojaA, name: `jornada ${RUN}`, slug: `jornada-rel-a-${RUN}` }, { id: lojaB, name: `jornada ${RUN}`, slug: `jornada-rel-b-${RUN}` },
  ]);
  await inserir("journey_pages", [{ tenant_id: lojaA, host: "loja-exemplo.com.br", path: "/vip", funnel: "vip" }]);
  await inserir("journey_people", [{ id: id.um, tenant_id: lojaA }, { id: id.dois, tenant_id: lojaA }, { id: id.daB, tenant_id: lojaB }]);
  const chave = { kind: "telefone", source: "cadastro" };
  await inserir("journey_keys", [
    { ...chave, tenant_id: lojaA, value: "1100000001", person_id: id.um }, { ...chave, tenant_id: lojaA, value: "1100000002", person_id: id.dois },
    { ...chave, tenant_id: lojaB, value: "1100000001", person_id: id.daB },
  ]);
  await inserir("journey_visitors", [
    { id: id.g1, tenant_id: lojaA, visitor_key: CHAVE, person_id: id.um }, { id: id.g2, tenant_id: lojaA, visitor_key: CHAVE.replace("7k3f2", "8m4g3"), person_id: id.dois },
    { id: id.g3, tenant_id: lojaA, visitor_key: CHAVE.replace("7k3f2", "9n5h4"), person_id: null }, { id: id.gB, tenant_id: lojaB, visitor_key: CHAVE, person_id: id.daB },
  ]);
  const visita = {
    surface: "site", landing_host: "loja-exemplo.com.br", landing_path: "/vip", kind: "pago", channel: "Instagram", campaign: "Natal",
    did: ["grupo", "pagina"], pages: ["loja-exemplo.com.br/vip"], origin: "etiqueta",
  };
  await inserir("journey_visits", [
    // De antes do período: gasto só é repartido entre visitas quando o período começa com a loja já medindo.
    { ...visita, id: randomUUID(), tenant_id: lojaA, visitor_id: id.g3, visit_key: CHAVE.replace("7k3f2", "2p6j5"), person_id: null, person_via: null, started_at: "2026-11-30T10:00:00-03:00" },
    { ...visita, id: id.v1, tenant_id: lojaA, visitor_id: id.g1, visit_key: CHAVE, person_id: id.um, person_via: "codigo", started_at: "2026-12-02T10:00:00-03:00" },
    { ...visita, id: randomUUID(), tenant_id: lojaA, visitor_id: id.g2, visit_key: CHAVE.replace("7k3f2", "8m4g3"), person_id: id.dois, person_via: "cadastro", started_at: "2026-12-03T10:00:00-03:00" },
    { ...visita, id: randomUUID(), tenant_id: lojaA, visitor_id: id.g3, visit_key: CHAVE.replace("7k3f2", "9n5h4"), person_id: null, person_via: null, started_at: "2026-12-04T10:00:00-03:00" },
    { ...visita, id: randomUUID(), tenant_id: lojaB, visitor_id: id.gB, visit_key: CHAVE, person_id: id.daB, person_via: "codigo", started_at: "2026-12-02T22:30:00-03:00" },
    { ...visita, id: randomUUID(), tenant_id: lojaB, visitor_id: id.gB, visit_key: CHAVE.replace("7k3f2", "3q7k6"), person_id: id.daB, person_via: "retroativo", origin: "retroativo", started_at: "2026-10-01T10:00:00-03:00" },
  ]);
  await inserir("orders", [
    { id: id.pedido, tenant_id: lojaA, phone: "", value: 100.1, created_at: "2026-12-20T23:30:00-03:00", source: "manual" },
    { id: randomUUID(), tenant_id: lojaB, phone: "", value: 7777, created_at: "2026-12-10T12:00:00-03:00", source: "manual" },
  ]);
  await inserir("orders", Array.from({ length: LOTE }, () => ({ tenant_id: lojaA, phone: "", value: 0.01, created_at: "2026-12-05T12:00:00-03:00" })));
  await inserir("journey_sales", [{
    id: id.venda, tenant_id: lojaA, order_id: id.pedido, person_id: id.um, status: "paga", sold_at: "2026-12-20T23:30:00-03:00", value: 100.1, first_purchase: true,
  }]);
  await inserir("journey_sale_credits", [{
    tenant_id: lojaA, sale_id: id.venda, model: "ultimo", via: "visita", certainty: "confirmada", visit_id: id.v1, kind: "pago", channel: "Instagram", campaign: "Natal",
  }]);
  await inserir("leads", [
    { tenant_id: lojaA, phone: "+5511900000001", name: "Cliente Exemplo Um", source_group_name: "Grupo Exemplo", entered_at: "2026-12-03T10:00:00-03:00" },
    { tenant_id: lojaA, phone: "+5511900000002", name: "Cliente Exemplo Dois", source_group_name: "Grupo Exemplo", entered_at: "2026-11-01T10:00:00-03:00" },
  ]);
  await inserir("ad_spend", [{ tenant_id: lojaA, utm_campaign: "NATAL ", starts_on: "2026-12-01", ends_on: "2026-12-10", amount: 90 }]);
});

after(async () => {
  if (PULAR) return;
  const { error } = await getSupabaseAdmin().from("organizations").delete().in("id", [id.lojaA, id.lojaB]);
  if (error) throw new Error(`limpeza incompleta: ${error.message}`);
});

test("relatório: vendido de mais de 1.000 vendas, cone, gasto e fora", { skip: PULAR }, async () => {
  const r = await relatorioDaJornada(id.lojaA, pedido);
  assert.equal(r.vendido, 115.1);
  assert.equal(r.pagos, LOTE + 1);
  assert.equal(r.gasto, 90);
  assert.deepEqual(r.certeza, { confirmada: 100.1, telefone: 0, declarada: 0, nenhuma: 15 });
  assert.deepEqual(r.faixas.map((f) => f.pessoas), [3, 2, 2, 1, 1]);
  assert.deepEqual(r.fora, { pedidos: LOTE, valor: 15 });
  const nada = { conta: null, gasto: 0, vendido: 0, pedidos: 0, visitas: 0 };
  assert.deepEqual(r.anuncios, { google: nada, meta: { ...nada, vendido: 100.1, pedidos: 1, visitas: 3 }, outra: nada });
  assert.deepEqual(r.dias.at(-1), { dia: "2026-12-20", tipo: "pago", valor: 100.1 });

  const vip = await relatorioDaJornada(id.lojaA, { ...pedido, funil: "vip" });
  assert.deepEqual(vip.faixas.map((f) => f.pessoas), [3, 3, 3, 1, 1]);
  assert.deepEqual(vip.doFunil, { vendido: 100.1, pedidos: 1, gasto: 90 });
  await assert.rejects(relatorioDaJornada(id.lojaA, { ...pedido, funil: "f_nada" }), PedidoRecusado);
});

test("medida desde: a primeira visita medida de cada loja, no dia de São Paulo, sem contar a montada depois", { skip: PULAR }, async () => {
  assert.deepEqual(await Promise.all([id.lojaA, id.lojaB, randomUUID()].map(medidaDesde)), ["2026-11-30", "2026-12-02", null]);
});

test("cortes: origem soma o vendido, e a campanha casa sem maiúscula nem espaço", { skip: PULAR }, async () => {
  const origem = await cortesDaJornada(id.lojaA, "origem", pedido);
  assert.equal(origem.linhas.reduce((s, l) => s + Math.round(l.vendido * 100), 0), 11510);
  const [natal] = (await cortesDaJornada(id.lojaA, "campanha", pedido)).linhas;
  assert.deepEqual([natal.chave, natal.visitas, natal.vendido, natal.gasto, natal.retorno], ["natal", 3, 100.1, 90, 1.11]);
  for (const por of ["pagina", "funil", "palavra", "produto"] as const) await cortesDaJornada(id.lojaA, por, pedido);
});

test("a loja B não vê a A, com o mesmo telefone e o mesmo código", { skip: PULAR }, async () => {
  assert.equal((await relatorioDaJornada(id.lojaB, pedido)).vendido, 7777);
  for (const busca of ["(11) 90000-0001", "7K3F2"]) {
    assert.deepEqual((await pessoasDaJornada(id.lojaB, lista({ busca }))).pessoas.map((p) => p.id), [id.daB]);
    assert.deepEqual((await pessoasDaJornada(id.lojaA, lista({ busca }))).pessoas.map((p) => p.id), [id.um]);
  }
  assert.equal(await fichaDaPessoa(id.lojaB, id.um), null);
  assert.equal(await unirPessoas(id.lojaB, id.daB, id.um), null);
  assert.equal(await esquecerPessoa(id.lojaB, id.um), false);
});

test("pessoas: cursor sem repetir, ficha, unir e esquecer", { skip: PULAR }, async () => {
  const vistas: string[] = [];
  let depois: string | null = null;
  do {
    const p = await pessoasDaJornada(id.lojaA, lista({ depois, limite: 1 }));
    vistas.push(...p.pessoas.map((x) => x.id));
    depois = p.proxima;
  } while (depois && vistas.length < 10);
  assert.deepEqual(vistas, [id.um, id.g3, id.dois]);

  const ficha = await fichaDaPessoa(id.lojaA, id.um);
  assert.deepEqual([ficha?.nome, ficha?.visitas[0].certeza, ficha?.pedidos[0].valor, ficha?.pedidos[0].pedidoId, ficha?.grupos.length],
    ["Cliente Exemplo Um", "confirmada", 100.1, id.pedido, 1]);

  assert.equal(await unirPessoas(id.lojaA, id.um, id.dois), id.um);
  assert.equal((await fichaDaPessoa(id.lojaA, id.dois))?.id, id.um);
  assert.equal((await relatorioDaJornada(id.lojaA, pedido)).faixas[0].pessoas, 2);

  // Esquecida: some da lista, e o vendido continua o mesmo.
  assert.equal(await esquecerPessoa(id.lojaA, id.um), true);
  assert.equal(await fichaDaPessoa(id.lojaA, id.um), null);
  assert.deepEqual((await pessoasDaJornada(id.lojaA, lista({ busca: "Exemplo Um" }))).pessoas, []);
  assert.equal((await relatorioDaJornada(id.lojaA, pedido)).vendido, 115.1);
});

test("a chave pública não chama as funções direto no banco", { skip: PULAR || !process.env.SUPABASE_ANON_KEY }, async () => {
  const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/journey_person`, {
    method: "POST",
    headers: { apikey: process.env.SUPABASE_ANON_KEY ?? "", "content-type": "application/json" },
    body: JSON.stringify({ p_tenant: id.lojaA, p_pessoa: id.dois }),
  });
  assert.ok([401, 403, 404].includes(r.status), String(r.status));
});
