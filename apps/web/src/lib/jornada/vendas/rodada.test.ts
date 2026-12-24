import assert from "node:assert/strict";
import { test } from "node:test";

import { AGENDA_DA_FAXINA, executarRodada, motivoSemDado, TAREFAS, type DepsDaRodada, type FonteAberta, type Tarefa } from "./rodada";

const INICIO = Date.parse("2026-12-24T12:00:00Z");
const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";

type Fechada = { loja: string; fonte: string; ok: boolean; aviso: string | null; feitas: number };

function mundo(o: { lojas?: string[] | Error; ocupadas?: string[]; inicio?: number } = {}) {
  const chamadas: string[] = [];
  const fechadas: Fechada[] = [];
  const cursores = new Map<string, string>();
  const estados: Record<string, unknown>[] = [];
  const relogio = { agora: o.inicio ?? INICIO };
  const deps: DepsDaRodada = {
    agora: () => relogio.agora,
    lojas: async () => {
      chamadas.push("lojas");
      if (o.lojas instanceof Error) throw o.lojas;
      return o.lojas ?? [A];
    },
    abrir: async (tenantId, fonte) => {
      chamadas.push(`abrir ${fonte} ${tenantId}`);
      if (o.ocupadas?.includes(`${fonte} ${tenantId}`)) return null;
      return { tenantId, fonte, trava: "t", cursor: cursores.get(`${fonte} ${tenantId}`) ?? null, estado: {} };
    },
    avancar: async (f: FonteAberta, cursor) => void cursores.set(`${f.fonte} ${f.tenantId}`, cursor ?? ""),
    fechar: async (f, fim) => {
      fechadas.push({ loja: f.tenantId, fonte: f.fonte, ...fim });
      estados.push(f.estado);
    },
    limpar: async () => {
      chamadas.push("limpar");
      return { eventos: 3 };
    },
  };
  return { deps, chamadas, fechadas, estados, cursores, relogio };
}

const tarefa = (fonte: string, rodar: Tarefa["rodar"], prazoMs = 60_000): Tarefa => ({ fonte, prazoMs, rodar });
const nada: Tarefa["rodar"] = async () => ({ feitas: 0, aviso: null });

test("nenhuma loja ligada: só a lista é lida", async () => {
  const m = mundo({ lojas: [] });
  const r = await executarRodada(m.deps, [tarefa("bling", nada)], null);
  assert.deepEqual(r, { lojas: 0, feitas: {}, limpos: null, erros: 0 });
  assert.deepEqual(m.chamadas, ["lojas"]);
});

test("a agenda da faxina só limpa, e as outras rodadas nunca limpam", async () => {
  const m = mundo();
  assert.deepEqual(await executarRodada(m.deps, [tarefa("bling", nada)], AGENDA_DA_FAXINA), { lojas: 0, feitas: {}, limpos: { eventos: 3 }, erros: 0 });
  assert.deepEqual(m.chamadas, ["limpar"]);
  const outra = mundo();
  await executarRodada(outra.deps, [tarefa("bling", nada)], "*/5 * * * *");
  assert.ok(!outra.chamadas.includes("limpar"));
});

test("tarefa que falha guarda o motivo sem dado pessoal, solta a trava, e as outras tarefas e lojas seguem", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const m = mundo({ lojas: [A, B] });
  const r = await executarRodada(m.deps, [
    tarefa("bling", async (c) => {
      if (c.tenantId === A) throw new Error("Key (phone)=(+5511900000000) already exists");
      return { feitas: 2, aviso: null };
    }),
    tarefa("vendas", async () => ({ feitas: 1, aviso: "um aviso" })),
  ], null);
  assert.deepEqual(r, { lojas: 2, feitas: { bling: 2, vendas: 2 }, limpos: null, erros: 1 });
  assert.deepEqual(m.fechadas.find((f) => f.loja === A && f.fonte === "bling"), { loja: A, fonte: "bling", ok: false, aviso: "erro inesperado", feitas: 0 });
  assert.deepEqual(m.fechadas.find((f) => f.loja === B && f.fonte === "vendas"), { loja: B, fonte: "vendas", ok: true, aviso: "um aviso", feitas: 1 });
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map((c) => c.arguments)), /5511900000000/);
});

