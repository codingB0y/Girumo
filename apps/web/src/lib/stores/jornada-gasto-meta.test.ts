import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import {
  apagarConexaoDaMeta, campanhasDaMeta, conexaoDaMeta, lancamentosTrocados, lojasParaLerMeta, marcarCaida, marcarSadia, mudarContaDaMeta,
  salvarConexaoDaMeta, salvarConexaoPendente,
} from "./jornada-gasto-meta";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const OUTRA = "aaaaaaaa-0000-4000-8000-000000000002";

type Chamada = { metodo: string; caminho: string; busca: URLSearchParams; corpo: unknown; prefer: string };
let chamadas: Chamada[] = [];
let responder: (c: Chamada) => unknown = () => [];

const servidor = createServer((req, res) => {
  let corpo = "";
  req.on("data", (d) => (corpo += d));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://x");
    const c = { metodo: req.method ?? "", caminho: url.pathname.replace("/rest/v1/", ""), busca: url.searchParams, corpo: corpo ? JSON.parse(corpo) : {}, prefer: String(req.headers.prefer ?? "") };
    chamadas.push(c);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(responder(c)));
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
  responder = () => [];
});

test("toda leitura e escrita da conexão leva a loja", async () => {
  responder = () => [{ profile_id: "perfil1", status: "ativa" }];
  assert.deepEqual(await conexaoDaMeta(LOJA), { perfil: "perfil1", status: "ativa", escreve: false, contaDosPublicos: null });
  await salvarConexaoDaMeta(LOJA, "perfil1");
  const salvar = chamadas.length;
  await apagarConexaoDaMeta(LOJA);
  assert.equal(chamadas[0].busca.get("tenant_id"), `eq.${LOJA}`);
  assert.deepEqual(chamadas[1].corpo, { tenant_id: LOJA, profile_id: "perfil1", status: "ativa" });
  const apagadas = chamadas.slice(salvar).filter((c) => c.metodo === "DELETE");
  assert.deepEqual(apagadas.map((c) => [c.caminho, c.busca.get("tenant_id")]), [["meta_ads_connections", `eq.${LOJA}`], ["notifications", `eq.${LOJA}`]]);
  assert.equal(apagadas[1].busca.get("type"), "eq.meta_ads");
});

test("caída: avisa uma vez, só na virada; e o aviso some quando volta", async () => {
  responder = (c) => (c.metodo === "PATCH" ? [{ tenant_id: LOJA }] : []);
  await marcarCaida(LOJA);
  assert.deepEqual(chamadas.map((c) => `${c.metodo} ${c.caminho}`), ["PATCH meta_ads_connections", "POST notifications"]);
  assert.equal(chamadas[0].busca.get("status"), "eq.ativa");
  const aviso = chamadas[1].corpo as { tenant_id: string; href: string; type: string };
  assert.deepEqual([aviso.tenant_id, aviso.type, aviso.href], [LOJA, "meta_ads", "/painel/resultados/anuncios?aviso=gasto_meta"]);

  chamadas = [];
  responder = () => [];
  await marcarCaida(LOJA);
  assert.deepEqual(chamadas.map((c) => c.metodo), ["PATCH"]);

  chamadas = [];
  responder = (c) => (c.metodo === "PATCH" ? [{ tenant_id: LOJA }] : []);
  await marcarSadia(LOJA);
  assert.deepEqual(chamadas.map((c) => `${c.metodo} ${c.caminho}`), ["PATCH meta_ads_connections", "DELETE notifications"]);
  assert.equal(chamadas[0].busca.get("status"), "eq.reautorizar");
});

test("lojas para ler: Jornada ligada E liberada E conectada", async () => {
  responder = (c) => {
    if (c.caminho === "tenant_settings" && c.busca.get("journey_enabled")) return [{ tenant_id: LOJA }, { tenant_id: OUTRA }];
    if (c.caminho === "tenant_settings") return [{ tenant_id: LOJA }];
    return [{ tenant_id: LOJA }];
  };
  assert.deepEqual(await lojasParaLerMeta(), [LOJA]);
  const liberadas = chamadas.find((c) => c.busca.get("meta_ads_enabled"));
  assert.equal(liberadas?.busca.get("meta_ads_enabled"), "eq.true");
});

