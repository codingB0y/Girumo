import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";

import { ZernioError } from "@/lib/ig/transport/types";
import { motivoSemDado } from "@/lib/jornada/vendas/rodada";

import type { LinhaDeGasto } from "./casar";
import { criarTarefaMeta, RECONECTAR_META, type DepsDaMeta } from "./meta";
import { Interrompido } from "./meta-zernio";
import type { ContaDaMeta, ConexaoDaMeta, PedidoDeInsights } from "./meta-zernio";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const AGORA = new Date("2026-12-24T12:00:00Z");
const conta = (id: string, o: Partial<ContaDaMeta> = {}): ContaDaMeta => ({ id, nome: `Conta ${id}`, moeda: "BRL", fuso: "America/Sao_Paulo", ...o });
const EM_DIA = (c: string) => ({ conta: c, ultimo: "2026-12-24", historico: "2026-09-26", alvo: "2026-09-26", trinta: "2026-12-20", versao: 2 });
const linha = (p: PedidoDeInsights, spend = "10.00") => ({
  date_start: p.de, campaign_id: "1200", campaign_name: "Campanha Exemplo", spend, impressions: "10", clicks: "1",
  ...(p.nivel === "ad" ? { adset_id: "2200", ad_id: "3200" } : {}),
});
const erro = (status: number) => new ZernioError(status, "api_error", `http_${status}`, null, "x");

type Opcoes = {
  conexoes?: ConexaoDaMeta[] | Error;
  contas?: Record<string, ContaDaMeta[] | Error>;
  insights?: (p: PedidoDeInsights) => unknown[] | Error;
  guardadas?: { id: string }[];
  estado?: Record<string, unknown>;
  semConexao?: boolean;
  /** O banco ainda sem a coluna das conversas. */
  semColuna?: boolean;
  status?: "ativa" | "reautorizar" | "pendente";
};

function mundo(o: Opcoes = {}) {
  const w = {
    pedidos: [] as PedidoDeInsights[],
    contas: [] as unknown[],
    marcas: [] as [string | null, string][],
    textos: [] as (string | null)[],
    leituras: [] as string[],
    avisos: 0,
    limpos: 0,
    status: o.status ?? ("ativa" as "ativa" | "reautorizar" | "pendente"),
    ativadas: 0,
    gravados: [] as { linhas: LinhaDeGasto[]; contaId: string; de: string | null; ate: string | null }[],
    estado: o.estado ?? { contas: { act_1: EM_DIA("act_1") } },
    rodar: (acabou: () => boolean = () => false) =>
      criarTarefaMeta(deps).rodar({
        tenantId: LOJA, agora: AGORA, cursor: null, estado: w.estado, acabou,
        avancar: async (_c, estado) => void (w.estado = JSON.parse(JSON.stringify(estado))),
      }),
  };
  const jogar = <T>(v: T | Error) => { if (v instanceof Error) throw v; return v; };
  const deps: DepsDaMeta = {
    conexao: async (t) => (assert.equal(t, LOJA), o.semConexao ? null : { perfil: "perfil1", status: w.status, escreve: false, contaDosPublicos: null }),
    cliente: () => ({
      conexoes: async () => jogar(o.conexoes ?? [{ id: "c1", sadia: true }]),
      contas: async (c) => jogar(o.contas?.[c] ?? [conta("act_1")]),
      insights: async (p) => (w.pedidos.push(p), jogar(o.insights?.(p) ?? (p.nivel === "account" ? [] : [linha(p)]))),
    }),
    ativar: async () => void ((w.status = "ativa"), w.ativadas++),
    guardaConversas: async () => o.semColuna !== true,
    guardadas: async () => (o.guardadas ?? []).map((c) => c.id),
    marcarCaida: async () => { if (w.status === "ativa") { w.status = "reautorizar"; w.avisos++; } },
    marcarSadia: async () => void ((w.status = "ativa"), w.limpos++),
    salvarConta: async (...a) => void w.contas.push(a),
    marcarConta: async (_t, plataforma, contaId, m) => (assert.equal(plataforma, "meta"), w.textos.push(m.erro), void w.marcas.push([contaId, m.status])),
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
  const w = mundo({ insights: (p) => (p.nivel === "account" ? [] : [linha(p, p.nivel === "ad" ? "9.00" : "10.00")]) });
  assert.deepEqual(await w.rodar(), { feitas: 2, aviso: null });
  // A conta primeiro: o gasto que cair entre as consultas não faz a conta passar a soma das campanhas.
  assert.deepEqual(w.pedidos.map((p) => [p.conta, p.nivel, p.de, p.ate]), ["account", "ad", "campaign"].map((n) => ["act_1", n, "2026-12-18", "2026-12-24"]));
  assert.deepEqual(w.gravados[0].linhas.map((l) => l.custo), [9, 1]);
  assert.deepEqual([w.gravados[0].contaId, w.gravados[0].de, w.gravados[0].ate], ["act_1", "2026-12-18", "2026-12-24"]);
  assert.deepEqual(w.contas, [[LOJA, "meta", { id: "act_1", nome: "Conta act_1", moeda: "BRL", fuso: "America/Sao_Paulo" }]]);
  assert.deepEqual([w.leituras, w.limpos, logs], [["act_1"], 1, []]);
});

