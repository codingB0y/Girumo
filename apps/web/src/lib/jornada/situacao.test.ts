import assert from "node:assert/strict";
import { test } from "node:test";

import { SITUACAO } from "@/lib/bling/classificar";

import { situacaoDaYampi, situacaoDoBling } from "./situacao";

test("Bling: venda paga, pedido aberto, cancelado e excluído cancelam, ignorado não cria venda", () => {
  assert.deepEqual(situacaoDoBling("venda", SITUACAO.ATENDIDO), { situacao: "paga", cria: true });
  assert.deepEqual(situacaoDoBling("pedido", SITUACAO.EM_ABERTO), { situacao: "aberta", cria: true });
  assert.deepEqual(situacaoDoBling("pedido", null), { situacao: "aberta", cria: true });
  assert.deepEqual(situacaoDoBling("pedido", SITUACAO.CANCELADO), { situacao: "cancelada", cria: true });
  assert.deepEqual(situacaoDoBling("excluido", null), { situacao: "cancelada", cria: true });
  assert.deepEqual(situacaoDoBling("ignorado", SITUACAO.EM_DIGITACAO), { situacao: "cancelada", cria: false });
});

test("Yampi: a tabela do índice, alias por alias", () => {
  const tabela = {
    paga: ["paid", "handling_products", "invoiced", "ready_for_shipping", "on_carriage", "ready_for_pickup", "shipment_exception", "delivered"],
    aberta: ["created", "waiting_payment", "authorized"],
    cancelada: ["cancelled", "refused"],
  };
  for (const [situacao, aliases] of Object.entries(tabela)) {
    for (const alias of aliases) assert.deepEqual(situacaoDaYampi(alias), { situacao, conhecida: true }, alias);
  }
});

test("Yampi: alias desconhecido, vazio ou nome de Object.prototype fica aberta e avisa", () => {
  for (const alias of ["novidade", "", null, "constructor", "toString", "PAID"]) {
    assert.deepEqual(situacaoDaYampi(alias), { situacao: "aberta", conhecida: false }, String(alias));
  }
});
