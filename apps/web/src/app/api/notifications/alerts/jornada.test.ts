import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { apagarAvisosDeFonte } from "@/lib/stores/jornada-alertas";

import { GET } from "./route";

/**
 * Os avisos de fonte parada no cron do sino, contra um PostgREST de mentira que aplica os filtros da consulta:
 * assim a loja que esquecer o `tenant_id` lê a linha da outra, e o teste vê.
 */

const CRON_SECRET = "segredo-do-cron-falso-com-24-caracteres";
const H = 3_600_000;
const D = 24 * H;
const ha = (ms: number) => new Date(Date.now() - ms).toISOString();

type Linha = Record<string, unknown>;
type Chamada = { metodo: string; tabela: string; url: URL; corpo: unknown };

const chamadas: Chamada[] = [];
let banco: Record<string, Linha[]> = {};
let quebradas: string[] = [];

function filtrar(linhas: Linha[], url: URL): Linha[] {
  let r = linhas;
  for (const [coluna, valor] of url.searchParams) {
    if (["select", "order", "limit", "offset"].includes(coluna)) continue;
    const [op, ...resto] = valor.split(".");
    const alvo = resto.join(".");
    r = r.filter((l) => {
      const v = l[coluna];
      if (op === "like") return String(v).includes(alvo.replaceAll("%", ""));
      if (op === "eq") return String(v) === alvo;
      if (op === "is") return v === null || v === undefined;
      if (op === "not") return v !== null && v !== undefined;
      if (op === "in") return alvo.slice(1, -1).split(",").map((s) => s.replace(/^"|"$/g, "")).includes(String(v));
      if (op === "gt") return String(v) > alvo;
      if (op === "gte") return String(v) >= alvo;
      if (op === "lt") return String(v) < alvo;
      if (op === "lte") return String(v) <= alvo;
      return true;
    });
  }
  const ordem = url.searchParams.get("order");
  if (ordem) {
    const [col, sentido] = ordem.split(".");
    r = [...r].sort((a, b) => String(a[col]).localeCompare(String(b[col])) * (sentido === "desc" ? -1 : 1));
  }
  return r.slice(0, Number(url.searchParams.get("limit") ?? r.length));
}

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (p: Buffer) => (bruto += p));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const c = { metodo: req.method ?? "", tabela: url.pathname.replace("/rest/v1/", ""), url, corpo: bruto ? JSON.parse(bruto) : undefined };
    chamadas.push(c);
    const json = (status: number, corpo?: unknown) => {
      if (corpo !== undefined) res.setHeader("Content-Type", "application/json");
      res.statusCode = status;
      res.end(corpo === undefined ? undefined : JSON.stringify(corpo));
    };
    if (quebradas.includes(c.tabela)) return json(500, { code: "57014", message: "timeout" });
    const linhas = banco[c.tabela] ?? [];
    if (c.metodo === "GET") return json(200, filtrar(linhas, url));
    if (c.metodo === "POST") {
      linhas.push(...([c.corpo].flat() as Linha[]));
      banco[c.tabela] = linhas;
      return json(201);
    }
    if (c.metodo === "DELETE") {
      const fora = new Set(filtrar(linhas, url));
      banco[c.tabela] = linhas.filter((l) => !fora.has(l));
      return json(204);
    }
    return json(500, { message: "inesperado" });
  });
});

