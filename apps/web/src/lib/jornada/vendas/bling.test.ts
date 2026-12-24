import assert from "node:assert/strict";
import { test } from "node:test";

import type { ContatoGuardado } from "@/lib/stores/bling-contatos";
import type { ViaDaLigacao } from "@/lib/jornada/tipos";
import type { Esquecimentos, PedidoDoBling, VendaEmOrders } from "@/lib/stores/jornada-pedidos";
import type { Identificacao } from "@/lib/stores/jornada-visitas";
import type { VendaParaGravar } from "@/lib/stores/jornada-vendas";

import { criarTarefaBling, type DepsDoBling } from "./bling";
import type { ContextoDaTarefa } from "./rodada";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const AGORA = new Date("2026-12-24T12:00:00Z");
const EMAIL = "a".repeat(64);
const TELEFONE = "5511900000001";

const pedido = (id: number, muda: Partial<PedidoDoBling> = {}): PedidoDoBling => ({
  id, tipo: "venda", situacaoId: 9, dia: "2026-12-20", total: 100, contatoId: 1, orderId: `o${id}`,
  vistoEm: "2026-12-20T15:00:00Z", vendaEm: "2026-12-20T15:00:00Z", mudouEm: `2026-12-24T10:00:0${id}.000001+00:00`, ...muda,
});
const contato = (id: number, muda: Partial<ContatoGuardado> = {}): ContatoGuardado => ({
  blingContactId: id, name: "Cliente Exemplo", personType: "F", phone: TELEFONE, phoneKey: "1100000001",
  metaHashes: { em: [EMAIL] }, lista: null, fetchedAt: "2026-12-20T15:00:00Z", ...muda,
});

function mundo(o: {
  pedidos?: PedidoDoBling[]; contatos?: ContatoGuardado[]; orders?: Record<string, VendaEmOrders>; esquecidas?: Partial<Esquecimentos>;
  conhecidas?: [number, ViaDaLigacao | null][]; telefonesDaLoja?: string[]; status?: "ativa" | "reconectar" | null; falhaNo?: Record<number, Error>; prazo?: number;
} = {}) {
  const pedidos = o.pedidos ?? [pedido(1)];
  const vendas: VendaParaGravar[] = [];
  const pessoas: Identificacao[] = [];
  const cursores: (string | null)[] = [];
  const buscas: { depois: unknown; ate: Date }[] = [];
  const deps: DepsDoBling = {
    conexao: async () => (o.status === null ? null : { status: o.status ?? "ativa", situations: [{ id: 70, nome: "Desistiu", base: 12 }] }),
    telefonesDaLoja: async () => o.telefonesDaLoja ?? [],
    pedidosDepois: async (_t, depois, ate, limite) => {
      buscas.push({ depois, ate });
      return pedidos.filter((p) => !depois || p.mudouEm > depois.em || (p.mudouEm === depois.em && p.id > depois.id)).slice(0, limite);
    },
    contatos: async (_t, ids) => (o.contatos ?? [contato(1)]).filter((c) => ids.includes(c.blingContactId)),
    orders: async (_t, ids) => new Map(ids.flatMap((id) => {
      const v = o.orders ? o.orders[id] : { valor: 120.5, em: new Date("2026-12-20T15:00:00Z"), leadId: "l1", telefone: TELEFONE };
      return v ? [[id, v] as const] : [];
    })),
    // Sem dizer, a Jornada já tem todas e nenhuma precisa de releitura.
    conhecidas: async (_t, ids) => new Map((o.conhecidas ?? ids.map((id) => [id, "codigo"] as const)).map(([id, viaDoVisitante]) => [id, { viaDoVisitante }])),
    esquecimentos: async () => ({ pedidos: new Set(), orders: new Set(), contatos: new Map(), ...o.esquecidas }),
    identificar: async (_t, i) => { pessoas.push(i); return "p1"; },
    gravarVenda: async (_t, v) => {
      const erro = "blingOrderId" in v.fonte ? o.falhaNo?.[v.fonte.blingOrderId] : undefined;
      if (erro) throw erro;
      vendas.push(v);
      return "s1";
    },
  };
  const rodar = (cursor: string | null = null) => {
    let passos = 0;
    const c: ContextoDaTarefa = {
      tenantId: LOJA, agora: AGORA, cursor, estado: {}, acabou: () => o.prazo !== undefined && passos++ >= o.prazo,
      avancar: async (novo) => void cursores.push(novo),
    };
    return criarTarefaBling(deps).rodar(c);
  };
  return { rodar, vendas, pessoas, cursores, buscas };
}

test("venda do Bling: valor e data de orders, pessoa pelo contato", async () => {
  const m = mundo();
  assert.deepEqual(await m.rodar(), { feitas: 1, aviso: null });
  assert.deepEqual(m.vendas, [{
    fonte: { blingOrderId: 1, orderId: "o1" }, situacao: "paga", em: new Date("2026-12-20T15:00:00Z"), valor: 120.5, telefone: TELEFONE, pessoaId: "p1",
  }]);
  assert.deepEqual(m.pessoas, [{
    visitante: null, visita: null, via: "bling", leadId: "l1", quando: new Date("2026-12-20T15:00:00Z"),
    chaves: [{ tipo: "telefone", valor: "1100000001" }, { tipo: "email", valor: EMAIL }, { tipo: "bling", valor: "1" }],
  }]);
});

