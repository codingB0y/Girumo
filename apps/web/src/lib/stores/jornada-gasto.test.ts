import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import type { LinhaDeGasto } from "@/lib/jornada/gasto/casar";

import {
  apontarNome, aprenderNomes, contasDeAnuncio, gravarGasto, incluirConta, lojasParaLerGasto, marcarConta, marcarLeitura, palavrasDosCliques, salvarConta,
} from "./jornada-gasto";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const CONTA = "1000000001";

type Chamada = { metodo: string; caminho: string; busca: URLSearchParams; corpo: Record<string, unknown> };
let chamadas: Chamada[] = [];
let respostas: [number, unknown][] = [];

const servidor = createServer((req, res) => {
  let corpo = "";
  req.on("data", (d) => (corpo += d));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://x");
    chamadas.push({ metodo: req.method ?? "", caminho: url.pathname.replace("/rest/v1/", ""), busca: url.searchParams, corpo: corpo ? JSON.parse(corpo) : {} });
    const [status, dados] = respostas.shift() ?? [500, { message: "sem resposta combinada" }];
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(dados));
  });
});
before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
});
after(() => servidor.close());
beforeEach(() => {
  chamadas = [];
  respostas = [];
});

const LINHA: LinhaDeGasto = {
  dia: "2026-12-20", campanha: { id: "1", nome: "Verão", situacao: "ENABLED" }, conjunto: null, anuncio: null,
  custo: -0.01, impressoes: 3, cliques: 1, perdidoPorVerba: 12.35,
};
const JANELA = { contaId: CONTA, de: "2026-12-18", ate: "2026-12-24" };

test("palavrasDosCliques: só a loja, sem repetir, em lotes de 100, e gclid fora do formato nem vai", async () => {
  const ids = Array.from({ length: 150 }, (_, i) => `gclid-${i}`);
  const linha = (gclid: string) => ({ gclid, keyword: "vestido", campaign_id: "1", adset_id: "2", ad_id: null });
  respostas = [[200, [linha("gclid-0")]], [200, [linha("gclid-149")]]];
  const r = await palavrasDosCliques(LOJA, [...ids, ...ids, "a,b", 'x"y', "", "z".repeat(501)]);
  assert.deepEqual([...r.keys()], ["gclid-0", "gclid-149"]);
  assert.deepEqual(r.get("gclid-0"), { palavra: "vestido", campanhaId: "1", conjuntoId: "2", anuncioId: "" });
  assert.deepEqual(chamadas.map((c) => c.busca.get("gclid")?.split(",").length), [100, 50]);
  for (const c of chamadas) {
    assert.equal(c.busca.get("tenant_id"), `eq.${LOJA}`);
    assert.equal(c.busca.get("keyword"), "not.is.null");
  }
});

test("palavrasDosCliques: gclid comprido encolhe o lote, e lista vazia não consulta", async () => {
  respostas = [[200, []], [200, []]];
  await palavrasDosCliques(LOJA, Array.from({ length: 30 }, (_, i) => `${i}`.padEnd(500, "x")));
  assert.equal(chamadas.length, 2);
  assert.equal((await palavrasDosCliques(LOJA, [])).size, 0);
  assert.equal(chamadas.length, 2);
});

test("gravarGasto com janela: o corpo que journey_spend_save espera; sem linha, limpa a janela", async () => {
  respostas = [[200, 1], [200, 0]];
  await gravarGasto(LOJA, "google", [LINHA], JANELA);
  await gravarGasto(LOJA, "google", [], JANELA);
  assert.deepEqual(chamadas.map((c) => c.caminho), ["rpc/journey_spend_save", "rpc/journey_spend_save"]);
  const fixo = { p_tenant: LOJA, p_platform: "google", p_account: CONTA, p_de: "2026-12-18", p_ate: "2026-12-24" };
  assert.deepEqual(chamadas[0].corpo, {
    ...fixo,
    p_linhas: [{
      dia: "2026-12-20", custo: -0.01, impressoes: 3, cliques: 1, perdido: 12.35,
      campanha: { id: "1", nome: "Verão", situacao: "ENABLED" }, conjunto: null, anuncio: null,
    }],
  });
  assert.deepEqual(chamadas[1].corpo, { ...fixo, p_linhas: [] });
});

