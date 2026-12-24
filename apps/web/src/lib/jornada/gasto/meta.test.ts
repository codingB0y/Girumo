import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";

import { ZernioError } from "@/lib/ig/transport/types";
import { motivoSemDado } from "@/lib/jornada/vendas/rodada";

import type { LinhaDeGasto } from "./casar";
import { criarTarefaMeta, RECONECTAR_META, type DepsDaMeta } from "./meta";
import type { ContaDaMeta, ConexaoDaMeta, PedidoDeInsights } from "./meta-zernio";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const AGORA = new Date("2026-12-24T12:00:00Z");
const conta = (id: string, o: Partial<ContaDaMeta> = {}): ContaDaMeta => ({ id, nome: `Conta ${id}`, moeda: "BRL", fuso: "America/Sao_Paulo", ...o });
const EM_DIA = (c: string) => ({ conta: c, ultimo: "2026-12-24", historico: "2026-09-26", alvo: "2026-09-26", trinta: "2026-12-20" });
const linha = (p: PedidoDeInsights, spend = "10.00") => ({
  date_start: p.de, campaign_id: "1200", campaign_name: "Campanha Exemplo", spend, impressions: "10", clicks: "1",
  ...(p.nivel === "ad" ? { adset_id: "2200", ad_id: "3200" } : {}),
});
const erro = (status: number) => new ZernioError(status, "api_error", `http_${status}`, null, "x");

type Opcoes = {
  conexoes?: ConexaoDaMeta[] | Error;
  contas?: Record<string, ContaDaMeta[] | Error>;
  insights?: (p: PedidoDeInsights) => unknown[] | Error;
  estado?: Record<string, unknown>;
  semConexao?: boolean;
  status?: "ativa" | "reautorizar" | "pendente";
};

function mundo(o: Opcoes = {}) {
  const w = {
    pedidos: [] as PedidoDeInsights[],
    contas: [] as unknown[],
    marcas: [] as [string | null, string][],
    leituras: [] as string[],
    avisos: 0,
    limpos: 0,
    status: o.status ?? ("ativa" as "ativa" | "reautorizar" | "pendente"),
    ativadas: 0,
    gravados: [] as { linhas: LinhaDeGasto[]; contaId: string; de: string; ate: string }[],
    estado: o.estado ?? { contas: { act_1: EM_DIA("act_1") } },
    rodar: (acabou: () => boolean = () => false) =>
      criarTarefaMeta(deps).rodar({
        tenantId: LOJA, agora: AGORA, cursor: null, estado: w.estado, acabou,
        avancar: async (_c, estado) => void (w.estado = JSON.parse(JSON.stringify(estado))),
      }),
  };
  const jogar = <T>(v: T | Error) => { if (v instanceof Error) throw v; return v; };
  const deps: DepsDaMeta = {
    conexao: async (t) => (assert.equal(t, LOJA), o.semConexao ? null : { perfil: "perfil1", status: w.status }),
    cliente: () => ({
      conexoes: async () => jogar(o.conexoes ?? [{ id: "c1", sadia: true }]),
      contas: async (c) => jogar(o.contas?.[c] ?? [conta("act_1")]),
      insights: async (p) => (w.pedidos.push(p), jogar(o.insights?.(p) ?? [linha(p)])),
    }),
    ativar: async () => void ((w.status = "ativa"), w.ativadas++),
    marcarCaida: async () => { if (w.status === "ativa") { w.status = "reautorizar"; w.avisos++; } },
    marcarSadia: async () => void ((w.status = "ativa"), w.limpos++),
    salvarConta: async (...a) => void w.contas.push(a),
    marcarConta: async (_t, plataforma, contaId, m) => (assert.equal(plataforma, "meta"), void w.marcas.push([contaId, m.status])),
    marcarLeitura: async (_t, _p, contaId) => void w.leituras.push(contaId),
    gravarGasto: async (t, p, linhas, janela) => (assert.deepEqual([t, p], [LOJA, "meta"]), void w.gravados.push({ linhas, ...janela! })),
  };
  return w;
}

let logs: string[] = [];
beforeEach((t) => {
  logs = [];
  (t as TestContext).mock.method(console, "error", (...a: unknown[]) => void logs.push(a.map(String).join(" ")));
});

test("rodada comum: relê só os 7 dias, anúncio antes da campanha, grava com a janela e marca a leitura", async () => {
  const w = mundo({ insights: (p) => [linha(p, p.nivel === "ad" ? "9.00" : "10.00")] });
  assert.deepEqual(await w.rodar(), { feitas: 2, aviso: null });
  assert.deepEqual(w.pedidos.map((p) => [p.conta, p.nivel, p.de, p.ate]), [["act_1", "ad", "2026-12-18", "2026-12-24"], ["act_1", "campaign", "2026-12-18", "2026-12-24"]]);
  assert.deepEqual(w.gravados[0].linhas.map((l) => l.custo), [9, 1]);
  assert.deepEqual([w.gravados[0].contaId, w.gravados[0].de, w.gravados[0].ate], ["act_1", "2026-12-18", "2026-12-24"]);
  assert.deepEqual(w.contas, [[LOJA, "meta", { id: "act_1", nome: "Conta act_1", moeda: "BRL", fuso: "America/Sao_Paulo" }]]);
  assert.deepEqual([w.leituras, w.limpos, logs], [["act_1"], 1, []]);
});

