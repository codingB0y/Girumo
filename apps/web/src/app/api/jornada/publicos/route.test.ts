import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { PATCH as ESCOLHER } from "./meta/route";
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
const conta = (id: string, nome: string | null) => ({ platform: "meta", account_id: id, account_name: nome, currency: "BRL", timezone: null, tax_pct: null, included: true, counts: true, status: "ativa", last_sync_at: null, last_error: null });
const respostaDe = (dados: unknown[]) => (c: Chamada) => ({ status: 200, corpo: (c.url.searchParams.get("tenant_id") === `eq.${MINHA}`) ? dados : [] });

const relogio = Date.now;
let janela = 0;
beforeEach(() => {
  const salto = ++janela * 61_000;
  Date.now = () => relogio() + salto;
  chamadas.length = 0;
  papel = "owner";
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ journey_enabled: true, meta_ads_enabled: true }],
    // `maybeSingle`: o corpo é o objeto.
    "GET /rest/v1/journey_sites": () => ({ status: 200, corpo: site({ declarado_em: "2026-12-01T00:00:00Z", termos_google_em: "2026-12-02T00:00:00Z" }) }),
    "GET /rest/v1/googleads_connections": [{ tenant_id: MINHA, status: "ativa", refresh_token_enc: "v1.selado", customer_id: "1000000001" }],
    "GET /rest/v1/meta_ads_connections": respostaDe([{ profile_id: "perfil-secreto", status: "ativa", can_write: true, audience_account: "act_1" }]),
    "PATCH /rest/v1/meta_ads_connections": () => ({ status: 200, corpo: [{ tenant_id: MINHA }] }),
    "GET /rest/v1/ad_accounts": respostaDe([conta("act_1", "Conta Exemplo"), conta("act_2", null), { ...conta("999", "Google"), platform: "google" }]),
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
      meta: null,
    }],
    listaDeclaradaEm: "2026-12-01T00:00:00Z", termosDoGoogleEm: "2026-12-02T00:00:00Z", termosDaMetaEm: null, podeMudar: true,
    meta: { conexao: "pronta", conta: { id: "act_1", nome: "Conta Exemplo" }, contas: [{ id: "act_1", nome: "Conta Exemplo" }, { id: "act_2", nome: null }] },
  });
  assert.doesNotMatch(texto, /777000111|1000000001|TERMS_AND|perfil-secreto/);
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
  for (const corpo of [{ id: "x", plataforma: "google", ligado: true }, { id: LISTA, plataforma: "tiktok", ligado: true }, { id: LISTA, plataforma: "google", ligado: true, tenant_id: "outra" }]) {
    assert.equal((await PATCH(pedir(corpo))).status, 400);
  }
  assert.deepEqual(gravado(), []);
  tabelas["GET /rest/v1/tenant_settings"] = [{ journey_enabled: false }];
  assert.equal((await GET(pedir())).status, 403);
});

const naMeta = (muda: Record<string, unknown> = {}) => ({
  audience_id: LISTA, platform: "meta", enabled: true, external_id: "zer-lista-1", account_ref: "act_1", list_key: "k", status: "pronta", usage: null, matched_pct: 63,
  synced_at: null, last_ok_at: null, last_error: null, ...muda,
});
const lerMeta = async (muda: Record<string, unknown>) => {
  tabelas["GET /rest/v1/audience_syncs"] = respostaDe([naMeta(muda)]);
  return ((await (await GET(pedir())).json()) as PublicosDaLoja).publicos[0].meta;
};

test("GET, Meta: o que falta vira instrução com o endereço, e o código nunca sai", async () => {
  assert.deepEqual(await lerMeta({}), { ligado: true, situacao: "pronta", uso: null, casadosAPartirDe: 63, ultimoEnvio: null, erro: null, pendencia: null, link: null, poucasReconhecidas: false, jaExisteLa: true });
  const termos = await lerMeta({ last_error: "meta termos", status: null, external_id: null });
  assert.deepEqual([termos?.pendencia, termos?.link, termos?.situacao], ["termos", "https://business.facebook.com/ads/manage/customaudiences/tos/?act=1", null]);
  assert.match(termos?.erro ?? "", /aceite os termos/);
  assert.equal((await lerMeta({ last_error: "meta sem_gerenciador" }))?.pendencia, "gerenciador");
  const outro = await lerMeta({ last_error: "meta 2654/1713098", status: "erro" });
  assert.deepEqual([outro?.erro, outro?.pendencia], ["A Meta recusou a lista. Tentamos de novo em algumas horas.", null]);
  // Pequena porque a Meta reconheceu pouco (110 liberadas), ou porque falta gente.
  assert.equal((await lerMeta({ status: "pequena" }))?.poucasReconhecidas, true);
  const semLista = await lerMeta({ status: "pequena", external_id: null });
  assert.deepEqual([semLista?.poucasReconhecidas, semLista?.jaExisteLa], [false, false]);
});

