import assert from "node:assert/strict";
import { test } from "node:test";

import { avaliar, MIN_PESSOAS } from "./avaliar";

/** mulberry32: sorteio com semente, a simulação dá o mesmo número toda vez. */
function sorteador(semente: number): () => number {
  let a = semente;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fração das rodadas em que algum dia do teste mostrou vencedor. */
function comVencedor(taxas: number[], porDia: number, dias: number, rodadas: number, semente: number): number {
  const r = sorteador(semente);
  let n = 0;
  for (let i = 0; i < rodadas; i++) {
    const lados = taxas.map(() => ({ pessoas: 0, converteram: 0 }));
    for (let d = 0; d < dias; d++) {
      lados.forEach((l, j) => {
        for (let p = 0; p < porDia; p++) {
          l.pessoas++;
          if (r() < taxas[j]) l.converteram++;
        }
      });
      if (avaliar(lados).estado === "vencedor") {
        n++;
        break;
      }
    }
  }
  return n / rodadas;
}

test("antes do mínimo diz quantas pessoas faltam", () => {
  assert.deepEqual(avaliar([{ pessoas: 40, converteram: 20 }, { pessoas: 110, converteram: 0 }]), {
    estado: "poucas", faltam: MIN_PESSOAS - 40,
  });
  assert.deepEqual(avaliar([{ pessoas: 0, converteram: 0 }, { pessoas: 0, converteram: 0 }]), {
    estado: "poucas", faltam: 2 * MIN_PESSOAS,
  });
});

test("com menos de dez conversões não decide", () => {
  assert.equal(avaliar([{ pessoas: 5000, converteram: 0 }, { pessoas: 5000, converteram: 9 }]).estado, "sem_vencedor");
});

test("ninguém ou todo mundo converteu dos dois lados: sem vencedor", () => {
  assert.equal(avaliar([{ pessoas: 500, converteram: 500 }, { pessoas: 500, converteram: 500 }]).estado, "sem_vencedor");
});

test("diferença grande tem vencedor, e é o de maior taxa", () => {
  assert.deepEqual(avaliar([{ pessoas: 1000, converteram: 50 }, { pessoas: 1000, converteram: 120 }]), { estado: "vencedor", opcao: 1 });
  assert.deepEqual(avaliar([{ pessoas: 1000, converteram: 120 }, { pessoas: 1000, converteram: 50 }]), { estado: "vencedor", opcao: 0 });
});

test("com três opções, o vencedor passa contra as duas", () => {
  assert.equal(avaliar([
    { pessoas: 1000, converteram: 50 }, { pessoas: 1000, converteram: 120 }, { pessoas: 1000, converteram: 118 },
  ]).estado, "sem_vencedor");
  assert.deepEqual(avaliar([
    { pessoas: 1000, converteram: 50 }, { pessoas: 1000, converteram: 60 }, { pessoas: 1000, converteram: 160 },
  ]), { estado: "vencedor", opcao: 2 });
});

test("opções iguais, olhando todos os dias por 30 dias: falso vencedor em até 5% das mil rodadas", () => {
  for (const taxa of [0.05, 0.1, 0.2]) {
    for (const k of [2, 3]) {
      const falsos = comVencedor(new Array(k).fill(taxa), 50, 30, 1000, 7 + k);
      assert.ok(falsos <= 0.05, `taxa ${taxa}, ${k} opções: ${falsos}`);
    }
  }
});

test("diferença grande aparece dentro dos 30 dias", () => {
  assert.ok(comVencedor([0.05, 0.1], 100, 30, 200, 3) > 0.95);
});
