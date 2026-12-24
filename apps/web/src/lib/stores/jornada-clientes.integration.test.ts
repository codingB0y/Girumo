import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import type { PedidoDePessoas } from "@/lib/jornada/pessoas";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { dadosParaBaixar } from "./jornada-baixar";
import { esquecerPessoa, fichaDaPessoa, pessoasDaJornada, unirPessoas } from "./jornada-relatorio";

/**
 * A tela de Clientes (T3) contra o Supabase de DEV: abrir, baixar, unir e esquecer, em duas lojas criadas aqui e
 * apagadas no fim, com o mesmo telefone nas duas.
 */

const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const PULAR = EM_PRODUCAO || !process.env.E2E_TENANT_ID;
const RUN = randomUUID().slice(0, 8);
const CHAVE = "7k3f2000000000000000000001";
const OUTRA_CHAVE = "8m4g3000000000000000000001";

const id = {
  lojaA: randomUUID(), lojaB: randomUUID(), um: randomUUID(), dois: randomUUID(), daB: randomUUID(),
  g1: randomUUID(), g2: randomUUID(), gB: randomUUID(), pedido: randomUUID(),
};

const lista = (muda: Partial<PedidoDePessoas> = {}): PedidoDePessoas => ({
  periodo: { de: "2026-12-01", ate: "2026-12-20" }, funil: "todos", filtro: "todos", busca: null, depois: null, limite: 50, ...muda,
});

async function inserir(tabela: string, linhas: Record<string, unknown>[]): Promise<void> {
  const { error } = await getSupabaseAdmin().from(tabela).insert(linhas);
  if (error) throw new Error(`${tabela}: ${error.message}`);
}

before(async () => {
  if (PULAR) return;
  const { lojaA, lojaB } = id;
  await inserir("organizations", [
    { id: lojaA, name: `jornada ${RUN}`, slug: `jornada-cli-a-${RUN}` }, { id: lojaB, name: `jornada ${RUN}`, slug: `jornada-cli-b-${RUN}` },
  ]);
  await inserir("journey_people", [{ id: id.um, tenant_id: lojaA }, { id: id.dois, tenant_id: lojaA }, { id: id.daB, tenant_id: lojaB }]);
  const chave = { kind: "telefone", source: "cadastro" };
  await inserir("journey_keys", [
    { ...chave, tenant_id: lojaA, value: "1100000001", person_id: id.um }, { ...chave, tenant_id: lojaA, value: "1100000002", person_id: id.dois },
    { ...chave, tenant_id: lojaB, value: "1100000001", person_id: id.daB },
  ]);
  await inserir("journey_visitors", [
    { id: id.g1, tenant_id: lojaA, visitor_key: CHAVE, person_id: id.um }, { id: id.g2, tenant_id: lojaA, visitor_key: OUTRA_CHAVE, person_id: id.dois },
    { id: id.gB, tenant_id: lojaB, visitor_key: CHAVE, person_id: id.daB },
  ]);
  const visita = { surface: "site", did: ["pagina"], origin: "etiqueta", started_at: "2026-12-02T10:00:00-03:00" };
  await inserir("journey_visits", [
    { ...visita, tenant_id: lojaA, visitor_id: id.g1, visit_key: CHAVE, person_id: id.um, person_via: "codigo" },
    { ...visita, tenant_id: lojaA, visitor_id: id.g2, visit_key: OUTRA_CHAVE, person_id: id.dois, person_via: "cadastro" },
    { ...visita, tenant_id: lojaB, visitor_id: id.gB, visit_key: CHAVE, person_id: id.daB, person_via: "codigo" },
  ]);
  await inserir("orders", [{ id: id.pedido, tenant_id: lojaA, phone: "", value: 100.1, created_at: "2026-12-10T12:00:00-03:00", source: "manual" }]);
  await inserir("journey_sales", [{
    tenant_id: lojaA, order_id: id.pedido, person_id: id.um, status: "paga", sold_at: "2026-12-10T12:00:00-03:00", value: 100.1,
  }]);
  await inserir("leads", [
    { tenant_id: lojaA, phone: "+5511900000001", name: "Cliente Exemplo Um", source_group_name: "Grupo Exemplo", entered_at: "2026-12-03T10:00:00-03:00" },
  ]);
});

after(async () => {
  if (PULAR) return;
  const { error } = await getSupabaseAdmin().from("organizations").delete().in("id", [id.lojaA, id.lojaB]);
  if (error) throw new Error(`limpeza incompleta: ${error.message}`);
});

test("a loja B não abre, não baixa, não une e não esquece a pessoa da A", { skip: PULAR }, async () => {
  assert.equal(await fichaDaPessoa(id.lojaB, id.um), null);
  assert.equal(await dadosParaBaixar(id.lojaB, id.um), null);
  assert.equal(await unirPessoas(id.lojaB, id.daB, id.um), null);
  assert.equal(await esquecerPessoa(id.lojaB, id.um), false);
  const daB = await dadosParaBaixar(id.lojaB, id.daB);
  assert.deepEqual([daB?.visitas.length, daB?.pedidos.length, daB?.grupos.length], [1, 0, 0]);
});

test("depois de unir, o id antigo abre e baixa a que ficou; depois de esquecer, some", { skip: PULAR }, async () => {
  assert.equal(await unirPessoas(id.lojaA, id.um, id.dois), id.um);
  assert.equal((await fichaDaPessoa(id.lojaA, id.dois))?.id, id.um);
  const dados = await dadosParaBaixar(id.lojaA, id.dois);
  assert.deepEqual(
    [dados?.visitas.length, dados?.navegadores.length, dados?.chaves.length, dados?.grupos.length, dados?.pedidos[0]?.valor],
    [2, 2, 2, 1, 100.1],
  );
  assert.doesNotMatch(JSON.stringify(dados), new RegExp(`${CHAVE}|${OUTRA_CHAVE}|${id.lojaA}`));

  assert.equal(await esquecerPessoa(id.lojaA, id.um), true);
  assert.deepEqual((await pessoasDaJornada(id.lojaA, lista({ busca: "Exemplo Um" }))).pessoas, []);
  assert.deepEqual((await pessoasDaJornada(id.lojaA, lista({ busca: "(11) 90000-0001" }))).pessoas, []);
  assert.equal(await dadosParaBaixar(id.lojaA, id.um), null);
  assert.equal(await dadosParaBaixar(id.lojaA, id.dois), null);
});
