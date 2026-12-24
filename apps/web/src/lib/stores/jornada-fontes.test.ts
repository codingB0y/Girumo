import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { abrirFonte, avancarFonte, fecharFonte, limparJornada, lojasComJornada } from "./jornada-fontes";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const AGORA = new Date("2026-12-24T12:00:00Z");

type Chamada = { metodo: string; caminho: string; busca: URLSearchParams; corpo: Record<string, unknown> };
let chamadas: Chamada[] = [];
let respostas: [number, unknown][] = [];

const servidor = createServer((req, res) => {
  let corpo = "";
  req.on("data", (d) => (corpo += d));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://x");
    chamadas.push({ metodo: req.method ?? "", caminho: url.pathname, busca: url.searchParams, corpo: corpo ? JSON.parse(corpo) : {} });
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

const linha = (state: Record<string, unknown> = {}, cursor: string | null = "c0") => ({ cursor, state });

test("só as lojas ligadas são lidas, em páginas e em ordem estável", async () => {
  const pagina = Array.from({ length: 1000 }, (_, i) => ({ tenant_id: `loja-${i}` }));
  respostas = [[200, pagina], [200, [{ tenant_id: "ultima" }]]];
  const lojas = await lojasComJornada();
  assert.equal(lojas.length, 1001);
  assert.deepEqual(chamadas.map((c) => c.busca.get("journey_enabled")), ["eq.true", "eq.true"]);
  assert.deepEqual(chamadas.map((c) => c.busca.get("order")), ["tenant_id.asc", "tenant_id.asc"]);
  assert.equal(chamadas[1].busca.get("offset"), "1000");
});

test("abrir pega a trava de quem a leu por último, com a loja no filtro, e devolve o estado sem ela", async () => {
  respostas = [[200, [linha({ trava: "velha", trava_ate: "2026-12-24T11:00:00.000Z", dia: "x" })]], [200, [{ source: "bling" }]]];
  const f = await abrirFonte(LOJA, "bling", AGORA);
  assert.equal(f?.cursor, "c0");
  assert.deepEqual(f?.estado, { dia: "x" });
  const [, pegar] = chamadas;
  assert.equal(pegar.metodo, "PATCH");
  assert.equal(pegar.busca.get("tenant_id"), `eq.${LOJA}`);
  assert.equal(pegar.busca.get("state->>trava"), "eq.velha");
  const state = pegar.corpo.state as Record<string, string>;
  assert.equal(state.dia, "x");
  assert.equal(state.trava, f?.trava);
  assert.ok(Date.parse(state.trava_ate) > AGORA.getTime() + 300_000, "a trava dura mais que a rota");
});

test("trava viva, ou perdida para outra rodada no meio: null", async () => {
  respostas = [[200, [linha({ trava: "outra", trava_ate: "2026-12-24T12:01:00.000Z" })]]];
  assert.equal(await abrirFonte(LOJA, "bling", AGORA), null);
  assert.equal(chamadas.length, 1);
  respostas = [[200, [linha()]], [200, []]];
  assert.equal(await abrirFonte(LOJA, "bling", AGORA), null);
  assert.equal(chamadas[2].busca.get("state->>trava"), "is.null");
});

test("sem linha ainda: cria sem passar por cima de outra rodada", async () => {
  respostas = [[200, []], [201, []], [200, [linha({}, null)]], [200, [{ source: "bling" }]]];
  const f = await abrirFonte(LOJA, "bling", AGORA);
  assert.equal(f?.cursor, null);
  assert.equal(chamadas[1].metodo, "POST");
  assert.equal(chamadas[1].busca.get("on_conflict"), "tenant_id,source");
});

test("avançar e fechar só mexem na linha com a trava desta rodada", async () => {
  const f = { tenantId: LOJA, fonte: "bling", trava: "minha", cursor: null, estado: {} };
  respostas = [[200, [{ source: "bling" }]], [200, []]];
  await avancarFonte(f, "c1", { dia: "y" });
  assert.equal(chamadas[0].busca.get("state->>trava"), "eq.minha");
  assert.equal(chamadas[0].busca.get("tenant_id"), `eq.${LOJA}`);
  assert.equal(chamadas[0].corpo.cursor, "c1");
  await assert.rejects(avancarFonte(f, "c2", {}), /^Error: journey_sources: trava perdida$/);
});

test("fechar solta a trava: certo grava a hora, erro só grava o motivo", async () => {
  const f = { tenantId: LOJA, fonte: "bling", trava: "minha", cursor: null, estado: { dia: "y" } };
  respostas = [[200, []], [200, []], [200, []]];
  await fecharFonte(f, { ok: true, aviso: null, feitas: 2 }, AGORA);
  assert.deepEqual(chamadas[0].corpo, {
    state: { dia: "y", trava: "minha" }, last_error: null, last_ok_at: AGORA.toISOString(), last_signal_at: AGORA.toISOString(),
  });
  await fecharFonte(f, { ok: true, aviso: "um aviso", feitas: 0 }, AGORA);
  assert.deepEqual(Object.keys(chamadas[1].corpo).sort(), ["last_error", "last_ok_at", "state"]);
  await fecharFonte(f, { ok: false, aviso: "x".repeat(900), feitas: 0 }, AGORA);
  assert.deepEqual(Object.keys(chamadas[2].corpo).sort(), ["last_error", "state"]);
  assert.equal((chamadas[2].corpo.last_error as string).length, 500);
});

test("erro do banco sobe só com o código", async () => {
  respostas = [[409, { code: "23505", message: "Key (phone)=(+5511900000000) already exists" }]];
  await assert.rejects(lojasComJornada(), /^Error: tenant_settings: 23505$/);
});

test("a faxina devolve o que o banco contou", async () => {
  respostas = [[200, { eventos: 5, visitas: 0 }]];
  assert.deepEqual(await limparJornada(90, 400, 10), { eventos: 5, visitas: 0 });
  assert.deepEqual(chamadas[0].corpo, { p_dias_evento: 90, p_dias_visita: 400, p_limite: 10 });
});
