import assert from "node:assert/strict";
import { test } from "node:test";

import type { PedidoDoBling } from "@/lib/stores/jornada-pedidos";
import type { Identificacao } from "@/lib/stores/jornada-visitas";
import type { VendaParaGravar, VendaSemLinha } from "@/lib/stores/jornada-vendas";

import type { DepsDoBling } from "./bling";
import { criarTarefaVendas } from "./manuais";
import type { ContextoDaTarefa } from "./rodada";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const AGORA = new Date("2026-12-24T12:00:00Z");

const falta = (n: number, muda: Partial<VendaSemLinha> = {}): VendaSemLinha => ({
  orderId: `o${n}`, blingOrderId: null, telefone: "11900000001", leadId: null, valor: 50, em: new Date(Date.parse("2026-12-17T12:00:00Z") + n * 1000), origem: "manual", ...muda,
});

function mundo(faltando: VendaSemLinha[], o: { recusa?: string[]; daLoja?: string[]; pedido?: PedidoDoBling } = {}) {
  let resto = [...faltando];
  const vendas: VendaParaGravar[] = [];
  const pessoas: Identificacao[] = [];
  const desdes: string[] = [];
  const bling: DepsDoBling = {
    conexao: async () => ({ status: "ativa", situations: [] }),
    telefonesDaLoja: async () => o.daLoja ?? [],
    pedidosDepois: async () => [],
    contatos: async () => [{ blingContactId: 1, name: null, personType: null, phone: null, phoneKey: null, metaHashes: { em: ["b".repeat(64)] }, lista: null, fetchedAt: "" }],
    orders: async (_t, ids) => new Map(ids.map((id) => [id, { valor: 77, em: AGORA, leadId: null, telefone: "" }])),
    conhecidas: async (_t, ids) => new Map(ids.map((id) => [id, { viaDoVisitante: "codigo" as const }])),
    esquecimentos: async () => ({ pedidos: new Set(), orders: new Set(), contatos: new Map() }),
    identificar: async (_t, i) => { pessoas.push(i); return "p1"; },
    gravarVenda: async (_t, v) => {
      const id = "orderId" in v.fonte ? v.fonte.orderId : null;
      if (id && o.recusa?.includes(id)) throw new Error("venda_invalida");
      vendas.push(v);
      resto = resto.filter((f) => f.orderId !== id);
      return "s1";
    },
  };
  const rodar = (acabou = () => false) => {
    const c: ContextoDaTarefa = { tenantId: LOJA, agora: AGORA, cursor: null, estado: {}, acabou, avancar: async () => {} };
    return criarTarefaVendas({
      ...bling,
      semLinha: async (_t, desde, limite) => { desdes.push(desde.toISOString()); return resto.filter((f) => f.em >= desde).slice(0, limite); },
      pedidosPorId: async (_t, ids) => (o.pedido && ids.includes(o.pedido.id) ? [o.pedido] : []),
    }).rodar(c);
  };
  return { rodar, vendas, pessoas, desdes };
}

test("venda lançada à mão com data de semana passada entra, com a pessoa do telefone", async () => {
  const m = mundo([falta(1, { leadId: "l1" })]);
  assert.deepEqual(await m.rodar(), { feitas: 1, aviso: null });
  assert.equal(m.desdes[0], "2026-09-25T12:00:00.000Z");
  assert.deepEqual(m.vendas, [{ fonte: { orderId: "o1" }, situacao: "paga", em: falta(1).em, valor: 50, telefone: "11900000001", pessoaId: "p1" }]);
  assert.deepEqual(m.pessoas, [{ visitante: null, visita: null, via: "cadastro", leadId: "l1", quando: falta(1).em, chaves: [{ tipo: "telefone", valor: "1100000001" }] }]);
});

test("sem telefone, com um de enfeite, ou com o da loja: entra sem dono", async () => {
  const m = mundo([falta(1, { telefone: "" }), falta(2), falta(3, { telefone: "11999999999" })], { daLoja: ["1100000001"] });
  await m.rodar();
  assert.deepEqual(m.pessoas, []);
  assert.deepEqual(m.vendas.map((v) => v.pessoaId), [null, null, null]);
});

test("venda do Bling que faltava: é paga e vai com o id do Bling, mesmo com a linha do pedido atrasada", async () => {
  const p: PedidoDoBling = { id: 9, tipo: "pedido", situacaoId: 6, dia: null, total: 77, contatoId: 1, orderId: "o1", vistoEm: AGORA.toISOString(), vendaEm: null, mudouEm: "x" };
  const m = mundo([falta(1, { blingOrderId: 9, origem: "bling" })], { pedido: p });
  await m.rodar();
  assert.deepEqual([m.vendas[0].fonte, m.vendas[0].situacao, m.vendas[0].valor], [{ blingOrderId: 9, orderId: "o1" }, "paga", 77]);
  assert.equal(m.pessoas[0].via, "bling");
});

test("mais de uma página, com recusadas no caminho: todas as outras entram e a volta termina", async () => {
  const todas = Array.from({ length: 450 }, (_, i) => falta(i, { em: new Date(Date.parse("2026-12-01T00:00:00Z") + Math.floor(i / 7) * 1000) }));
  const m = mundo(todas, { recusa: ["o0", "o200"] });
  assert.deepEqual(await m.rodar(), { feitas: 448, aviso: "2 vendas não puderam ser lidas." });
});

test("prazo: para no meio sem erro", async () => {
  let n = 0;
  const m = mundo([falta(1), falta(2), falta(3)]);
  assert.equal((await m.rodar(() => n++ >= 2)).feitas, 1);
});
