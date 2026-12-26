import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

import { ALIAS, CHAVE_SECRETA, ENV, TOKEN, linhaDaConexao, servirYampi, type EstadoYampiFalso, type RespostaFalsa } from "@/test/yampi-falso";

import { DELETE, GET, POST } from "./route";

/**
 * A trava do plano na Yampi (P não conecta). Arquivo à parte do `route.test.ts` porque o teto de 20 tentativas por
 * minuto de todas as lojas é um balde em memória por processo.
 */

const CRIADO = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../../lib/yampi/__fixtures__/webhook-criado.json"), "utf8")) as unknown;
const ENTRADA = { alias: ALIAS, user_token: TOKEN, user_secret_key: CHAVE_SECRETA };

let loja = "loja-b";
let banco: Record<string, RespostaFalsa | RespostaFalsa[]> = {};
let yampi: Record<string, RespostaFalsa | RespostaFalsa[]> = {};
const estado: EstadoYampiFalso = { papel: () => "owner", tenant: () => loja, banco: () => banco, yampi: () => yampi, chamadas: [], chamadasYampi: [], linhaDoTempo: [] };
servirYampi(estado);

beforeEach(() => {
  Object.assign(process.env, ENV);
  loja = "loja-plano";
  banco = {};
  yampi = {};
  estado.chamadas.length = 0;
  estado.chamadasYampi.length = 0;
});

function pedir(metodo: string, corpo?: unknown): Request {
  return new Request("http://girumo.test/api/integracoes/yampi", {
    method: metodo,
    headers: { authorization: "Bearer token-falso", "x-tenant-id": loja, "content-type": "application/json" },
    body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}
const conectando = () => {
  banco = {
    "GET /rest/v1/yampi_connections": [200, []],
    "POST /rest/v1/yampi_connections": [200, [linhaDaConexao({ status: "aviso_desativado", webhook_id: null, webhook_secret: null }, loja)]],
    "PATCH /rest/v1/yampi_connections": [200, [{ tenant_id: loja }]],
  };
  yampi = { "GET /loja-exemplo/orders": [200, { data: [] }], "GET /loja-exemplo/webhooks": [200, { data: [] }], "POST /loja-exemplo/webhooks": [200, CRIADO] };
};

const ajustes = (over: Record<string, unknown>): RespostaFalsa => [200, [{ plan_features: [], recuperar_enabled: false, rastreio_enabled: false, ...over }]];
const RECUSA = { code: "fora_do_plano", size: "m", error: "Yampi vem no plano M." };

test("plano: lista nula e lista com a Yampi devolvem o cartão de sempre e conectam", async () => {
  for (const lista of [null, ["yampi"]]) {
    loja = `loja-plano-${lista ? "com" : "nula"}`;
    conectando();
    banco["GET /rest/v1/tenant_settings"] = ajustes({ plan_features: lista });
    const cartao = await GET(pedir("GET"));
    assert.deepEqual([cartao.status, await cartao.json()], [200, { disponivel: true, conexao: null }]);
    assert.equal((await POST(pedir("POST", ENTRADA))).status, 200);
  }
});

test("plano P sem conexão nem módulo: o cartão avisa e o POST é 403, sem chamar a Yampi nem gravar", async () => {
  banco = { "GET /rest/v1/yampi_connections": [200, []], "GET /rest/v1/tenant_settings": ajustes({}) };
  const cartao = await GET(pedir("GET"));
  assert.deepEqual([cartao.status, await cartao.json()], [200, { disponivel: true, conexao: null, fora_do_plano: "m" }]);
  // Antes do teto e do corpo: corpo ruim também é 403, quantas vezes for.
  for (const corpo of [ENTRADA, "{não é json", ENTRADA, ENTRADA, ENTRADA, ENTRADA, ENTRADA]) {
    const r = await POST(pedir("POST", corpo));
    assert.deepEqual([r.status, await r.json()], [403, RECUSA]);
  }
  assert.equal(estado.chamadasYampi.length, 0);
  assert.equal(estado.chamadas.some((c) => c.metodo !== "GET"), false);
  const lida = estado.chamadas.find((c) => c.url.pathname === "/rest/v1/tenant_settings");
  assert.equal(lida?.url.searchParams.get("tenant_id"), `eq.${loja}`);
});

test("plano P com Recuperar, Rastreio ou conexão: conecta como antes, e o cartão não muda", async () => {
  const casos: Array<[string, () => void]> = [
    ["recuperar", () => { banco["GET /rest/v1/tenant_settings"] = ajustes({ recuperar_enabled: true }); }],
    ["rastreio", () => { banco["GET /rest/v1/tenant_settings"] = ajustes({ rastreio_enabled: true }); }],
    ["conexao", () => {
      banco["GET /rest/v1/tenant_settings"] = ajustes({});
      banco["GET /rest/v1/yampi_connections"] = [200, [linhaDaConexao({ status: "credencial_invalida" }, loja)]];
    }],
  ];
  for (const [nome, preparar] of casos) {
    loja = `loja-plano-${nome}`;
    conectando();
    preparar();
    const cartao = (await (await GET(pedir("GET"))).json()) as Record<string, unknown>;
    assert.equal("fora_do_plano" in cartao, false, nome);
    assert.equal((await POST(pedir("POST", ENTRADA))).status, 200, nome);
  }
});

test("plano ilegível: o 500 da rota, sem chamar a Yampi nem gravar", async (t) => {
  t.mock.method(console, "error", () => {});
  banco = { "GET /rest/v1/yampi_connections": [200, []], "GET /rest/v1/tenant_settings": [500, { message: "segredo do banco" }] };
  const cartao = await GET(pedir("GET"));
  assert.deepEqual([cartao.status, await cartao.json()], [500, { error: "Não foi possível carregar a Yampi." }]);
  const r = await POST(pedir("POST", ENTRADA));
  assert.deepEqual([r.status, await r.json()], [500, { error: "Não foi possível conectar a Yampi." }]);
  assert.equal(estado.chamadasYampi.length, 0);
  assert.equal(estado.chamadas.some((c) => c.metodo !== "GET"), false);
});

test("plano P: desconectar sempre pode", async (t) => {
  t.mock.method(console, "warn", () => {});
  banco = {
    "GET /rest/v1/tenant_settings": ajustes({}),
    "GET /rest/v1/yampi_connections": [200, [linhaDaConexao({}, loja)]],
    "PATCH /rest/v1/yampi_connections": [200, []],
  };
  yampi = { "GET /loja-exemplo/webhooks": [200, { data: [] }] };
  assert.equal((await DELETE(pedir("DELETE"))).status, 200);
  assert.equal(estado.chamadas.some((c) => c.url.pathname === "/rest/v1/tenant_settings"), false);
});
