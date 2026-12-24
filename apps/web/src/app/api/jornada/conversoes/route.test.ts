import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import type { OpcoesDasConversoes, ResumoDasConversoes } from "@/lib/jornada/conversoes/painel";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET as OPCOES } from "./opcoes/route";
import { GET } from "./route";
import { POST as TESTAR } from "./testar/route";

/** Os avisos de venda na tela, contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const { escritas } = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const MINHA = "loja-b";
const CAMPANHA = "55555555-5555-4555-8555-555555555555";
const linha = (muda: Record<string, unknown> = {}) => ({
  event: "venda", platform: "google", status: "enviado", reason: null, value: "90.00", last_error: null, occurred_at: "2026-12-24T10:00:00Z", ...muda,
});
let fila: ReturnType<typeof linha>[] = [];

const relogio = Date.now;
let janela = 0;
beforeEach(() => {
  const salto = ++janela * 61_000;
  Date.now = () => relogio() + salto;
  chamadas.length = 0;
  papel = "owner";
  fila = [linha(), linha({ platform: "meta", status: "pulado", reason: "sem_dado" })];
  const meu = (dados: () => unknown[]) => (c: Chamada) => ({ status: 200, corpo: c.url.searchParams.get("tenant_id") === `eq.${MINHA}` ? dados() : [] });
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ journey_enabled: true }],
    "GET /rest/v1/journey_sites": [{ conversions: null }],
    "GET /rest/v1/googleads_connections": () => ({ status: 200, corpo: { tenant_id: MINHA, status: "reautorizar", refresh_token_enc: "v1.selado", customer_id: "1000000001" } }),
    "GET /rest/v1/conversion_outbox": meu(() => fila),
    "GET /rest/v1/journey_sources": meu(() => [{ last_error: "Algo: 57014" }]),
    "GET /rest/v1/campaign_groups": meu(() => []),
  };
});

const pedir = (corpo?: unknown) =>
  new Request("http://painel.test/api/jornada/conversoes", {
    method: corpo === undefined ? "GET" : "POST",
    headers: { authorization: "Bearer sessao", "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });

test("GET: o resumo de 7 dias da loja da sessão, sem id de pessoa nem de venda; operador lê", async () => {
  papel = "operator";
  const r = await GET(pedir());
  const corpo = (await r.json()) as ResumoDasConversoes;
  assert.equal(r.status, 200);
  assert.deepEqual([corpo.google, corpo.ligado, corpo.parcial, corpo.notaDaMeta], [{ conexao: "reautorizar", temConta: true }, false, false, null]);
  assert.equal(corpo.avisos.length, 4);
  assert.deepEqual(corpo.avisos[3].google, { aceitas: 1, aguardando: 0, fora: 0 });
  assert.equal(corpo.naoForam[0].motivo, "sem_dado");
  assert.equal(corpo.problema, "O último envio falhou. A Girumo tenta de novo sozinha.");
  assert.ok(Math.abs(Date.parse(corpo.desde) - (new Date().getTime() - 7 * 86_400_000)) < 60_000);
  const [c] = chamadas.filter((x) => x.url.pathname.endsWith("conversion_outbox"));
  assert.equal(c.url.searchParams.get("select"), "event,platform,status,reason,value,last_error,occurred_at");
  assert.equal(c.url.searchParams.get("order"), "occurred_at.desc,id.asc");
  for (const x of chamadas.filter((y) => y.url.pathname.startsWith("/rest/v1/") && !y.url.pathname.endsWith("memberships"))) {
    assert.equal(x.url.searchParams.get("tenant_id"), `eq.${MINHA}`, x.url.pathname);
  }
});

test("GET: lê de 1000 em 1000 e para em 20 páginas, avisando que é parcial", async () => {
  tabelas["GET /rest/v1/conversion_outbox"] = () => ({ status: 200, corpo: Array.from({ length: 1000 }, () => linha()) });
  const corpo = (await (await GET(pedir())).json()) as ResumoDasConversoes;
  assert.equal(corpo.parcial, true);
  const paginas = chamadas.filter((x) => x.url.pathname.endsWith("conversion_outbox"));
  assert.deepEqual([paginas.length, paginas[1].url.searchParams.get("offset"), corpo.avisos[3].google.aceitas], [20, "1000", 20_000]);
});

test("opções e teste pedem permissão de mudar; o teste confere o corpo e nada grava", async () => {
  papel = "operator";
  assert.equal((await OPCOES(pedir())).status, 403);
  assert.equal((await TESTAR(pedir({}))).status, 403);
  papel = "owner";
  const escolha = { yampi_ja_avisa: { meta: false, google: false }, meta_campaign_id: null, google: null };
  for (const corpo of [{}, { conversoes: null }, { conversoes: escolha, codigoDeTeste: "abc" }, { conversoes: escolha, outro: 1 }]) {
    assert.equal((await TESTAR(pedir(corpo))).status, 400, JSON.stringify(corpo));
  }
  const r = await TESTAR(pedir({ conversoes: { ...escolha, meta_campaign_id: CAMPANHA } }));
  assert.equal(r.status, 400);
  assert.deepEqual(escritas(), []);
});

test("opções: sem conexão do Google, sem pixel, e nunca o código de acesso", async () => {
  tabelas["GET /rest/v1/googleads_connections"] = [];
  const r = await OPCOES(pedir());
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()) as OpcoesDasConversoes, { pixels: [], google: { situacao: "sem_conexao", conta: null, acoes: [] } });
});

test("o teto do teste é de 5 por minuto", async () => {
  const status: number[] = [];
  for (let i = 0; i < 6; i++) status.push((await TESTAR(pedir({}))).status);
  assert.deepEqual(status, [400, 400, 400, 400, 400, 429]);
});