test("trava de outra rodada: a tarefa é pulada nesta loja, sem erro", async () => {
  const m = mundo({ ocupadas: [`bling ${A}`] });
  let rodou = 0;
  const r = await executarRodada(m.deps, [tarefa("bling", async () => ({ feitas: ++rodou, aviso: null }))], null);
  assert.equal(rodou, 0);
  assert.equal(r.erros, 0);
  assert.deepEqual(m.fechadas, []);
});

test("cada tarefa tem o prazo dela: a que estoura para, e a seguinte começa com o prazo inteiro", async () => {
  const m = mundo({ lojas: [A, B] });
  const ordem: string[] = [];
  await executarRodada(m.deps, [
    tarefa("bling", async (c) => {
      let voltas = 0;
      while (!c.acabou()) {
        voltas += 1;
        m.relogio.agora += 10_000;
      }
      ordem.push(`bling ${voltas}`);
      return { feitas: voltas, aviso: null };
    }, 30_000),
    tarefa("vendas", async (c) => {
      ordem.push(`vendas ${c.acabou()}`);
      return { feitas: 0, aviso: null };
    }),
  ], null);
  // A segunda loja do bling fica para a próxima rodada.
  assert.deepEqual(ordem, ["bling 3", "vendas false", "vendas false"]);
});

test("o prazo da rodada inteira segura as tarefas: depois dele nenhuma começa", async () => {
  const m = mundo();
  let rodou = false;
  await executarRodada(m.deps, [
    tarefa("bling", async () => {
      m.relogio.agora += 245_000;
      return { feitas: 0, aviso: null };
    }),
    tarefa("vendas", async () => {
      rodou = true;
      return { feitas: 0, aviso: null };
    }),
  ], null);
  assert.equal(rodou, false);
});

test("a primeira loja muda a cada 5 min: uma loja grande não deixa as outras para sempre no fim", async () => {
  const primeiras: string[] = [];
  for (const inicio of [INICIO, INICIO + 300_000]) {
    const m = mundo({ lojas: [A, B], inicio });
    const vistas: string[] = [];
    await executarRodada(m.deps, [tarefa("bling", async (c) => { vistas.push(c.tenantId); return { feitas: 0, aviso: null }; })], null);
    primeiras.push(vistas[0]);
    assert.equal(vistas.length, 2);
  }
  assert.notEqual(primeiras[0], primeiras[1]);
});

test("o cursor chega à tarefa e só anda quando ela manda", async () => {
  const m = mundo();
  const vistos: (string | null)[] = [];
  const t = tarefa("bling", async (c) => {
    vistos.push(c.cursor);
    await c.avancar("c1");
    return { feitas: 1, aviso: null };
  });
  await executarRodada(m.deps, [t], null);
  await executarRodada(m.deps, [t], null);
  assert.deepEqual(vistos, [null, "c1"]);
});

test("o estado que a tarefa gravou é o que fica ao fechar, dando certo ou não", async (t) => {
  t.mock.method(console, "error", () => {});
  const m = mundo();
  await executarRodada(m.deps, [
    tarefa("bling", async (c) => { await c.avancar("c1", { dia: "x" }); return { feitas: 1, aviso: null }; }),
    tarefa("vendas", async (c) => { await c.avancar("c1", { dia: "y" }); throw new Error("journey_sales: 57014"); }),
  ], null);
  assert.deepEqual(m.estados, [{ dia: "x" }, { dia: "y" }]);
});

test("falha ao ler as lojas sobe: a rota responde 500", async () => {
  await assert.rejects(executarRodada(mundo({ lojas: new Error("tenant_settings: 57014") }).deps, [tarefa("bling", nada)], null));
});