test("GET, Meta: cada situação da conexão, e quem não pode mudar não vê as contas", async () => {
  const linha = { profile_id: "p", status: "ativa", can_write: true, audience_account: "act_1" };
  const como = async (c: Record<string, unknown> | null) => {
    tabelas["GET /rest/v1/meta_ads_connections"] = respostaDe(c ? [{ ...linha, ...c }] : []);
    return ((await (await GET(pedir())).json()) as PublicosDaLoja).meta.conexao;
  };
  assert.deepEqual(
    [await como({}), await como(null), await como({ status: "pendente" }), await como({ can_write: false }), await como({ status: "reautorizar" }), await como({ audience_account: null }), await como({ audience_account: "act_9" })],
    ["pronta", "sem_conexao", "sem_conexao", "so_leitura", "reconectar", "sem_conta", "sem_conta"],
  );
  papel = "operator";
  const { meta, podeMudar } = (await (await GET(pedir())).json()) as PublicosDaLoja;
  assert.deepEqual([meta.conta, meta.contas, podeMudar], [null, [], false]);
  assert.equal((await lerMeta({ last_error: "meta termos" }))?.link, null);
  tabelas["GET /rest/v1/tenant_settings"] = [{ journey_enabled: true, meta_ads_enabled: false }];
  assert.equal(await como({}), "nao_liberada");
});

test("PATCH, Meta: pede os termos, a declaração, a conexão que escreve e a conta; desligar sempre pode", async () => {
  const ligar = async () => { const r = await PATCH(pedir({ id: LISTA, plataforma: "meta", ligado: true })); return [r.status, String((await r.json()).error ?? "")] as const; };
  const consentiu = { declarado_em: "2026-12-01T00:00:00Z", termos_meta_em: "2026-12-02T00:00:00Z" };
  // O aceite do Google não vale para a Meta.
  assert.match((await ligar())[1], /termos de Públicos Personalizados/);
  tabelas["GET /rest/v1/journey_sites"] = site({ termos_meta_em: "2026-12-02T00:00:00Z" });
  assert.match((await ligar())[1], /declare/);
  tabelas["GET /rest/v1/journey_sites"] = site(consentiu);
  tabelas["GET /rest/v1/meta_ads_connections"] = respostaDe([{ profile_id: "p", status: "ativa", can_write: false, audience_account: null }]);
  assert.match((await ligar())[1], /só lê o gasto/);
  tabelas["GET /rest/v1/meta_ads_connections"] = respostaDe([{ profile_id: "p", status: "ativa", can_write: true, audience_account: null }]);
  assert.match((await ligar())[1], /Escolha a conta/);
  assert.deepEqual(gravado(), []);
  // Uma conta só: é ela.
  tabelas["GET /rest/v1/ad_accounts"] = respostaDe([conta("act_2", null)]);
  assert.equal((await ligar())[0], 200);
  const escolha = chamadas.find((c) => c.metodo === "PATCH" && c.url.pathname.endsWith("meta_ads_connections"));
  assert.deepEqual([escolha?.corpo, escolha?.url.searchParams.get("tenant_id")], [{ audience_account: "act_2" }, `eq.${MINHA}`]);
  assert.deepEqual([gravado()[0].platform, gravado()[0].enabled, gravado()[0].tenant_id], ["meta", true, MINHA]);
  tabelas["GET /rest/v1/journey_sites"] = site({});
  assert.equal((await PATCH(pedir({ id: LISTA, plataforma: "meta", ligado: false }))).status, 200);
});