test("primeira vez: 90 dias em fatias; duas contas, cada uma com a sua janela e estado", async () => {
  const w = mundo({ estado: {}, conexoes: [{ id: "c1", sadia: true }, { id: "c2", sadia: true }], contas: { c1: [conta("act_1")], c2: [conta("act_2"), conta("act_1")] } });
  await w.rodar();
  for (const c of ["act_1", "act_2"]) {
    const dias = new Set(w.gravados.filter((g) => g.contaId === c).flatMap((g) => Array.from({ length: 7 }, (_, i) => new Date(Date.parse(g.de) + i * 86_400_000).toISOString().slice(0, 10)).filter((d) => d <= g.ate)));
    assert.equal(dias.size, 90, c);
  }
  assert.equal(w.pedidos.filter((p) => p.conta === "act_2").every((p) => p.conexao === "c2"), true);
  assert.deepEqual(Object.keys((w.estado as { contas: object }).contas), ["act_1", "act_2"]);
});

test("conta sem gasto: grava a janela vazia e conta como lida", async () => {
  const w = mundo({ insights: () => [] });
  assert.deepEqual(await w.rodar(), { feitas: 0, aviso: null });
  assert.deepEqual([w.gravados[0].linhas, w.leituras], [[], ["act_1"]]);
});

test("conta em dólar e sem fuso: guardadas como vieram", async () => {
  const w = mundo({ contas: { c1: [conta("act_1", { moeda: "USD", fuso: null })] } });
  await w.rodar();
  assert.deepEqual((w.contas[0] as unknown[])[2], { id: "act_1", nome: "Conta act_1", moeda: "USD", fuso: null });
});

test("sem conexão da loja: não chama nada", async () => {
  const w = mundo({ semConexao: true });
  assert.deepEqual(await w.rodar(), { feitas: 0, aviso: null });
  assert.deepEqual([w.pedidos, w.marcas], [[], []]);
});

test("conexão caída: reautorizar, um aviso só em duas rodadas, sem apagar gasto; volta sozinha", async () => {
  const caida = mundo({ conexoes: [{ id: "c1", sadia: false }] });
  for (let i = 0; i < 2; i++) assert.deepEqual(await caida.rodar(), { feitas: 0, aviso: RECONECTAR_META });
  assert.deepEqual([caida.avisos, caida.gravados, caida.marcas[0]], [1, [], [null, "reautorizar"]]);
  const voltou = mundo({ status: "reautorizar" });
  await voltou.rodar();
  assert.equal(voltou.status, "ativa");
});

test("a lista de conexões falhou (nossa chave, 429, rede): lança, não marca reautorizar nem apaga", async () => {
  for (const status of [401, 429, 0, 500]) {
    const w = mundo({ conexoes: erro(status) });
    await assert.rejects(w.rodar(), (e) => motivoSemDado(e) === "meta_ads: sem código");
    assert.deepEqual([w.marcas, w.gravados, w.avisos], [[], [], 0]);
  }
});

test("429, demora ou 5xx na leitura: lança sem gravar e sem marcar", async () => {
  for (const status of [429, 0, 503]) {
    const w = mundo({ insights: () => erro(status) });
    await assert.rejects(w.rodar());
    assert.deepEqual([w.gravados, w.leituras, w.marcas], [[], [], []]);
  }
});

test("401 numa conta: ela vai para reautorizar com aviso, a outra é lida", async () => {
  const w = mundo({ estado: {}, contas: { c1: [conta("act_1"), conta("act_2")] }, insights: (p) => (p.conta === "act_1" ? erro(401) : [linha(p)]) });
  const r = await w.rodar(() => false);
  assert.equal(r.aviso, RECONECTAR_META);
  assert.deepEqual([w.marcas, w.avisos, w.limpos], [[["act_1", "reautorizar"]], 1, 0]);
  assert.ok(w.gravados.every((g) => g.contaId === "act_2") && w.gravados.length > 0);
});

test("campo faltando numa conta: ela vai para erro sem gravar, a outra é lida, e a tarefa lança no fim", async () => {
  const w = mundo({ contas: { c1: [conta("act_1"), conta("act_2")] }, estado: {}, insights: (p) => (p.conta === "act_1" ? [{ valor_secreto: "123" }] : [linha(p)]) });
  await assert.rejects(w.rodar(), /^Error: meta_ads: sem código$/);
  assert.deepEqual(w.marcas, [["act_1", "erro"]]);
  assert.ok(w.gravados.length > 0 && w.gravados.every((g) => g.contaId === "act_2"));
  assert.match(logs.join(), /campos: valor_secreto/);
  assert.doesNotMatch(logs.join(), /123/);
});

test("prazo entre fatias: para e a rodada seguinte continua sem buraco", async () => {
  const w = mundo({ estado: {} });
  await w.rodar(() => w.gravados.length >= 3);
  assert.equal(w.gravados.length, 3);
  assert.deepEqual(w.leituras, []);
  await w.rodar();
  assert.ok(w.leituras.length > 0);
});

test("pendente: conexão sadia vira ativa e é lida; sem conexão, nada acontece (nem sino)", async () => {
  const ok = mundo({ status: "pendente" });
  await ok.rodar();
  assert.deepEqual([ok.ativadas, ok.status], [1, "ativa"]);
  assert.ok(ok.gravados.length > 0);
  for (const conexoes of [[], [{ id: "c1", sadia: false }]]) {
    const w = mundo({ status: "pendente", conexoes });
    assert.deepEqual(await w.rodar(), { feitas: 0, aviso: null });
    assert.deepEqual([w.status, w.avisos, w.marcas, w.pedidos], ["pendente", 0, [], []]);
  }
});
