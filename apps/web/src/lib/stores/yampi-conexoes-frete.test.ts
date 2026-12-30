import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { ENV, TENANT, linhaDaConexao, servirYampi, type EstadoYampiFalso, type RespostaFalsa } from "@/test/yampi-falso";

import { guardarMotivoDoFrete, lerPedidoDeFrete, salvarConexaoYampi, salvarPedidoDeFrete } from "./yampi-conexoes";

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

test("salvar filtra loja, token e conexão viva; limpar apaga os dois campos, e o motivo da recusa sai nos dois casos", async () => {
  banco = { [`PATCH ${ROTA}`]: [[200, [{ tenant_id: TENANT }]], [200, []]] };
  assert.equal(await salvarPedidoDeFrete(TENANT, "v1.a.b.c", 760000001), true);
  assert.equal(await salvarPedidoDeFrete(TENANT, "v1.a.b.c", null), false);
  const [um, dois] = patches();
  assert.equal(um.url.searchParams.get("tenant_id"), `eq.${TENANT}`);
  assert.equal(um.url.searchParams.get("user_token"), "eq.v1.a.b.c");
  assert.match(um.url.searchParams.get("status") ?? "", /^in\./);
  assert.equal((um.corpo as { quote_order_id: number }).quote_order_id, 760000001);
  assert.ok((um.corpo as { quote_checked_at: string }).quote_checked_at);
  assert.deepEqual([(um.corpo as Record<string, unknown>).quote_error, (um.corpo as Record<string, unknown>).quote_error_at], [null, null]);
  assert.deepEqual(dois.corpo, { quote_order_id: null, quote_checked_at: null, quote_error: null, quote_error_at: null });
});

test("o motivo da recusa: só na loja e no pedido que foi consultado; o acerto só escreve se havia um", async () => {
  banco = { [`PATCH ${ROTA}`]: [200, []] };
  const antes = Date.now();
  await guardarMotivoDoFrete(TENANT, 760000001, "HTTP 422: Pedido cancelado.");
  await guardarMotivoDoFrete(TENANT, 760000001, null);
  const [recusou, saiu] = patches();
  for (const p of [recusou, saiu]) {
    assert.deepEqual([p.url.searchParams.get("tenant_id"), p.url.searchParams.get("quote_order_id")], [`eq.${TENANT}`, "eq.760000001"]);
  }
  const { quote_error, quote_error_at, ...resto } = recusou.corpo as Record<string, string>;
  assert.deepEqual([quote_error, resto], ["HTTP 422: Pedido cancelado.", {}]);
  assert.ok(Date.parse(quote_error_at) >= antes);
  assert.equal(recusou.url.searchParams.get("quote_error"), null);
  assert.deepEqual(saiu.corpo, { quote_error: null, quote_error_at: null });
  assert.equal(saiu.url.searchParams.get("quote_error"), "not.is.null");
  banco = { [`PATCH ${ROTA}`]: [500, { message: "caiu" }] };
  await assert.rejects(guardarMotivoDoFrete(TENANT, 760000001, null), /caiu/);
});

test("conectar outra conta Yampi limpa o pedido de referência no mesmo upsert; a mesma conta e a primeira não", async () => {
  const upsert = async (antes: unknown[], alias: string) => {
    estado.chamadas.length = 0;
    banco = { [`GET ${ROTA}`]: [200, antes], [`POST ${ROTA}`]: [201, [linhaDaConexao()]] };
    await salvarConexaoYampi(TENANT, { alias, userTokenSelado: "v1.a.b.c", userSecretKeySelado: "v1.a.b.d" });
    assert.equal(patches().length, 0);
    return estado.chamadas.find((c) => c.metodo === "POST")?.corpo as Record<string, unknown>;
  };
  const trocou = await upsert([linhaDaConexao()], "outra-loja");
  assert.deepEqual([trocou.quote_order_id, trocou.quote_checked_at], [null, null]);
  // Credencial nova: o motivo guardado era da outra, mesmo na mesma conta.
  for (const antes of [[linhaDaConexao()], []]) {
    const mesma = await upsert(antes, "loja-exemplo");
    assert.deepEqual([mesma.quote_error, mesma.quote_error_at], [null, null]);
  }
  assert.equal("quote_order_id" in (await upsert([linhaDaConexao()], "loja-exemplo")), false);
  assert.equal("quote_order_id" in (await upsert([], "loja-exemplo")), false);
});