test("motivoSemDado deixa passar só `lugar: código`", () => {
  assert.equal(motivoSemDado(new Error("journey_sales: 57014")), "journey_sales: 57014");
  assert.equal(motivoSemDado(new Error("journey_identify: sem código")), "journey_identify: sem código");
  assert.equal(motivoSemDado(new Error("maria: 5511900000000")), "erro inesperado");
  assert.equal(motivoSemDado(new Error("falhou para fulana@exemplo.com.br")), "erro inesperado");
  assert.equal(motivoSemDado("x"), "erro inesperado");
});

test("as tarefas: crédito depois das vendas, conversões depois dele, o reprocessamento por último, uma fonte cada", () => {
  assert.deepEqual(TAREFAS.map((t) => t.fonte), ["bling", "yampi", "vendas", "credito", "conversoes", "reprocessar"]);
  // Os prazos das outras já somam os 240 s da rodada. O reprocessamento, por último, só leva o que sobrar: o prazo da
  // rodada o segura.
  const reprocessar = TAREFAS.at(-1)!;
  assert.ok(TAREFAS.slice(0, -1).reduce((s, t) => s + t.prazoMs, 0) <= 240_000);
  assert.ok(reprocessar.prazoMs <= 120_000);
});

test("`pendentes`: perguntada uma vez, e só as lojas devolvidas são abertas, na ordem do rodízio", async () => {
  const m = mundo({ lojas: [A, B], inicio: 300_000 });
  const perguntas: string[][] = [];
  await executarRodada(m.deps, [{ ...tarefa("reprocessar", nada), pendentes: async (l) => (perguntas.push(l), [A, B]) }], null);
  assert.deepEqual(perguntas, [[B, A]]);
  assert.deepEqual(m.chamadas, ["lojas", `abrir reprocessar ${B}`, `abrir reprocessar ${A}`]);
  const so = mundo({ lojas: [A, B] });
  await executarRodada(so.deps, [{ ...tarefa("reprocessar", nada), pendentes: async () => [B] }], null);
  assert.deepEqual(so.chamadas, ["lojas", `abrir reprocessar ${B}`]);
});

test("`pendentes` sem loja ou sem tempo não é chamada; quando falha, conta um erro e a tarefa é pulada", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  let vezes = 0;
  const pendentes = async () => (vezes++, [] as string[]);
  await executarRodada(mundo({ lojas: [] }).deps, [{ ...tarefa("reprocessar", nada), pendentes }], null);
  const cheia = mundo();
  await executarRodada(cheia.deps, [
    tarefa("bling", async () => ((cheia.relogio.agora += 245_000), { feitas: 0, aviso: null })),
    { ...tarefa("reprocessar", nada), pendentes },
  ], null);
  assert.equal(vezes, 0);
  const m = mundo();
  const r = await executarRodada(m.deps, [{ ...tarefa("reprocessar", nada), pendentes: async () => { throw new Error("journey_sources: 57014"); } }], null);
  assert.deepEqual([r.erros, m.chamadas], [1, ["lojas"]]);
  assert.deepEqual(log.mock.calls.at(-1)?.arguments, ["[jornada/cron] reprocessar: journey_sources: 57014"]);
});

test("tarefa que reparte: a loja de fila cheia leva só a parte dela, e a última ainda tem vez", async () => {
  const lojas = ["l1", "l2", "l3"];
  const m = mundo({ lojas, inicio: 0 });
  const usado: number[] = [];
  const cheia: Tarefa = { fonte: "conversoes", prazoMs: 30_000, repartir: true, rodar: async (c) => {
    const de = m.relogio.agora;
    while (!c.acabou()) m.relogio.agora += 1_000;
    usado.push(m.relogio.agora - de);
    return { feitas: 1, aviso: null };
  } };
  const r = await executarRodada(m.deps, [cheia], null);
  assert.deepEqual([usado, r.feitas], [[10_000, 10_000, 10_000], { conversoes: 3 }]);
});