test("gravarGasto sem janela: usa a única conta da loja; com nenhuma ou duas, lança sem gravar", async () => {
  respostas = [[200, [{ account_id: CONTA }]], [200, 1]];
  await gravarGasto(LOJA, "meta", [LINHA]);
  assert.equal(chamadas[0].busca.get("tenant_id"), `eq.${LOJA}`);
  assert.equal(chamadas[0].busca.get("platform"), "eq.meta");
  assert.deepEqual([chamadas[1].corpo.p_account, chamadas[1].corpo.p_de, chamadas[1].corpo.p_ate], [CONTA, null, null]);
  for (const contas of [[], [{ account_id: "1" }, { account_id: "2" }]]) {
    chamadas = [];
    respostas = [[200, contas]];
    await assert.rejects(gravarGasto(LOJA, "meta", [LINHA]), /^Error: ad_accounts: sem código$/);
    assert.equal(chamadas.length, 1);
  }
});

test("salvarConta volta a conta para ativa e nunca manda o imposto", async () => {
  respostas = [[201, []]];
  await salvarConta(LOJA, "google", { id: CONTA, nome: "Loja Exemplo", moeda: "BRL", fuso: "America/Sao_Paulo" });
  assert.equal(chamadas[0].busca.get("on_conflict"), "tenant_id,platform,account_id");
  assert.deepEqual(chamadas[0].corpo, {
    tenant_id: LOJA, platform: "google", account_id: CONTA, account_name: "Loja Exemplo", currency: "BRL",
    timezone: "America/Sao_Paulo", status: "ativa", last_error: null,
  });
});

test("marcarConta e marcarLeitura: só a loja e a plataforma; sem conta, todas as da plataforma", async () => {
  respostas = [[200, []], [200, []], [200, []]];
  await marcarConta(LOJA, "google", null, { status: "reautorizar", erro: "x".repeat(300) });
  await marcarConta(LOJA, "google", CONTA, { status: "erro", erro: null });
  await marcarLeitura(LOJA, "google", CONTA, new Date("2026-12-24T12:00:00Z"));
  for (const c of chamadas) {
    assert.deepEqual([c.metodo, c.caminho, c.busca.get("tenant_id"), c.busca.get("platform")], ["PATCH", "ad_accounts", `eq.${LOJA}`, "eq.google"]);
  }
  assert.deepEqual(chamadas.map((c) => c.busca.get("account_id")), [null, `eq.${CONTA}`, `eq.${CONTA}`]);
  assert.deepEqual(chamadas[0].corpo, { status: "reautorizar", last_error: "x".repeat(200) });
  assert.deepEqual(chamadas[2].corpo, { last_sync_at: "2026-12-24T12:00:00.000Z" });
});

test("contasDeAnuncio: fora de real ou de São Paulo não soma, e diz por quê", async () => {
  const conta = (o: object) => ({
    platform: "google", account_id: CONTA, account_name: "Loja Exemplo", currency: "BRL", timezone: "America/Sao_Paulo", tax_pct: 13.83,
    included: true, counts: true, status: "ativa", last_sync_at: null, last_error: null, ...o,
  });
  respostas = [[200, [conta({}), conta({ currency: "USD", tax_pct: null, counts: false }), conta({ timezone: "America/New_York", counts: false }),
    conta({ currency: null, counts: false }), conta({ included: false, counts: false }), conta({ timezone: "America/Bahia" })]]];
  const r = await contasDeAnuncio(LOJA);
  assert.equal(chamadas[0].busca.get("tenant_id"), `eq.${LOJA}`);
  assert.deepEqual(r[0], {
    plataforma: "google", id: CONTA, nome: "Loja Exemplo", moeda: "BRL", fuso: "America/Sao_Paulo", impostoPct: 13.83, status: "ativa",
    ultimaLeitura: null, erro: null, incluida: true, somaNoTotal: true, aviso: null,
  });
  assert.deepEqual(r.map((c) => c.somaNoTotal), [true, false, false, false, false, true]);
  assert.equal(r[1].aviso, "Esta conta está em USD. O gasto dela fica guardado e não entra na soma.");
  assert.equal(r[2].aviso, "Esta conta está no fuso America/New_York. O gasto dela fica guardado e não entra na soma.");
  assert.equal(r[3].aviso, "Esta conta está sem moeda ou sem fuso. O gasto dela fica guardado e não entra na soma.");
  assert.equal(r[4].aviso, "Esta conta está fora da soma. O gasto dela fica guardado.");
  assert.equal(r[5].aviso, null);
});

