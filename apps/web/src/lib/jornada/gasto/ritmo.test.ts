import assert from "node:assert/strict";
import { test } from "node:test";

import { diasEntre, somarDias } from "@/lib/resultados/periodo-anuncios";

import { diasDeCliques, fatias, lerEstado, type EstadoDoGasto, girar } from "./ritmo";

const CONTA = "1000000001";
const HOJE = "2026-12-24";
const novo = (): EstadoDoGasto => lerEstado({}, CONTA);

/** Roda até `limite` fatias e devolve o estado que ficou guardado, passado pelo JSON do banco. */
function rodada(estado: EstadoDoGasto, hoje: string, lidos: Set<string>, limite = Infinity): { estado: EstadoDoGasto; fatias: number } {
  const feitas = fatias(estado, hoje).slice(0, limite);
  for (const f of feitas) {
    const dias = diasEntre(f.de, f.ate);
    assert.ok(dias >= 0 && dias <= 6, `${f.de} a ${f.ate}`);
    for (let i = 0; i <= dias; i++) lidos.add(somarDias(f.de, i));
  }
  const ultimo = feitas.at(-1)?.depois ?? estado;
  return { estado: lerEstado(JSON.parse(JSON.stringify(ultimo)), CONTA), fatias: feitas.length };
}
/** Todo dia de `n` dias atrás até `hoje` foi lido. */
function semBuraco(lidos: Set<string>, hoje: string, n: number) {
  for (let i = 0; i < n; i++) assert.ok(lidos.has(somarDias(hoje, -i)), `faltou ${somarDias(hoje, -i)}`);
}
const completo = (hoje: string) => rodada(novo(), hoje, new Set()).estado;

test("primeira vez: os 90 dias, uma vez cada, com a semana de agora na frente", () => {
  const lidos = new Set<string>();
  const f = fatias(novo(), HOJE);
  assert.deepEqual([f[0].de, f[0].ate], ["2026-12-18", HOJE]);
  rodada(novo(), HOJE, lidos);
  assert.equal(lidos.size, 90);
  semBuraco(lidos, HOJE, 90);
  assert.equal(f.reduce((s, x) => s + diasEntre(x.de, x.ate) + 1, 0), 90);
});

test("a segunda rodada do dia é uma fatia só; a do dia seguinte relê 30 dias", () => {
  const depois = completo(HOJE);
  assert.deepEqual(fatias(depois, HOJE).map((f) => [f.de, f.ate]), [["2026-12-18", HOJE]]);
  const lidos = new Set<string>();
  const amanha = rodada(depois, "2026-12-25", lidos);
  assert.equal(lidos.size, 30);
  semBuraco(lidos, "2026-12-25", 30);
  assert.equal(fatias(amanha.estado, "2026-12-25").length, 1);
});

test("interrompida em qualquer ponto e retomada no mesmo dia, no outro ou dez dias depois: nenhum dia pulado", () => {
  const total = fatias(novo(), HOJE).length;
  for (let corte = 0; corte <= total; corte++) {
    for (const espera of [0, 1, 10]) {
      const lidos = new Set<string>();
      const hoje = somarDias(HOJE, espera);
      const { estado } = rodada(novo(), HOJE, lidos, corte);
      rodada(estado, hoje, lidos);
      semBuraco(lidos, hoje, corte === 0 ? 90 : 90 + espera);
    }
  }
});

test("uma fatia por rodada, um dia por rodada: o alvo do histórico não foge", () => {
  const lidos = new Set<string>();
  let estado = novo();
  for (let i = 0; i < 40; i++) estado = rodada(estado, somarDias(HOJE, i), lidos, 2).estado;
  assert.ok(lidos.has(somarDias(HOJE, -89)));
  assert.ok(!lidos.has(somarDias(HOJE, -90)));
  semBuraco(lidos, somarDias(HOJE, 39), 129);
});

test("cron parado 20 dias: volta do último dia lido, do mais velho para o mais novo, também em pedaços", () => {
  const hoje = somarDias(HOJE, 20);
  const f = fatias(completo(HOJE), hoje);
  assert.equal(f[0].de, HOJE);
  for (let corte = 0; corte <= f.length; corte++) {
    const lidos = new Set<string>();
    const { estado } = rodada(completo(HOJE), hoje, lidos, corte);
    rodada(estado, somarDias(hoje, 1), lidos);
    semBuraco(lidos, somarDias(hoje, 1), 22);
  }
});

test("cron parado 120 dias: lê todos, porque dia pulado contaria como lido sem gasto; o teto é 400", () => {
  const hoje = somarDias(HOJE, 120);
  const lidos = new Set<string>();
  rodada(completo(HOJE), hoje, lidos);
  assert.equal(lidos.size, 121);
  semBuraco(lidos, hoje, 121);
  const depois = new Set<string>();
  rodada(completo(HOJE), somarDias(HOJE, 900), depois);
  assert.equal(depois.size, 400);
});

test("a releitura de 30 dias que parou no meio recomeça", () => {
  const amanha = "2026-12-25";
  const { estado } = rodada(completo(HOJE), amanha, new Set(), 3);
  assert.notEqual(estado.trinta, amanha);
  const lidos = new Set<string>();
  rodada(estado, amanha, lidos);
  semBuraco(lidos, amanha, 30);
});

test("virada de mês, de ano e fevereiro bissexto", () => {
  assert.deepEqual([fatias(novo(), "2027-01-03")[0].de, fatias(novo(), "2028-03-02")[0].de], ["2026-12-28", "2028-02-25"]);
  const lidos = new Set<string>();
  rodada(novo(), "2028-03-02", lidos);
  assert.ok(lidos.has("2028-02-29"));
  assert.equal(lidos.size, 90);
});

