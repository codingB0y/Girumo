import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { DELETE, PATCH } from "./[id]/route";
import { POST as CONTAR } from "./contar/route";
import { POST } from "./route";

/** Montar, contar, mudar, parar e apagar listas, contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const { escritas, doBanco } = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const MINHA = "loja-b";
const PRONTA = "11111111-1111-4111-8111-111111111111";
const MINHA_LISTA = "22222222-2222-4222-8222-222222222222";
const REGRA = { base: "pagou", dias: 90 };
const lista = (id: string, preset: string | null, name: string, rule: object = REGRA) => ({
  id, preset, name, rule, use: "volta", active: true, people_count: 12, allowed_count: 10, counted_at: "2026-12-24T00:00:00Z",
});
const site = [{ tenant_id: MINHA, site_key: "gs_exemplo000000000", allowed_domains: [], checkout_hosts: [], consent: {}, own_keys: [], window_days: 90, custom_funnels: [], muted_alerts: {} }];

const relogio = Date.now;
let janela = 0;
let listas: ReturnType<typeof lista>[] = [];
let envios: Record<string, unknown>[] = [];
beforeEach(() => {
  const salto = ++janela * 61_000;
  Date.now = () => relogio() + salto;
  chamadas.length = 0;
  papel = "owner";
  listas = [lista(PRONTA, "no_grupo", "Já está no grupo"), lista(MINHA_LISTA, null, "Clientes de Março")];
  envios = [];
  const doTenant = <T>(dados: () => T[]) => (c: Chamada) => {
    const id = c.url.searchParams.get("id") ?? c.url.searchParams.get("audience_id");
    const meus = c.url.searchParams.get("tenant_id") === `eq.${MINHA}` ? dados() : [];
    return { status: 200, corpo: id ? meus.filter((l) => `eq.${(l as { id?: string; audience_id?: string }).audience_id ?? (l as { id?: string }).id}` === id) : meus };
  };
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ journey_enabled: true }],
    "GET /rest/v1/journey_sites": () => ({ status: 200, corpo: site }),
    "GET /rest/v1/audiences": doTenant(() => listas),
    "GET /rest/v1/audience_syncs": doTenant(() => envios),
    "POST /rest/v1/audiences": () => ({ status: 201 }),
    "PATCH /rest/v1/audiences": () => ({ status: 204 }),
    "PATCH /rest/v1/audience_syncs": () => ({ status: 204 }),
    "DELETE /rest/v1/audience_syncs": () => ({ status: 204 }),
    "DELETE /rest/v1/audiences": () => ({ status: 204 }),
    "POST /rest/v1/rpc/audience_people": () => ({ status: 200, corpo: [{ person_id: "p" }], contentRange: "0-0/437" }),
  };
});

const pedir = (metodo: string, corpo?: unknown) =>
  new Request("http://painel.test/api/jornada/publicos", {
    method: metodo,
    headers: { authorization: "Bearer sessao", "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
const de = (id: string) => ({ params: Promise.resolve({ id }) });
const corpos = () => escritas().map((c) => [c.metodo, c.url.pathname.replace("/rest/v1/", ""), c.corpo] as [string, string, Record<string, unknown>]);
const frase = async (r: Response) => [r.status, ((await r.json()) as { error: string }).error];

test("POST: grava a lista montada na loja da sessão, sem preset, e devolve as listas", async () => {
  const r = await POST(pedir("POST", { nome: "  Quem comprou  ", regra: REGRA, uso: "fora" }));
  assert.equal(r.status, 201);
  assert.equal(((await r.json()) as PublicosDaLoja).publicos.length, 2);
  assert.deepEqual(corpos(), [["POST", "audiences", { tenant_id: MINHA, name: "Quem comprou", rule: REGRA, use: "fora" }]]);
});

test("POST: nome repetido (maiúscula e acento não contam) → 409, e a 31ª montada → 400", async () => {
  for (const nome of ["clientes de marco", "CLIENTES DE MARÇO", "ja esta no grupo"]) {
    assert.deepEqual(await frase(await POST(pedir("POST", { nome, regra: REGRA, uso: "volta" }))), [409, "Já existe um público com esse nome."], nome);
  }
  listas = [listas[0], ...Array.from({ length: 30 }, (_, i) => lista(`33333333-3333-4333-8333-${String(i).padStart(12, "0")}`, null, `Lista ${i}`))];
  const [status, texto] = await frase(await POST(pedir("POST", { nome: "Mais uma", regra: REGRA, uso: "volta" })));
  assert.equal(status, 400);
  assert.match(String(texto), /30 públicos/);
  assert.deepEqual(escritas(), []);
});

test("POST: corpo torto e papel sem permissão não gravam", async () => {
  for (const corpo of [
    { nome: "", regra: REGRA, uso: "volta" }, { nome: "x".repeat(81), regra: REGRA, uso: "volta" }, { nome: "a", regra: { base: "nada", dias: 1 }, uso: "volta" },
    { nome: "a", regra: REGRA, uso: "outro" }, { nome: "a", regra: REGRA, uso: "volta", preset: "pagou" }, { nome: "a\u0000", regra: REGRA, uso: "volta" },
  ]) assert.equal((await POST(pedir("POST", corpo))).status, 400, JSON.stringify(corpo));
  papel = "operator";
  assert.equal((await POST(pedir("POST", { nome: "a", regra: REGRA, uso: "volta" }))).status, 403);
  assert.deepEqual(escritas(), []);
});

test("contar: só o número, com a loja da sessão, sem linha e sem pedir telefone", async () => {
  const r = await CONTAR(pedir("POST", { regra: REGRA }));
  assert.deepEqual([r.status, await r.json()], [200, { achadas: 437 }]);
  const [c] = doBanco().filter((x) => x.url.pathname.endsWith("/rpc/audience_people"));
  assert.deepEqual(c.corpo, { p_tenant: MINHA, p_regra: REGRA });
  assert.deepEqual([c.url.searchParams.get("limit"), c.url.searchParams.get("select")], ["1", "person_id"]);
  assert.equal((await CONTAR(pedir("POST", { regra: { base: "acima_de", dias: 1 } }))).status, 400);
  papel = "operator";
  assert.equal((await CONTAR(pedir("POST", { regra: REGRA }))).status, 403);
});

test("contar: erro do banco não vaza a mensagem", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  tabelas["POST /rest/v1/rpc/audience_people"] = () => ({ status: 400, corpo: { code: "P0001", message: "segredo-da-linha" } });
  const r = await CONTAR(pedir("POST", { regra: REGRA }));
  assert.equal(r.status, 500);
  assert.doesNotMatch(await r.text(), /segredo/);
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map((c) => c.arguments)), /segredo/);
});

test("PATCH [id]: mudar a regra zera a contagem e o envio; mudar o resto não", async () => {
  const r = await PATCH(pedir("PATCH", { regra: { base: "pagou", dias: 30 } }), de(MINHA_LISTA));
  assert.equal(r.status, 200);
  const [sync, aud] = corpos();
  assert.deepEqual([sync[0], sync[1], sync[2].synced_at], ["PATCH", "audience_syncs", null]);
  assert.deepEqual([aud[2].rule, aud[2].counted_at, aud[2].people_count, aud[2].allowed_count], [{ base: "pagou", dias: 30 }, null, null, null]);
  for (const c of escritas()) assert.equal(c.url.searchParams.get("tenant_id"), `eq.${MINHA}`);
  chamadas.length = 0;
  // A mesma regra, em outra ordem de chaves, não é mudança.
  assert.equal((await PATCH(pedir("PATCH", { regra: { dias: 90, base: "pagou" }, ativa: false, nome: "Parada", uso: "fora" }), de(MINHA_LISTA))).status, 200);
  const [so] = corpos();
  assert.equal(corpos().length, 1);
  assert.deepEqual([so[1], so[2].active, so[2].name, so[2].use, "rule" in so[2], "counted_at" in so[2]], ["audiences", false, "Parada", "fora", false, false]);
});

test("PATCH [id]: pronta não muda, de outra loja é 404, nome repetido é 409, corpo vazio é 400", async () => {
  assert.equal((await PATCH(pedir("PATCH", { ativa: false }), de(PRONTA))).status, 400);
  assert.equal((await PATCH(pedir("PATCH", { ativa: false }), de("44444444-4444-4444-8444-444444444444"))).status, 404);
  assert.equal((await PATCH(pedir("PATCH", { ativa: false }), de("x"))).status, 404);
  assert.equal((await PATCH(pedir("PATCH", { nome: "já está no grupo" }), de(MINHA_LISTA))).status, 409);
  assert.equal((await PATCH(pedir("PATCH", {}), de(MINHA_LISTA))).status, 400);
  assert.equal((await PATCH(pedir("PATCH", { preset: "x" }), de(MINHA_LISTA))).status, 400);
  assert.deepEqual(escritas(), []);
  // O próprio nome, com outra caixa, pode.
  assert.equal((await PATCH(pedir("PATCH", { nome: "clientes de março" }), de(MINHA_LISTA))).status, 200);
  papel = "operator";
  assert.equal((await PATCH(pedir("PATCH", { ativa: false }), de(MINHA_LISTA))).status, 403);
});

test("DELETE: apaga a montada que nunca saiu, e a linha de envio desligada vai antes", async () => {
  assert.equal((await DELETE(pedir("DELETE"), de(MINHA_LISTA))).status, 200);
  assert.deepEqual(corpos().map((c) => c[1]), ["audiences"]);
  chamadas.length = 0;
  envios = [{ audience_id: MINHA_LISTA, platform: "google", enabled: false, external_id: null }];
  assert.equal((await DELETE(pedir("DELETE"), de(MINHA_LISTA))).status, 200);
  assert.deepEqual(corpos().map((c) => c[1]), ["audience_syncs", "audiences"]);
  for (const c of escritas()) assert.equal(c.url.searchParams.get("tenant_id"), `eq.${MINHA}`);
});

test("DELETE: lista que já saiu, ligada, ou que o banco segura → 409; pronta → 400; de outra loja → 404", async () => {
  const usada = [409, "Essa lista já foi usada numa plataforma: ela não se apaga. Pare a lista."];
  for (const e of [{ enabled: false, external_id: "777" }, { enabled: true, external_id: "777" }]) {
    envios = [{ audience_id: MINHA_LISTA, platform: "google", ...e }];
    assert.deepEqual(await frase(await DELETE(pedir("DELETE"), de(MINHA_LISTA))), usada);
  }
  envios = [{ audience_id: MINHA_LISTA, platform: "google", enabled: true, external_id: null }];
  assert.deepEqual(await frase(await DELETE(pedir("DELETE"), de(MINHA_LISTA))), [409, "Desligue a lista antes de apagar."]);
  assert.deepEqual(escritas(), []);
  envios = [];
  tabelas["DELETE /rest/v1/audiences"] = () => ({ status: 409, corpo: { code: "23503", message: "fk" } });
  assert.deepEqual(await frase(await DELETE(pedir("DELETE"), de(MINHA_LISTA))), usada);
  chamadas.length = 0;
  assert.equal((await DELETE(pedir("DELETE"), de(PRONTA))).status, 400);
  assert.equal((await DELETE(pedir("DELETE"), de("44444444-4444-4444-8444-444444444444"))).status, 404);
  assert.deepEqual(escritas(), []);
});

// ── A trava do plano (lista de compradoras é do G) ───────────────────────────

const comPlano = (lista: string[] | null | "erro") => {
  tabelas["GET /rest/v1/tenant_settings"] = (c: Chamada) =>
    lista === "erro" && c.url.searchParams.get("select") === "plan_features"
      ? { status: 500, corpo: { message: "segredo do banco" } }
      : { status: 200, corpo: [{ journey_enabled: true, plan_features: lista === "erro" ? null : lista }] };
};
const NOVA = { nome: "Lista nova do teste", regra: REGRA, uso: "volta" };

test("plano: criar com lista nula ou com o recurso segue; sem o recurso é 403; ilegível é 500", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const lista of [null, ["audiences"]]) {
    comPlano(lista);
    assert.equal((await POST(pedir("POST", NOVA))).status, 201);
  }
  chamadas.length = 0;
  comPlano([]);
  const r = await POST(pedir("POST", NOVA));
  assert.deepEqual([r.status, await r.json()], [403, { code: "fora_do_plano", size: "g", error: "Lista de compradoras vem no plano G." }]);
  comPlano("erro");
  const caiu = await POST(pedir("POST", NOVA));
  assert.deepEqual([caiu.status, (await caiu.json()).error], [500, "Não deu para criar o público."]);
  assert.deepEqual(escritas(), []);
});

test("plano sem o recurso: parar e apagar a lista montada continuam valendo", async () => {
  comPlano([]);
  const alvo = { params: Promise.resolve({ id: MINHA_LISTA }) };
  assert.equal((await PATCH(pedir("PATCH", { ativa: false }), alvo)).status, 200);
  assert.equal((await DELETE(pedir("DELETE"), alvo)).status, 200);
});

test("plano ilegível depois de parar ou apagar: 200", async (t) => {
  t.mock.method(console, "error", () => {});
  comPlano("erro");
  const alvo = { params: Promise.resolve({ id: MINHA_LISTA }) };
  assert.equal((await PATCH(pedir("PATCH", { ativa: false }), alvo)).status, 200);
  assert.equal((await DELETE(pedir("DELETE"), alvo)).status, 200);
});
