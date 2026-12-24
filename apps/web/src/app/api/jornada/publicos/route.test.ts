import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET, PATCH } from "./route";

/** As listas na tela e o liga e desliga, contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const MINHA = "loja-b";
const LISTA = "11111111-1111-4111-8111-111111111111";
const site = (consent: Record<string, unknown>) => [{
  tenant_id: MINHA, site_key: "gs_exemplo000000000", allowed_domains: [], checkout_hosts: [], consent, own_keys: [], window_days: 90, custom_funnels: [], muted_alerts: {},
}];
const respostaDe = (dados: unknown[]) => (c: Chamada) => ({ status: 200, corpo: (c.url.searchParams.get("tenant_id") === `eq.${MINHA}`) ? dados : [] });

const relogio = Date.now;
let janela = 0;
beforeEach(() => {
  const salto = ++janela * 61_000;
  Date.now = () => relogio() + salto;
  chamadas.length = 0;
  papel = "owner";
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ journey_enabled: true }],
    // `maybeSingle`: o corpo é o objeto.
    "GET /rest/v1/journey_sites": () => ({ status: 200, corpo: site({ declarado_em: "2026-12-01T00:00:00Z", termos_google_em: "2026-12-02T00:00:00Z" }) }),
    "GET /rest/v1/googleads_connections": [{ tenant_id: MINHA, status: "ativa", refresh_token_enc: "v1.selado", customer_id: "1000000001" }],
    "GET /rest/v1/audiences": respostaDe([{ id: LISTA, preset: "no_grupo", name: "Já está no grupo", rule: { base: "no_grupo", dias: 1 }, use: "fora", active: true, people_count: 120, allowed_count: 110, counted_at: "2026-12-24T00:00:00Z" }]),
    "GET /rest/v1/audience_syncs": respostaDe([{
      audience_id: LISTA, platform: "google", enabled: true, external_id: "777000111", account_ref: "1000000001", list_key: "k", status: "erro", usage: "so_excluir", matched_pct: 41,
      synced_at: null, last_ok_at: null, last_error: "google TERMS_AND_CONDITIONS_NOT_SIGNED",
    }]),
    "POST /rest/v1/audience_syncs": () => ({ status: 201 }),
  };
});

const pedir = (corpo?: unknown) =>
  new Request("http://painel.test/api/jornada/publicos", {
    method: corpo === undefined ? "GET" : "PATCH",
    headers: { authorization: "Bearer sessao", "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
const gravado = () => chamadas.filter((c) => c.metodo !== "GET" && c.url.pathname.startsWith("/rest/v1/audience")).map((c) => c.corpo as Record<string, unknown>);

test("GET: só números e frases, nunca a conta, o id da lista nem o código do erro", async () => {
  const r = await GET(pedir());
  const texto = await r.text();
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(texto) as PublicosDaLoja, {
    publicos: [{
      id: LISTA, pronta: "no_grupo", nome: "Já está no grupo", regra: { base: "no_grupo", dias: 1 }, uso: "fora", ativa: true, achadas: 120, liberadas: 110, contadaEm: "2026-12-24T00:00:00Z",
      google: { ligado: true, situacao: "erro", uso: "so_excluir", casadosAPartirDe: 41, ultimoEnvio: null, erro: "A conta do Google Ads ainda não aceitou os termos de listas de clientes." },
    }],
    listaDeclaradaEm: "2026-12-01T00:00:00Z", termosDoGoogleEm: "2026-12-02T00:00:00Z", podeMudar: true,
  });
  assert.doesNotMatch(texto, /777000111|1000000001|TERMS_AND/);
  for (const c of chamadas.filter((x) => x.url.pathname.includes("audience"))) assert.equal(c.url.searchParams.get("tenant_id"), `eq.${MINHA}`);
});

test("PATCH: liga na loja da sessão, com quem ligou, e nada vai ao Google daqui", async (t) => {
  const fora = t.mock.method(console, "error", () => {});
  const r = await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: true }));
  assert.equal(r.status, 200);
  const [linha] = gravado();
  assert.deepEqual([linha.tenant_id, linha.audience_id, linha.platform, linha.enabled, linha.enabled_by, linha.synced_at], [MINHA, LISTA, "google", true, "usuario-1", null]);
  assert.equal(fora.mock.callCount(), 0);
  chamadas.length = 0;
  assert.equal((await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: false }))).status, 200);
  assert.deepEqual([gravado()[0].enabled, "synced_at" in gravado()[0], "enabled_by" in gravado()[0]], [false, false, false]);
});

test("PATCH: sem os termos, sem o Google ou sem a conta, não liga; desligar sempre pode", async () => {
  const ligar = async () => { const r = await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: true })); return [r.status, (await r.json()).error]; };
  const conexao = tabelas["GET /rest/v1/googleads_connections"];
  tabelas["GET /rest/v1/googleads_connections"] = [];
  assert.equal((await ligar())[1], "O Google Ads não está conectado. Conecte em Chat do site e tente de novo.");
  tabelas["GET /rest/v1/googleads_connections"] = [{ ...(conexao as object[])[0], status: "reautorizar" }];
  assert.match(String((await ligar())[1]), /não está conectado/);
  tabelas["GET /rest/v1/googleads_connections"] = [{ ...(conexao as object[])[0], customer_id: null }];
  assert.equal((await ligar())[1], "Escolha a conta do Google Ads em Chat do site e tente de novo.");
  tabelas["GET /rest/v1/journey_sites"] = site({ termos_google_em: "2026-12-02T00:00:00Z" });
  assert.deepEqual(await ligar(), [400, "Antes de ligar, declare que a loja pode usar a lista de clientes em anúncios."]);
  tabelas["GET /rest/v1/journey_sites"] = site({});
  assert.deepEqual(await ligar(), [400, "Antes de ligar, aceite os termos do Google para listas de clientes."]);
  assert.deepEqual(gravado(), []);
  assert.equal((await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: false }))).status, 200);
});

test("PATCH: papel sem permissão, lista de outra loja e corpo torto não gravam nada", async () => {
  papel = "operator";
  assert.equal((await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: true }))).status, 403);
  papel = "owner";
  tabelas["GET /rest/v1/audiences"] = [];
  assert.equal((await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: true }))).status, 404);
  for (const corpo of [{ id: "x", plataforma: "google", ligado: true }, { id: LISTA, plataforma: "meta", ligado: true }, { id: LISTA, plataforma: "google", ligado: true, tenant_id: "outra" }]) {
    assert.equal((await PATCH(pedir(corpo))).status, 400);
  }
  assert.deepEqual(gravado(), []);
  tabelas["GET /rest/v1/tenant_settings"] = [{ journey_enabled: false }];
  assert.equal((await GET(pedir())).status, 403);
});

test("PATCH: lista parada não liga, e desligar sempre pode", async () => {
  tabelas["GET /rest/v1/audiences"] = respostaDe([{ id: LISTA, preset: null, name: "Parada", rule: { base: "pagou", dias: 30 }, active: false }]);
  const r = await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: true }));
  assert.deepEqual([r.status, (await r.json()).error], [400, "Essa lista está parada. Volte a atualizar antes de ligar."]);
  assert.deepEqual(gravado(), []);
  assert.equal((await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: false }))).status, 200);
});