test("estado de outra conta, vazio ou estragado: começa do zero na conta de agora", () => {
  const vazio = { conta: CONTA, ultimo: null, historico: null, alvo: null, trinta: null };
  for (const ruim of [{}, { ...completo(HOJE), conta: "1000000002" }, { ...completo(HOJE), historico: "ontem" }, { ...completo(HOJE), alvo: null }, { conta: CONTA, ultimo: 5 }]) {
    assert.deepEqual(lerEstado(ruim, CONTA), vazio);
  }
  assert.deepEqual(lerEstado({ ...completo(HOJE) }, CONTA), completo(HOJE));
});

test("com a agenda de 6 em 6 h, toda loja passa pela frente, também com 2, 3, 4 e 72 lojas", () => {
  /** O mesmo giro de `emRodizio`, em `vendas/rodada.ts`. */
  const daRodada = (l: string[], agora: number) => l[Math.floor(agora / 300_000) % l.length];
  for (const n of [1, 2, 3, 4, 6, 8, 12, 24, 72]) {
    const lojas = Array.from({ length: n }, (_, i) => `loja-${i}`);
    const naFrente = new Set<string>();
    for (let r = 0; r < n; r++) {
      const agora = Date.parse("2026-12-24T03:17:00Z") + r * 6 * 3_600_000;
      naFrente.add(daRodada(girar(lojas, agora), agora));
    }
    assert.equal(naFrente.size, n);
  }
  assert.deepEqual(girar([], 0), []);
});

/** Roda os dias até `limite`, como a tarefa, e devolve o que ficou guardado. */
function cliques(guardado: unknown, hoje: string, limite = Infinity) {
  const feitos = diasDeCliques(guardado, hoje).slice(0, limite);
  return { dias: feitos.map((d) => d.dia), estado: feitos.length ? JSON.parse(JSON.stringify(feitos.at(-1)!.depois)) : guardado };
}
const faixa = (de: string, ate: string) => Array.from({ length: diasEntre(de, ate) + 1 }, (_, i) => somarDias(de, i));
const ONTEM = "2026-12-23";
const MAIS_VELHO = "2026-09-26";

test("cliques, primeira vez: ontem, hoje e o histórico para trás até 89 dias", () => {
  const r = cliques(undefined, HOJE);
  assert.deepEqual(r.dias.slice(0, 4), [ONTEM, HOJE, "2026-12-22", "2026-12-21"]);
  assert.equal(r.dias.at(-1), MAIS_VELHO);
  assert.deepEqual([...r.dias].sort(), faixa(MAIS_VELHO, HOJE));
  assert.deepEqual(r.estado, { de: MAIS_VELHO, ate: ONTEM });
  assert.deepEqual(cliques({ de: "ontem", ate: 3 }, HOJE).dias, r.dias);
});

test("cliques: os dias para a frente vêm antes e não são histórico; os de trás são", () => {
  const dias = diasDeCliques({ de: "2026-12-01", ate: "2026-12-18" }, HOJE);
  assert.deepEqual(dias.map((d) => d.historico), dias.map((d) => d.dia < "2026-12-01"));
  assert.ok(dias.findIndex((d) => d.historico) === 6);
});

test("cliques, rodada comum: só ontem e hoje; hoje não conta como lido por inteiro", () => {
  const r = cliques({ de: MAIS_VELHO, ate: ONTEM }, HOJE);
  assert.deepEqual(r.dias, [ONTEM, HOJE]);
  assert.deepEqual(r.estado, { de: MAIS_VELHO, ate: ONTEM });
});

test("cliques, parada de dias: lê do primeiro que falta, sem pular", () => {
  const r = cliques({ de: "2026-11-01", ate: "2026-12-18" }, HOJE);
  assert.deepEqual(r.dias.slice(0, 6), faixa("2026-12-19", HOJE));
  assert.deepEqual(r.dias.slice(6), faixa(MAIS_VELHO, "2026-10-31").reverse());
  assert.deepEqual(r.estado, { de: MAIS_VELHO, ate: ONTEM });
});

test("cliques, falha no meio: a rodada seguinte recomeça no mesmo dia, e nenhum dia fica sem ler", () => {
  for (const inicial of [undefined, { de: "2026-11-01", ate: "2026-12-18" }]) {
    let estado: unknown = inicial;
    const lidos = new Set<string>(inicial ? faixa(inicial.de, inicial.ate) : []);
    let rodadas = 0;
    while ((estado as { de?: string } | undefined)?.de !== MAIS_VELHO) {
      const todos = diasDeCliques(estado, HOJE);
      const r = cliques(estado, HOJE, 4);
      r.dias.forEach((d) => lidos.add(d));
      estado = r.estado;
      // O primeiro que não leu volta na próxima.
      if (todos[4]) assert.ok(cliques(estado, HOJE).dias.includes(todos[4].dia), `sumiu ${todos[4].dia}`);
      assert.ok(++rodadas < 60);
    }
    assert.deepEqual([...lidos].sort(), faixa(MAIS_VELHO, HOJE));
  }
});

test("cliques, parada maior que 90 dias: começa no dia mais velho que o Google aceita e não finge que leu o resto", () => {
  const r = cliques({ de: "2026-01-01", ate: "2026-05-01" }, HOJE, 1);
  assert.deepEqual(r.dias, [MAIS_VELHO]);
  assert.deepEqual(r.estado, { de: MAIS_VELHO, ate: MAIS_VELHO });
  assert.deepEqual(cliques({ de: "2026-01-01", ate: "2026-05-01" }, HOJE).dias, faixa(MAIS_VELHO, HOJE));
});