test("PATCH da conta: só uma conta da Meta desta loja, e só quem pode mudar", async () => {
  const escolher = (corpo: unknown) => ESCOLHER(new Request("http://painel.test/api/jornada/publicos/meta", { method: "PATCH", headers: { authorization: "Bearer sessao" }, body: JSON.stringify(corpo) }));
  assert.equal((await escolher({ contaId: "act_2" })).status, 200);
  for (const [corpo, status] of [[{ contaId: "act_9" }, 404], [{ contaId: "999" }, 404], [{ contaId: "a b" }, 400], [{ contaId: "act_1", tenantId: "outra" }, 400]] as const) assert.equal((await escolher(corpo)).status, status);
  papel = "operator";
  assert.equal((await escolher({ contaId: "act_1" })).status, 403);
  assert.equal(chamadas.filter((c) => c.metodo === "PATCH").length, 1);
});

test("PATCH: lista parada não liga, e desligar sempre pode", async () => {
  tabelas["GET /rest/v1/audiences"] = respostaDe([{ id: LISTA, preset: null, name: "Parada", rule: { base: "pagou", dias: 30 }, active: false }]);
  const r = await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: true }));
  assert.deepEqual([r.status, (await r.json()).error], [400, "Essa lista está parada. Volte a atualizar antes de ligar."]);
  assert.deepEqual(gravado(), []);
  assert.equal((await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: false }))).status, 200);
});

// ── A trava do plano (lista de compradoras é do G) ───────────────────────────

/** `lista` = `plan_features`; `"erro"` = só a leitura do plano falha (a da Jornada segue). */
const comPlano = (lista: string[] | null | "erro") => {
  tabelas["GET /rest/v1/tenant_settings"] = (c: Chamada) =>
    lista === "erro" && c.url.searchParams.get("select") === "plan_features"
      ? { status: 500, corpo: { message: "segredo do banco" } }
      : { status: 200, corpo: [{ journey_enabled: true, meta_ads_enabled: true, plan_features: lista === "erro" ? null : lista }] };
};
const leuOPlano = () => chamadas.some((c) => c.url.searchParams.get("select") === "plan_features");
const RECUSA = { code: "fora_do_plano", size: "g", error: "Lista de compradoras vem no plano G." };

test("plano: lista nula e lista com o recurso devolvem o corpo de sempre e ligam", async () => {
  const deSempre = await (await GET(pedir())).text();
  for (const lista of [null, ["audiences"]]) {
    comPlano(lista);
    assert.equal(await (await GET(pedir())).text(), deSempre);
    const r = await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: true }));
    assert.equal(r.status, 200);
    assert.equal("foraDoPlano" in ((await r.json()) as object), false);
  }
});

test("plano sem o recurso: GET avisa, ligar é 403 nas duas plataformas e desligar passa", async () => {
  comPlano([]);
  assert.equal(((await (await GET(pedir())).json()) as PublicosDaLoja).foraDoPlano, "g");
  chamadas.length = 0;
  for (const plataforma of ["google", "meta"]) {
    const r = await PATCH(pedir({ id: LISTA, plataforma, ligado: true }));
    assert.deepEqual([r.status, await r.json()], [403, RECUSA]);
  }
  assert.deepEqual(gravado(), []);
  const r = await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: false }));
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as PublicosDaLoja).foraDoPlano, "g");
  assert.equal(gravado()[0].enabled, false);
});

test("plano ilegível: o 500 de cada rota, sem ligar nada", async (t) => {
  t.mock.method(console, "error", () => {});
  comPlano("erro");
  const lida = await GET(pedir());
  assert.deepEqual([lida.status, (await lida.json()).error], [500, "Não deu para ler os públicos."]);
  const r = await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: true }));
  assert.deepEqual([r.status, (await r.json()).error], [500, "Não deu para mudar o público."]);
  assert.deepEqual(gravado(), []);
  assert.equal(leuOPlano(), true);
});

test("plano ilegível depois de desligar: 200 sem o campo, e desligado", async (t) => {
  t.mock.method(console, "error", () => {});
  comPlano("erro");
  const r = await PATCH(pedir({ id: LISTA, plataforma: "google", ligado: false }));
  assert.equal(r.status, 200);
  assert.equal("foraDoPlano" in ((await r.json()) as object), false);
  assert.equal(gravado()[0].enabled, false);
});