test("só lê o que já assentou: a linha mexida agora fica para a próxima", async () => {
  const m = mundo();
  await m.rodar();
  assert.equal(m.buscas[0].ate.toISOString(), "2026-12-24T11:58:00.000Z");
});

test("contato sem telefone nem e-mail, sem contato, ou com o telefone da loja: a venda entra sem dono", async () => {
  const m = mundo({
    pedidos: [pedido(1), pedido(2, { contatoId: null }), pedido(3, { contatoId: 3 })],
    contatos: [contato(1, { phone: null, metaHashes: {} }), contato(3, { phone: "5511911111112" })],
    orders: { o1: { valor: 1, em: AGORA, leadId: null, telefone: "" }, o2: { valor: 1, em: AGORA, leadId: null, telefone: "" }, o3: { valor: 1, em: AGORA, leadId: null, telefone: "" } },
    telefonesDaLoja: ["1111111112"],
  });
  assert.equal((await m.rodar()).feitas, 3);
  assert.deepEqual(m.pessoas, []);
  assert.deepEqual(m.vendas.map((v) => v.pessoaId), [null, null, null]);
});

test("contato lido e sem chave nenhuma avisa que a venda não é de ninguém; os outros casos não mexem na pessoa", async () => {
  const daLoja = "5511911111112";
  const casos: [string, Parameters<typeof mundo>[0], true | undefined][] = [
    ["sem telefone nem e-mail", { contatos: [contato(1, { phone: null, metaHashes: {} })] }, true],
    ["telefone da loja", { contatos: [contato(1, { phone: daLoja })], telefonesDaLoja: ["1111111112"] }, true],
    ["contato ainda não lido", { contatos: [] }, undefined],
    ["pedido sem contato", { pedidos: [pedido(1, { contatoId: null })] }, undefined],
    ["esquecida", { contatos: [contato(1, { phone: null, metaHashes: {} })], esquecidas: { pedidos: new Set([1]) } }, undefined],
    ["com pessoa", {}, undefined],
  ];
  for (const [nome, o, esperado] of casos) {
    const m = mundo(o);
    await m.rodar();
    assert.equal(m.vendas[0].semPessoa, esperado, nome);
    if (esperado) assert.deepEqual([m.vendas[0].pessoaId, m.vendas[0].telefone], [null, null], nome);
  }
});

test("hash de e-mail torto não derruba o pedido", async () => {
  const m = mundo({ contatos: [contato(1, { metaHashes: { em: ["torto"] } })] });
  await m.rodar();
  assert.deepEqual(m.pessoas[0].chaves.map((c) => c.tipo), ["telefone", "bling"]);
});

test("situações: aberto, cancelado (também o que herda), excluído e ignorado", async () => {
  const m = mundo({
    pedidos: [
      pedido(1, { tipo: "pedido", situacaoId: 6, orderId: null, vendaEm: null }),
      pedido(2, { tipo: "pedido", situacaoId: 70, orderId: null, vendaEm: null }),
      pedido(3, { tipo: "excluido", orderId: null }),
      pedido(4, { tipo: "ignorado", orderId: null }),
      pedido(5, { tipo: "excluido", orderId: null, total: null }),
    ],
  });
  await m.rodar();
  assert.deepEqual(m.vendas.map((v) => v.situacao), ["aberta", "cancelada", "cancelada", "cancelada", "cancelada"]);
  assert.equal(m.vendas[0].valor, 100);
  // Ignorado, e excluído que nunca teve valor: só o id e a situação, que não criam linha.
  assert.deepEqual(m.vendas[3], { fonte: { blingOrderId: 4 }, situacao: "cancelada" });
  assert.deepEqual(m.vendas[4], { fonte: { blingOrderId: 5 }, situacao: "cancelada" });
});

test("`kind` atrasado com a venda já em orders: é paga, e a nova tentativa do Bling não a desfaz", async () => {
  const m = mundo({ pedidos: [pedido(1, { tipo: "pedido", situacaoId: 12 }), pedido(2, { tipo: "ignorado" })] });
  await m.rodar();
  assert.deepEqual(m.vendas.map((v) => [v.situacao, v.valor]), [["paga", 120.5], ["paga", 120.5]]);
});

test("venda que a loja apagou de orders: vale o que o Bling diz, sem o id que não existe", async () => {
  const m = mundo({ orders: {} });
  await m.rodar();
  assert.deepEqual(m.vendas[0].fonte, { blingOrderId: 1 });
  assert.equal(m.vendas[0].valor, 100);
});

