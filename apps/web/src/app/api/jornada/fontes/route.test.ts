import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import type { LinhaDaFonte } from "@/lib/jornada/fontes";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET } from "./route";

/** GET /api/jornada/fontes, com a sessão por Bearer contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const { doBanco, escritas } = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const agora = () => new Date().toISOString();

beforeEach(() => {
  chamadas.length = 0;
  papel = "operator";
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ journey_enabled: true }],
    "GET /rest/v1/journey_visits": [{ surface: "site", origin: "etiqueta", last_at: agora() }],
    "GET /rest/v1/chat_flows": [{ id: "fluxo-1" }],
    "GET /rest/v1/chat_sessions": [{ created_at: agora() }],
    "GET /rest/v1/instances": [],
    "GET /rest/v1/journey_sources": [
      { source: "bling", last_ok_at: agora(), last_signal_at: null, last_error: "falhou para ana@loja.test +5511900000000" },
    ],
    "GET /rest/v1/yampi_connections": [],
    "GET /rest/v1/bling_connections": [{ status: "ativa" }],
    "GET /rest/v1/ig_accounts": [],
    "GET /rest/v1/googleads_connections": [],
    "GET /rest/v1/organic_properties": [],
  };
});

const pedir = () => GET(new Request("http://painel.test/api/jornada/fontes", { headers: { authorization: "Bearer sessao" } }));
const fontes = async (r: Response) => Object.fromEntries(((await r.json()) as { fontes: LinhaDaFonte[] }).fontes.map((f) => [f.id, f]));

test("dez fontes, só leitura, toda consulta com a loja da sessão e as visitas numa leitura com teto", async () => {
  const r = await pedir();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const f = await fontes(r);
  assert.equal(Object.keys(f).length, 10);
  assert.equal(f.site.situacao, "ok");
  assert.equal(f.chat.situacao, "ok");
  assert.equal(f.bling.situacao, "ok");
  assert.equal(f.yampi.situacao, "nao_ligada");
  assert.ok(!JSON.stringify(f).includes("loja.test"));
  assert.ok(!JSON.stringify(f).includes("900000000"));
  assert.deepEqual(escritas(), []);
  for (const c of doBanco()) assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-b", c.url.pathname);
  const visitas = doBanco().filter((c) => c.url.pathname.endsWith("/journey_visits"));
  assert.equal(visitas.length, 1);
  assert.equal(visitas[0].url.searchParams.get("limit"), "1000");
  assert.equal(visitas[0].url.searchParams.get("order"), "started_at.desc");
  assert.equal(visitas[0].url.searchParams.get("surface"), null);
});

test("visita montada depois não é sinal, e o site só conta o que a etiqueta mediu", async () => {
  tabelas["GET /rest/v1/journey_visits"] = [{ surface: "site", origin: "servidor", last_at: agora() }];
  const f = await fontes(await pedir());
  assert.equal(f.site.situacao, "nao_ligada");
  const visitas = doBanco().find((c) => c.url.pathname.endsWith("/journey_visits"))!;
  assert.equal(visitas.url.searchParams.get("origin"), "in.(etiqueta,servidor)");
});

test("uma fonte com erro não derruba a tela, e o recado do banco não sai", async () => {
  tabelas["GET /rest/v1/bling_connections"] = () => ({ status: 500, corpo: { message: "Failing row contains (segredo)" } });
  const r = await pedir();
  assert.equal(r.status, 200);
  const f = await fontes(r);
  assert.equal(f.bling.situacao, "erro");
  assert.equal(f.site.situacao, "ok");
  assert.ok(!JSON.stringify(f).includes("segredo"));
});

test("Jornada desligada responde 403 sem ler fonte nenhuma", async () => {
  tabelas["GET /rest/v1/tenant_settings"] = [];
  const r = await pedir();
  assert.equal(r.status, 403);
  assert.deepEqual(doBanco().map((c) => c.url.pathname), ["/rest/v1/tenant_settings"]);
});

test("o gasto do Google só entra na linha de quem tem ads:manage", async () => {
  tabelas["GET /rest/v1/googleads_connections"] = [{ status: "ativa", customer_id: "1234567890" }];
  tabelas["GET /rest/v1/ad_accounts"] = [{
    platform: "google", account_id: "1234567890", account_name: "Loja Exemplo", currency: "USD", timezone: "America/Sao_Paulo",
    tax_pct: null, included: true, counts: false, status: "ativa", last_sync_at: agora(), last_error: null,
  }];
  let f = await fontes(await pedir());
  assert.equal(f.google.sinal, "conectado");
  assert.equal(f.google.detalhe, null);
  assert.ok(!doBanco().some((c) => c.url.pathname.endsWith("/ad_accounts")));
  papel = "owner";
  f = await fontes(await pedir());
  assert.match(f.google.sinal, /^gasto lido há/);
  assert.match(f.google.detalhe ?? "", /não entra na soma/);
});

test("a busca de graça sai na linha do Google, só com a situação", async () => {
  tabelas["GET /rest/v1/organic_properties"] = [
    { property: "sc-domain:loja-exemplo.com.br", host: "loja-exemplo.com.br", status: "reautorizar", last_sync_at: null, last_error: null },
  ];
  const f = await fontes(await pedir());
  assert.equal(f.google.situacao, "parada");
  assert.equal(f.google.detalhe, "Busca de graça: aguardando a primeira leitura.");
  assert.ok(!JSON.stringify(f).includes("sc-domain"));
  const lida = doBanco().find((c) => c.url.pathname.endsWith("/organic_properties"))!;
  assert.equal(lida.url.searchParams.get("tenant_id"), "eq.loja-b");
});
