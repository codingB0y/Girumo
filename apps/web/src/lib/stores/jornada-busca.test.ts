import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { HREF_DA_BUSCA } from "@/lib/jornada/busca/aviso";

import { apagarAvisosDeFonte } from "./jornada-alertas";
import {
  apagarAvisoDaBusca, avisarPerdaDeAcesso, conferirEndereco, dominiosDaLoja, lerBusca, ligarBusca, lojasParaLerBusca, marcarBusca, salvarDia,
} from "./jornada-busca";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const HOST = "loja-exemplo.com.br";
const PROP = `sc-domain:${HOST}`;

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

test("lerBusca: só a loja; sem linha, nulo", async () => {
  respostas = [
    [200, [{ property: PROP, host: HOST, status: "ativa", last_sync_at: null, last_error: null }]],
    [200, []],
  ];
  assert.deepEqual(await lerBusca(LOJA), { propriedade: PROP, host: HOST, status: "ativa", lidaEm: null, aviso: null });
  assert.equal(await lerBusca(LOJA), null);
  assert.equal(chamadas[0].caminho, "organic_properties");
  assert.equal(chamadas[0].busca.get("tenant_id"), `eq.${LOJA}`);
});

test("lojasParaLerBusca: Jornada ligada e endereço ligado, em lotes", async () => {
  const ligadas = Array.from({ length: 101 }, (_, i) => ({ tenant_id: `loja-${i}` }));
  respostas = [[200, ligadas], [200, [{ tenant_id: "loja-7" }]], [200, [{ tenant_id: "loja-100" }]]];
  assert.deepEqual(await lojasParaLerBusca(), ["loja-7", "loja-100"]);
  assert.deepEqual(chamadas.map((c) => c.caminho), ["tenant_settings", "organic_properties", "organic_properties"]);
  assert.equal(chamadas[2].busca.get("tenant_id"), "in.(loja-100)");
});

test("dominiosDaLoja: só lê, e loja sem site não ganha linha", async () => {
  respostas = [[200, [{ allowed_domains: [HOST] }]], [200, []]];
  assert.deepEqual(await dominiosDaLoja(LOJA), [HOST]);
  assert.deepEqual(await dominiosDaLoja(LOJA), []);
  for (const c of chamadas) assert.deepEqual([c.metodo, c.caminho, c.busca.get("tenant_id")], ["GET", "journey_sites", `eq.${LOJA}`]);
});

test("conferir, ligar e salvar o dia: o corpo que as funções do banco esperam", async () => {
  const linhas = [{ pagina: `${HOST}/a`, consulta: "vestido", impressoes: 3, cliques: 1, posicao: 2 }];
  respostas = [[200, "ok"], [200, "outra_loja"], [200, 1]];
  assert.equal(await conferirEndereco(LOJA, HOST), "ok");
  assert.equal(await ligarBusca(LOJA, PROP, HOST), "outra_loja");
  assert.equal(await salvarDia(LOJA, PROP, "2026-12-20", linhas), 1);
  assert.deepEqual(chamadas.map((c) => [c.caminho, c.corpo]), [
    ["rpc/journey_search_check", { p_tenant: LOJA, p_host: HOST }],
    ["rpc/journey_search_claim", { p_tenant: LOJA, p_property: PROP, p_host: HOST }],
    ["rpc/journey_search_save", { p_tenant: LOJA, p_property: PROP, p_dia: "2026-12-20", p_linhas: linhas }],
  ]);
});

test("marcarBusca: só a loja; a leitura só muda quando informada", async () => {
  respostas = [[200, []], [200, []]];
  await marcarBusca(LOJA, PROP, { status: "erro", erro: "x".repeat(300) });
  await marcarBusca(LOJA, PROP, { status: "ativa", erro: null, lidaEm: new Date("2026-12-24T12:00:00Z") });
  for (const c of chamadas) assert.deepEqual([c.metodo, c.caminho, c.busca.get("tenant_id"), c.busca.get("property")], ["PATCH", "organic_properties", `eq.${LOJA}`, `eq.${PROP}`]);
  assert.deepEqual(chamadas.map((c) => c.corpo), [
    { status: "erro", last_error: "x".repeat(200) },
    { status: "ativa", last_error: null, last_sync_at: "2026-12-24T12:00:00.000Z" },
  ]);
});

test("aviso de acesso perdido: um só, e sai pelo endereço dele", async () => {
  respostas = [[200, []], [201, []], [200, [{ href: HREF_DA_BUSCA }]], [200, []]];
  await avisarPerdaDeAcesso(LOJA);
  await avisarPerdaDeAcesso(LOJA);
  await apagarAvisoDaBusca(LOJA);
  assert.deepEqual(chamadas.map((c) => c.metodo), ["GET", "POST", "GET", "DELETE"]);
  const novo = chamadas[1].corpo;
  assert.deepEqual([novo.tenant_id, novo.type, novo.href], [LOJA, "warning", "/painel/resultados/rastreamento#busca-de-graca"]);
  assert.match(String(novo.body), /Search Console/);
  for (const c of [chamadas[0], chamadas[3]]) {
    assert.deepEqual([c.busca.get("tenant_id"), c.busca.get("href")], [`eq.${LOJA}`, `eq.${HREF_DA_BUSCA}`]);
  }
});

test("loja que desliga a Jornada perde também o aviso da busca", async () => {
  respostas = [[200, []], [200, []]];
  await apagarAvisosDeFonte(LOJA);
  assert.ok(chamadas.some((c) => c.busca.get("href")?.includes(HREF_DA_BUSCA)));
});

test("erro do banco sobe só com o código", async () => {
  const erro: [number, unknown] = [400, { code: "22023", message: "propriedade trocada de Loja Exemplo" }];
  respostas = [erro, erro, erro];
  await assert.rejects(salvarDia(LOJA, PROP, "2026-12-20", []), /^Error: journey_search_save: 22023$/);
  await assert.rejects(lerBusca(LOJA), /^Error: organic_properties: 22023$/);
  await assert.rejects(avisarPerdaDeAcesso(LOJA), /^Error: notifications: 22023$/);
});