test("lojasParaLerGasto: Jornada ligada e conta do Google escolhida; nenhuma ligada, uma leitura só", async () => {
  const ligadas = Array.from({ length: 101 }, (_, i) => ({ tenant_id: `loja-${i}` }));
  respostas = [[200, ligadas], [200, [{ tenant_id: "loja-7" }]], [200, [{ tenant_id: "loja-100" }]]];
  assert.deepEqual(await lojasParaLerGasto(), ["loja-7", "loja-100"]);
  assert.deepEqual(chamadas.map((c) => c.caminho), ["tenant_settings", "googleads_connections", "googleads_connections"]);
  assert.equal(chamadas[1].busca.get("customer_id"), "not.is.null");
  assert.match(chamadas[2].busca.get("tenant_id") ?? "", /^in\.\(loja-100\)$/);
  chamadas = [];
  respostas = [[200, []]];
  assert.deepEqual(await lojasParaLerGasto(), []);
  assert.equal(chamadas.length, 1);
});

test("erro do banco sobe só com o código", async () => {
  const erro: [number, unknown] = [400, { code: "22023", message: "gasto invalido de Loja Exemplo" }];
  respostas = [erro, erro, erro];
  await assert.rejects(gravarGasto(LOJA, "google", [LINHA], JANELA), /^Error: journey_spend_save: 22023$/);
  await assert.rejects(palavrasDosCliques(LOJA, ["g"]), /^Error: google_click_keywords: 22023$/);
  await assert.rejects(contasDeAnuncio(LOJA), /^Error: ad_accounts: 22023$/);
});

test("incluirConta mexe só naquela conta da loja; apontarNome liga e desfaz", async () => {
  respostas = [[200, []], [200, null], [200, null]];
  await incluirConta(LOJA, "google", CONTA, false);
  assert.deepEqual(chamadas[0].corpo, { included: false });
  assert.deepEqual([chamadas[0].busca.get("tenant_id"), chamadas[0].busca.get("account_id")], [`eq.${LOJA}`, `eq.${CONTA}`]);
  await apontarNome(LOJA, "Kit", { plataforma: "google", id: "14" });
  await apontarNome(LOJA, "Kit", null);
  assert.equal(chamadas[1].caminho, "rpc/journey_spend_pick");
  assert.deepEqual(chamadas.slice(1).map((c) => c.corpo), [
    { p_tenant: LOJA, p_platform: "google", p_id: "14", p_name: "Kit" },
    { p_tenant: LOJA, p_platform: null, p_id: null, p_name: "Kit" },
  ]);
});

test("aprenderNomes: só desta loja, devolve quantas campanhas mudaram, e o erro sobe só com o código", async () => {
  respostas = [[200, 3], [400, { code: "22023", message: "loja invalida Loja Exemplo" }]];
  assert.equal(await aprenderNomes(LOJA), 3);
  assert.deepEqual(chamadas.map((c) => [c.caminho, c.corpo]), [["rpc/journey_click_names", { p_tenant: LOJA }]]);
  await assert.rejects(aprenderNomes(LOJA), /^Error: journey_click_names: 22023$/);
});

test("salvarConta: moeda ou fuso que não veio não apaga o que já se sabe", async () => {
  respostas = [[201, null]];
  await salvarConta(LOJA, "meta", { id: "act_1", nome: "Conta", moeda: null, fuso: null });
  assert.deepEqual(Object.keys(chamadas[0].corpo).sort(), ["account_id", "account_name", "last_error", "platform", "status", "tenant_id"]);
});