before(async () => {
  await new Promise<void>((ok) => supabase.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.CRON_SECRET = CRON_SECRET;
});
after(() => {
  supabase.close();
});

const lojas = (ids: string[], ligadas: string[]) => ({
  memberships: ids.map((id) => ({ tenant_id: id, accepted_at: ha(90 * D) })),
  tenant_settings: ids.map((id) => ({ tenant_id: id, journey_enabled: ligadas.includes(id) })),
});

/** Seis horas seguidas com um sinal em cada um de 9 dias, o mais novo há `parada`. */
const diarios = (parada: number) => Array.from({ length: 54 }, (_, i) => ha(parada + Math.floor(i / 6) * D + (i % 6) * H));
const visitas = (loja: string, parada: number) =>
  diarios(parada).map((em) => ({ tenant_id: loja, surface: "site", origin: "etiqueta", started_at: em, last_at: em }));

beforeEach(() => {
  chamadas.length = 0;
  quebradas = [];
  banco = { ...lojas(["loja-a", "loja-b"], ["loja-a", "loja-b"]), notifications: [], journey_visits: [] };
});

async function rodar(): Promise<{ avisos: Linha[] }> {
  const r = await GET(new Request("http://girumo.test/api/notifications/alerts", { headers: { authorization: `Bearer ${CRON_SECRET}` } }));
  assert.equal(r.status, 200);
  return { avisos: banco.notifications };
}
const resumo = (avisos: Linha[]) => avisos.map((a) => `${a.tenant_id} ${a.href}`).sort();

test("etiqueta muda avisa só a loja dela, uma vez, mesmo depois de lido", async () => {
  banco.journey_visits = [...visitas("loja-a", 30 * H), ...visitas("loja-b", H)];
  assert.deepEqual(resumo((await rodar()).avisos), ["loja-a /painel/resultados/rastreamento#fonte-site"]);
  banco.notifications[0].read_at = ha(0);
  assert.equal((await rodar()).avisos.length, 1);
});

test("o aviso some quando o sinal volta", async () => {
  banco.journey_visits = visitas("loja-a", 30 * H);
  await rodar();
  banco.journey_visits.push({ tenant_id: "loja-a", surface: "site", origin: "etiqueta", started_at: ha(H), last_at: ha(H) });
  assert.deepEqual((await rodar()).avisos, []);
});

test("visita de página da Girumo ou montada pelo servidor não conta como etiqueta", async () => {
  banco.journey_visits = [
    ...visitas("loja-a", 30 * H),
    { tenant_id: "loja-a", surface: "pagina", origin: "etiqueta", started_at: ha(H), last_at: ha(H) },
    { tenant_id: "loja-a", surface: "site", origin: "servidor", started_at: ha(H), last_at: ha(H) },
  ];
  assert.equal((await rodar()).avisos.length, 1);
});

test("Bling sem leitura há 24h com venda no período avisa; a loja B sem venda não", async () => {
  for (const loja of ["loja-a", "loja-b"]) {
    (banco.bling_connections ??= []).push({ tenant_id: loja, status: "reconectar", last_scan_at: ha(26 * H) });
    // A tarefa da Jornada continua fechando "ok": ela só lê o nosso banco.
    (banco.journey_sources ??= []).push({ tenant_id: loja, source: "bling", last_ok_at: ha(60_000) });
  }
  banco.journey_sales = [{ tenant_id: "loja-a", bling_order_id: "1", sold_at: ha(3 * D) }];
  assert.deepEqual(resumo((await rodar()).avisos), ["loja-a /painel/resultados/rastreamento#fonte-bling"]);
});

test("Yampi: mesma regra, com a venda da Yampi", async () => {
  banco.yampi_connections = [{ tenant_id: "loja-a", status: "ativa", last_event_at: ha(26 * H) }];
  banco.yampi_events = diarios(26 * H).map((received_at) => ({ tenant_id: "loja-a", received_at }));
  banco.journey_sales = [{ tenant_id: "loja-a", yampi_order_id: "1", sold_at: ha(3 * D) }];
  assert.deepEqual(resumo((await rodar()).avisos), ["loja-a /painel/resultados/rastreamento#fonte-yampi"]);
});

test("loja desligada não custa consulta nenhuma a mais", async () => {
  banco = { ...lojas(["loja-a", "loja-b"], []), notifications: [] };
  await rodar();
  const daJornada = chamadas.filter((c) => /journey|bling|yampi|tenant_settings/.test(c.tabela));
  assert.deepEqual(daJornada.map((c) => c.tabela), ["tenant_settings"]);
});

test("leitura que falha não derruba o sino nem apaga aviso aberto", async () => {
  banco.journey_visits = visitas("loja-a", 30 * H);
  await rodar();
  banco.groups = [{ id: "g1", tenant_id: "loja-a", name: "g1", members: 99, capacity: 100, invite_url: "x" }];
  for (const tabela of ["journey_visits", "bling_connections", "tenant_settings"]) {
    quebradas = [tabela];
    const { avisos } = await rodar();
    assert.ok(avisos.some((a) => a.href === "/painel/grupos"), tabela);
    assert.equal(avisos.filter((a) => String(a.href).includes("#fonte-site")).length, 1, tabela);
  }
});

test("loja de poucas visitas não recebe aviso", async () => {
  banco.journey_visits = Array.from({ length: 9 }, (_, i) => {
    const em = ha(30 * H + i * D);
    return { tenant_id: "loja-a", surface: "site", origin: "etiqueta", started_at: em, last_at: em };
  });
  assert.deepEqual((await rodar()).avisos, []);
});

test("os avisos de prejuízo só rodam na loja com a Jornada ligada", async () => {
  banco = { ...lojas(["loja-a", "loja-b"], ["loja-a"]), notifications: [], journey_visits: [] };
  await rodar();
  const deQuem = chamadas.filter((c) => c.tabela === "journey_sites").map((c) => c.url.searchParams.get("tenant_id"));
  assert.deepEqual(deQuem, ["eq.loja-a"]);
});

test("desligar a Jornada apaga também os avisos de prejuízo, só da loja", async () => {
  const aviso = (tenant_id: string, href: string) => ({ tenant_id, type: "warning", href });
  banco.notifications = [
    aviso("loja-a", "/painel/resultados?periodo=7d&aviso=frete&obj=loja"),
    aviso("loja-a", "/painel/resultados/rastreamento#fonte-site"),
    aviso("loja-a", "/painel/grupos"),
    aviso("loja-b", "/painel/resultados?periodo=7d&aviso=frete&obj=loja"),
  ];
  await apagarAvisosDeFonte("loja-a");
  assert.deepEqual(resumo(banco.notifications), [
    "loja-a /painel/grupos", "loja-b /painel/resultados?periodo=7d&aviso=frete&obj=loja",
  ]);
});

test("os avisos de todas as lojas saem antes da parte da Jornada, que é a demorada", async () => {
  await rodar();
  const primeiraDaJornada = chamadas.findIndex((c) => c.tabela === "journey_sites");
  const gruposLidos = chamadas.slice(0, primeiraDaJornada).filter((c) => c.tabela === "groups");
  assert.equal(gruposLidos.length, 2, "as duas lojas");
});
