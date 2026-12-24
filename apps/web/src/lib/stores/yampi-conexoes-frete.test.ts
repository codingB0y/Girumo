import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { ENV, TENANT, linhaDaConexao, servirYampi, type EstadoYampiFalso, type RespostaFalsa } from "@/test/yampi-falso";

import { lerPedidoDeFrete, salvarConexaoYampi, salvarPedidoDeFrete } from "./yampi-conexoes";

let banco: Record<string, RespostaFalsa | RespostaFalsa[]> = {};
const estado: EstadoYampiFalso = { papel: () => "owner", banco: () => banco, yampi: () => ({}), chamadas: [], chamadasYampi: [], linhaDoTempo: [] };
servirYampi(estado);

beforeEach(() => {
  Object.assign(process.env, ENV);
  banco = {};
  estado.chamadas.length = 0;
});

const ROTA = "/rest/v1/yampi_connections";
const patches = () => estado.chamadas.filter((c) => c.metodo === "PATCH");

test("lê o pedido de referência só da própria loja; bigint em texto vira número; vazio é null", async () => {
  banco = { [`GET ${ROTA}`]: [[200, [{ quote_order_id: "760000001" }]], [200, [{ quote_order_id: null }]], [200, []]] };
  assert.equal(await lerPedidoDeFrete(TENANT), 760000001);
  assert.equal(await lerPedidoDeFrete(TENANT), null);
  assert.equal(await lerPedidoDeFrete(TENANT), null);
  assert.equal(estado.chamadas[0].url.searchParams.get("tenant_id"), `eq.${TENANT}`);
});

test("salvar filtra loja, token e conexão viva; limpar apaga os dois campos", async () => {
  banco = { [`PATCH ${ROTA}`]: [[200, [{ tenant_id: TENANT }]], [200, []]] };
  assert.equal(await salvarPedidoDeFrete(TENANT, "v1.a.b.c", 760000001), true);
  assert.equal(await salvarPedidoDeFrete(TENANT, "v1.a.b.c", null), false);
  const [um, dois] = patches();
  assert.equal(um.url.searchParams.get("tenant_id"), `eq.${TENANT}`);
  assert.equal(um.url.searchParams.get("user_token"), "eq.v1.a.b.c");
  assert.match(um.url.searchParams.get("status") ?? "", /^in\./);
  assert.equal((um.corpo as { quote_order_id: number }).quote_order_id, 760000001);
  assert.ok((um.corpo as { quote_checked_at: string }).quote_checked_at);
  assert.deepEqual(dois.corpo, { quote_order_id: null, quote_checked_at: null });
});

test("conectar outra conta Yampi limpa o pedido de referência; a mesma conta não", async () => {
  banco = { [`PATCH ${ROTA}`]: [200, []], [`POST ${ROTA}`]: [201, [linhaDaConexao()]] };
  await salvarConexaoYampi(TENANT, { alias: "outra-loja", userTokenSelado: "v1.a.b.c", userSecretKeySelado: "v1.a.b.d" });
  const [limpeza] = patches();
  assert.deepEqual(limpeza.corpo, { quote_order_id: null, quote_checked_at: null });
  assert.equal(limpeza.url.searchParams.get("tenant_id"), `eq.${TENANT}`);
  // só as linhas de outra conta: na mesma, o filtro não acha nada e o upsert não toca nas colunas
  assert.equal(limpeza.url.searchParams.get("alias"), "neq.outra-loja");
  const upsert = estado.chamadas.find((c) => c.metodo === "POST");
  assert.equal("quote_order_id" in (upsert?.corpo as object), false);
});