test("quem foi esquecida não volta: nem pelo mesmo pedido, nem pela venda ligada depois, nem por pedido antigo do mesmo contato", async () => {
  for (const esquecidas of [
    { pedidos: new Set([1]) },
    { orders: new Set(["o1"]) },
    { contatos: new Map([[1, "2026-12-22T00:00:00+00:00"]]) },
  ]) {
    const m = mundo({ esquecidas });
    await m.rodar();
    assert.deepEqual(m.pessoas, []);
    assert.deepEqual([m.vendas[0].pessoaId, m.vendas[0].telefone], [null, null]);
  }
});

test("compra feita depois de ser esquecida é de uma pessoa nova", async () => {
  const m = mundo({ esquecidas: { contatos: new Map([[1, "2026-12-19T00:00:00+00:00"]]) } });
  await m.rodar();
  assert.equal(m.pessoas.length, 1);
});

test("telefone de enfeite não junta ninguém", async () => {
  const m = mundo({ contatos: [contato(1, { phone: "5511999999999", metaHashes: {} })] });
  await m.rodar();
  assert.deepEqual(m.pessoas, []);
  assert.deepEqual([m.vendas[0].pessoaId, m.vendas[0].telefone], [null, null]);
});

test("o cursor desempata por id e recomeça do mesmo ponto", async () => {
  const mesmo = "2026-12-24T10:00:00.000001+00:00";
  const m = mundo({ pedidos: [pedido(1, { mudouEm: mesmo }), pedido(2, { mudouEm: mesmo }), pedido(3, { mudouEm: mesmo })] });
  await m.rodar(`${mesmo}|1`);
  assert.deepEqual(m.vendas.map((v) => v.fonte), [{ blingOrderId: 2, orderId: "o2" }, { blingOrderId: 3, orderId: "o3" }]);
  assert.equal(m.cursores.at(-1), `${mesmo}|3`);
});

test("cai no meio: o cursor cobre só o que foi gravado, e o erro sobe", async () => {
  const m = mundo({ pedidos: [pedido(1), pedido(2), pedido(3)], falhaNo: { 2: new Error("canceling statement due to statement timeout") } });
  await assert.rejects(m.rodar());
  assert.equal(m.vendas.length, 1);
  assert.deepEqual(m.cursores, [`${pedido(1).mudouEm}|1`]);
});

test("prazo no meio: para e guarda onde parou", async () => {
  const m = mundo({ pedidos: [pedido(1), pedido(2), pedido(3)], prazo: 2 });
  assert.equal((await m.rodar()).feitas, 1);
  assert.deepEqual(m.cursores, [`${pedido(1).mudouEm}|1`]);
});

test("pedido que o banco recusa não trava a fila: é pulado, contado no aviso, e o id fica no log", async (t) => {
  const log = t.mock.method(console, "warn", () => {});
  const m = mundo({ pedidos: [pedido(1), pedido(2)], falhaNo: { 1: new Error("venda_invalida") } });
  assert.deepEqual(await m.rodar(), { feitas: 1, aviso: "1 pedido do Bling não pôde ser lido." });
  assert.equal(m.cursores.at(-1), `${pedido(2).mudouEm}|2`);
  assert.match(String(log.mock.calls[0].arguments[0]), /pedido 1 recusado/);
});

test("conexão que precisa ser refeita: anota, e o que já está guardado entra", async () => {
  const m = mundo({ status: "reconectar" });
  assert.deepEqual(await m.rodar(), { feitas: 1, aviso: "O Bling precisa ser conectado de novo." });
});

test("loja sem Bling: nenhuma leitura de pedido", async () => {
  const m = mundo({ status: null });
  assert.deepEqual(await m.rodar(), { feitas: 0, aviso: null });
  assert.equal(m.buscas.length, 0);
});

test("cursor torto recomeça do início, em vez de travar", async () => {
  const m = mundo();
  await m.rodar("lixo");
  assert.equal(m.buscas[0].depois, null);
});

test("detalhe do pedido: pede ao nascer e na mudança da primeira semana sem código; esquecida e pedido apagado, não", async () => {
  const pede = async (o: Parameters<typeof mundo>[0]) => {
    const m = mundo(o);
    await m.rodar();
    return m.vendas.map((v) => v.detalhePendente);
  };
  assert.deepEqual(await pede({ conhecidas: [] }), [true]);
  assert.deepEqual(await pede({ conhecidas: [[1, null]] }), [true]);
  assert.deepEqual(await pede({ conhecidas: [[1, "codigo"]] }), [undefined], "ausente não mexe no que já esperava");
  const antiga = { o1: { valor: 10, em: new Date("2026-12-10T15:00:00Z"), leadId: null, telefone: TELEFONE } };
  assert.deepEqual(await pede({ conhecidas: [[1, null]], orders: antiga }), [undefined]);
  assert.deepEqual(await pede({ conhecidas: [], orders: antiga }), [true]);
  assert.deepEqual(await pede({ conhecidas: [], esquecidas: { pedidos: new Set([1]) } }), [undefined]);
  assert.deepEqual(await pede({ conhecidas: [], pedidos: [pedido(1, { tipo: "excluido", orderId: null })] }), [undefined]);
});