test("primeira vez: 90 dias em fatias; duas contas, cada uma com a sua janela e estado", async () => {
  const w = mundo({ estado: {}, conexoes: [{ id: "c1", sadia: true }, { id: "c2", sadia: true }], contas: { c1: [conta("act_1")], c2: [conta("act_2"), conta("act_1")] } });
  await w.rodar();
  for (const c of ["act_1", "act_2"]) {
    const dias = new Set(w.gravados.filter((g) => g.contaId === c).flatMap((g) => Array.from({ length: 7 }, (_, i) => new Date(Date.parse(g.de!) + i * 86_400_000).toISOString().slice(0, 10)).filter((d) => d <= g.ate!)));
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

test("429: para tudo sem gravar e sem marcar", async () => {
  const w = mundo({ insights: () => erro(429), contas: { c1: [conta("act_1"), conta("act_2")] } });
  await assert.rejects(w.rodar());
  assert.deepEqual([w.gravados, w.leituras, w.marcas, w.pedidos.length, w.limpos], [[], [], [], 1, 0]);
});

test("demora ou 5xx numa conta: ela fica com erro, a outra é lida, a queda é tratada e a tarefa lança no fim", async () => {
  for (const status of [0, 503]) {
    const w = mundo({ estado: {}, conexoes: [{ id: "c1", sadia: true }, { id: "c2", sadia: false }], contas: { c1: [conta("act_1"), conta("act_2")] }, insights: (p) => (p.conta === "act_1" ? erro(status) : p.nivel === "account" ? [] : [linha(p)]) });
    await assert.rejects(w.rodar(), /^Error: meta_ads: sem código$/);
    assert.deepEqual([w.marcas, w.avisos], [[["act_1", "erro"]], 1]);
    assert.ok(w.gravados.length > 0 && w.gravados.every((g) => g.contaId === "act_2"));
  }
});

test("uma conexão caída basta para pedir para reconectar; as sadias são lidas", async () => {
  const w = mundo({ conexoes: [{ id: "c1", sadia: true }, { id: "c2", sadia: false }] });
  assert.equal((await w.rodar()).aviso, RECONECTAR_META);
  assert.deepEqual([w.avisos, w.limpos, w.gravados.length], [1, 0, 1]);
});

test("conta guardada que a Meta não mostra mais: erro com texto fixo, só quando as conexões estão sadias", async () => {
  const w = mundo({ guardadas: [{ id: "act_1" }, { id: "act_sumida" }] });
  await w.rodar();
  assert.deepEqual(w.marcas, [["act_sumida", "erro"]]);
  assert.equal(w.textos[0], "A Meta não mostra mais esta conta.");
  const comQueda = mundo({ guardadas: [{ id: "act_sumida" }], conexoes: [{ id: "c1", sadia: true }, { id: "c2", sadia: false }] });
  await comQueda.rodar();
  assert.deepEqual(comQueda.marcas, []);
});

test("403 de plano ou complemento não é reconectar; reconnect_required e token_expired são, em qualquer status", async () => {
  const comCodigo = (status: number, codigo: string) => new ZernioError(status, "api_error", codigo, null, "x");
  const plano = mundo({ insights: () => comCodigo(403, "ADS_ADDON_REQUIRED") });
  await assert.rejects(plano.rodar());
  assert.deepEqual([plano.marcas, plano.avisos], [[["act_1", "erro"]], 0]);
  for (const codigo of ["reconnect_required", "token_expired"]) {
    const w = mundo({ insights: () => comCodigo(400, codigo) });
    assert.equal((await w.rodar()).aviso, RECONECTAR_META);
    assert.deepEqual([w.marcas, w.avisos], [[["act_1", "reautorizar"]], 1]);
  }
});

test("prazo da rodada cortou a leitura: não grava, não é erro, lembra `curto` e não dá a conexão por sadia", async () => {
  const w = mundo({ estado: {}, insights: () => new Interrompido() });
  assert.deepEqual(await w.rodar(), { feitas: 0, aviso: null });
  assert.deepEqual([w.gravados, w.marcas, w.limpos, logs], [[], [], 0, []]);
  assert.equal((w.estado as { contas: { act_1: { curto: boolean } } }).contas.act_1.curto, true);
});

test("`curto`: dia a dia, o estado avança a cada dia, para trás no histórico e para a frente no resto", async () => {
  const w = mundo({ estado: { contas: { act_1: { curto: true, versao: 2 } } } });
  await w.rodar(() => w.gravados.length >= 3);
  assert.deepEqual(w.gravados.map((g) => [g.de, g.ate]), ["24", "23", "22"].map((d) => [`2026-12-${d}`, `2026-12-${d}`]));
  assert.deepEqual(w.leituras, []);
  const guardado = () => (w.estado as { contas: { act_1: { ultimo: string; historico: string; curto: boolean } } }).contas.act_1;
  assert.deepEqual([guardado().ultimo, guardado().historico, guardado().curto], ["2026-12-24", "2026-12-22", true]);
  w.gravados.length = 0;
  await w.rodar();
  assert.ok(w.gravados.every((g) => g.de === g.ate));
  assert.equal(guardado().historico, "2026-09-26");
  const dias = w.gravados.map((g) => g.de!);
  assert.deepEqual(dias.slice(0, 2), ["2026-12-18", "2026-12-19"]);
  assert.deepEqual(dias.slice(7, 9), ["2026-12-21", "2026-12-20"]);
  assert.ok(w.leituras.length > 0);
});

test("mais de 3000 linhas na janela: um dia por gravação, os vazios também", async () => {
  const muitas = (p: PedidoDeInsights) => Array.from({ length: 3001 }, (_, i) => ({ ...linha(p), ad_id: String(i), spend: "0.01" }));
  const w = mundo({ insights: (p) => (p.nivel === "account" ? [] : p.nivel === "ad" ? muitas(p) : [linha(p, "30.01")]) });
  await w.rodar();
  assert.deepEqual(w.gravados.map((g) => [g.de, g.ate, g.linhas.length > 0]), [18, 19, 20, 21, 22, 23, 24].map((d) => [`2026-12-${d}`, `2026-12-${d}`, d === 18]));
});

test("a conta gastou mais que as campanhas num dia (campanha apagada): só grava por cima, nada é apagado", async () => {
  const conta_ = (spend: string) => (p: PedidoDeInsights) => (p.nivel === "account" ? [{ date_start: p.de, spend }] : [linha(p)]);
  const sumiu = mundo({ insights: conta_("10.06") });
  await sumiu.rodar();
  assert.deepEqual(sumiu.gravados.map((g) => [g.contaId, g.de, g.ate]), [["act_1", null, null]]);
  assert.match(logs.join(), /a conta gastou mais que as campanhas/);
  const centavos = mundo({ insights: conta_("10.05") });
  await centavos.rodar();
  assert.equal(centavos.gravados[0].de, "2026-12-18");
});

test("401 numa conta: ela vai para reautorizar com aviso, a outra é lida", async () => {
  const w = mundo({ estado: {}, contas: { c1: [conta("act_1"), conta("act_2")] }, insights: (p) => (p.conta === "act_1" ? erro(401) : p.nivel === "account" ? [] : [linha(p)]) });
  const r = await w.rodar(() => false);
  assert.equal(r.aviso, RECONECTAR_META);
  assert.deepEqual([w.marcas, w.avisos, w.limpos], [[["act_1", "reautorizar"]], 1, 0]);
  assert.ok(w.gravados.every((g) => g.contaId === "act_2") && w.gravados.length > 0);
});

test("campo faltando numa conta: ela vai para erro sem gravar, a outra é lida, e a tarefa lança no fim", async () => {
  const w = mundo({ contas: { c1: [conta("act_1"), conta("act_2")] }, estado: {}, insights: (p) => (p.conta === "act_1" ? [{ valor_secreto: "123" }] : p.nivel === "account" ? [] : [linha(p)]) });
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

type Contas = { contas: Record<string, { versao?: number; curto?: boolean }> };
const semVersao = (c: string) => ({ ...EM_DIA(c), versao: undefined });
const diasPedidos = (pedidos: PedidoDeInsights[]) => {
  const de = pedidos.map((p) => p.de).sort()[0];
  return [de, pedidos.map((p) => p.ate).sort().at(-1)];
};

test("estado sem versão: relê os 90 dias uma vez, e a rodada seguinte lê só os 7", async () => {
  const w = mundo({ estado: { contas: { act_1: semVersao("act_1") } } });
  await w.rodar();
  assert.deepEqual(diasPedidos(w.pedidos), ["2026-09-26", "2026-12-24"]);
  assert.equal((w.estado as Contas).contas.act_1.versao, 2);
  w.pedidos.length = 0;
  await w.rodar();
  assert.deepEqual(diasPedidos(w.pedidos), ["2026-12-18", "2026-12-24"]);
});

test("releitura interrompida: a versão fica gravada e a seguinte continua de onde parou; `curto` se mantém", async () => {
  const w = mundo({ estado: { contas: { act_1: semVersao("act_1") } } });
  await w.rodar(() => w.gravados.length >= 3);
  assert.equal((w.estado as Contas).contas.act_1.versao, 2);
  w.pedidos.length = 0;
  await w.rodar();
  assert.ok(w.pedidos.filter((p) => p.ate === "2026-12-24").length === 3);
  assert.ok(w.pedidos.length < 14 * 3);

  const curto = mundo({ estado: { contas: { act_1: { ...semVersao("act_1"), curto: true } } } });
  await curto.rodar(() => curto.gravados.length >= 2);
  assert.ok(curto.gravados.every((g) => g.de === g.ate));
  assert.deepEqual([(curto.estado as Contas).contas.act_1.curto, (curto.estado as Contas).contas.act_1.versao], [true, 2]);

  const cortado = mundo({ estado: {}, insights: () => new Interrompido() });
  await cortado.rodar();
  assert.equal((cortado.estado as Contas).contas.act_1.versao, 2);
});

test("conversas em formato inesperado: um aviso por janela, só com nomes, e o gasto entra", async () => {
  const w = mundo({ insights: (p) => (p.nivel === "account" ? [] : [{ ...linha(p), actions: "valor-secreto" }]) });
  assert.deepEqual(await w.rodar(), { feitas: 1, aviso: null });
  assert.equal(logs.length, 1);
  assert.match(logs[0], new RegExp(`^\\[jornada/meta\\] ${LOJA}: conversas em formato inesperado, campos: actions,`));
  assert.doesNotMatch(logs[0], /valor-secreto|10\.00/);
  assert.deepEqual(w.gravados[0].linhas.map((l) => [l.custo, l.conversas]), [[10, null]]);
});

test("banco ainda sem a coluna das conversas: não gasta a releitura do histórico, e ela vem depois", async () => {
  const antigo = { conta: "act_1", ultimo: "2026-12-24", historico: "2026-09-26", alvo: "2026-09-26", trinta: "2026-12-20" };
  const antes = mundo({ estado: { contas: { act_1: antigo } }, semColuna: true });
  await antes.rodar();
  assert.equal(antes.gravados.length, 1);
  assert.equal((antes.estado as { contas: { act_1: { versao?: number } } }).contas.act_1.versao, undefined);
  const depois = mundo({ estado: antes.estado });
  await depois.rodar();
  assert.equal(depois.gravados.length, 13);
});

test("releitura do histórico: a conta que já estava lida marca a leitura já na semana atual", async () => {
  const antigo = { conta: "act_1", ultimo: "2026-12-24", historico: "2026-09-26", alvo: "2026-09-26", trinta: "2026-12-20" };
  let voltas = 0;
  const w = mundo({ estado: { contas: { act_1: antigo } } });
  await w.rodar(() => ++voltas > 2);
  assert.deepEqual([w.gravados.length < 13, w.leituras.length > 0], [true, true]);
  // O resto, na rodada seguinte, continua marcando.
  const resto = mundo({ estado: w.estado });
  await resto.rodar(() => false);
  assert.equal(resto.leituras.length > 0, true);
});
