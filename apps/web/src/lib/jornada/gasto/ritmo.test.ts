import assert from "node:assert/strict";
import { test } from "node:test";

import { diasEntre, somarDias } from "@/lib/resultados/periodo-anuncios";

import { fatias, lerEstado, type EstadoDoGasto } from "./ritmo";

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

test("cron parado 120 dias: relê 90, não 120", () => {
  const hoje = somarDias(HOJE, 120);
  const lidos = new Set<string>();
  rodada(completo(HOJE), hoje, lidos);
  assert.equal(lidos.size, 90);
  semBuraco(lidos, hoje, 90);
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