test("mudar a conta: filtra loja, plataforma e conta; nada atualizado é falso", async () => {
  responder = () => [{ account_id: "act_1" }];
  assert.equal(await mudarContaDaMeta(LOJA, "act_1", { included: false, tax_pct: 13.83 }), true);
  const c = chamadas[0];
  assert.deepEqual([c.busca.get("tenant_id"), c.busca.get("platform"), c.busca.get("account_id")], [`eq.${LOJA}`, "eq.meta", "eq.act_1"]);
  assert.deepEqual(c.corpo, { included: false, tax_pct: 13.83 });
  responder = () => [];
  assert.equal(await mudarContaDaMeta(LOJA, "act_de_outra", { included: true }), false);
});

test("gasto por campanha: 7 e 30 dias, só da Meta, lendo todas as páginas", async () => {
  const linha = (campaign_id: string, cost: number | string) => ({ campaign_id, campaign: `Campanha ${campaign_id}`, cost });
  responder = (c) => {
    const curto = (c.corpo as { p_de: string }).p_de === "2026-12-18";
    if (curto) return [linha("1", 2)];
    const de = Number(c.busca.get("offset") ?? 0);
    return de === 0 ? Array.from({ length: 1000 }, () => linha("1", "0.0100")) : [linha("2", 5)];
  };
  assert.deepEqual(await campanhasDaMeta(LOJA, "2026-12-24"), [{ nome: "Campanha 1", sete: 2, trinta: 10 }, { nome: "Campanha 2", sete: 0, trinta: 5 }]);
  for (const c of chamadas) assert.deepEqual([c.caminho, c.busca.get("platform"), (c.corpo as { p_tenant: string }).p_tenant], ["rpc/journey_spend", "eq.meta", LOJA]);
});

test("lançamento à mão trocado: só nos dias lidos, pelo texto do link, e o apontado à mão ganha", () => {
  const campanha = (o: object) => ({ platform: "meta", chaves: ["verão", "111"], picks: [] as string[], lido_de: "2026-12-10", lido_ate: "2026-12-20", ...o });
  const lancado = (utm_campaign: string, starts_on = "2026-12-01", ends_on = "2026-12-31") => ({ utm_campaign, starts_on, ends_on });
  assert.deepEqual(lancamentosTrocados([campanha({})], [lancado("  VERÃO "), lancado("outra"), lancado("verão", "2026-11-01", "2026-11-30")]), [
    { campanha: "  VERÃO ", de: "2026-12-10", ate: "2026-12-20" },
  ]);
  assert.deepEqual(lancamentosTrocados([campanha({ lido_de: null, lido_ate: null })], [lancado("verão")]), []);
  // Apontado para uma campanha do Google: o lançamento não é da Meta.
  assert.deepEqual(lancamentosTrocados([campanha({}), campanha({ platform: "google", chaves: [], picks: ["verão"], lido_de: null })], [lancado("verão")]), []);
});

test("pendente nunca rebaixa a linha que já existe", async () => {
  responder = () => [];
  await salvarConexaoPendente(LOJA, "perfil1");
  assert.deepEqual(chamadas[0].corpo, { tenant_id: LOJA, profile_id: "perfil1", status: "pendente" });
  assert.equal(chamadas[0].busca.get("on_conflict"), "tenant_id");
  assert.match(chamadas[0].prefer, /ignore-duplicates/);
});

test("reconectar: a conta caída volta para ativa e o sino sai", async () => {
  await salvarConexaoDaMeta(LOJA, "perfil1");
  assert.deepEqual(chamadas.map((c) => `${c.metodo} ${c.caminho}`), ["POST meta_ads_connections", "DELETE notifications", "PATCH ad_accounts"]);
  const c = chamadas[2];
  assert.deepEqual([c.busca.get("tenant_id"), c.busca.get("platform"), c.busca.get("status")], [`eq.${LOJA}`, "eq.meta", "eq.reautorizar"]);
  assert.deepEqual(c.corpo, { status: "ativa", last_error: null });
});
