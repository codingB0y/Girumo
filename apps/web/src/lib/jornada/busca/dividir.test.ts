import assert from "node:assert/strict";
import { test } from "node:test";

import { dividirPorPalavra, NAO_INFORMADA, OUTRAS_PALAVRAS } from "./dividir";

const P = "loja-exemplo.com.br/vestido";
const Q = "loja-exemplo.com.br/saia";
const c = (dia: string, consulta: string, cliques: number, pagina = P) => ({ pagina, dia, consulta, cliques });

test("divide pelos cliques dos 28 dias antes da venda, e as partes somam o total no centavo", () => {
  const r = dividirPorPalavra(
    [{ pagina: P, dia: "2026-12-29", valor: 100 }],
    [
      c("2026-12-01", "midi", 1), // dia-28: entra
      c("2026-12-28", "longo", 1), // dia-1: entra
      c("2026-12-10", "", 1),
      c("2026-11-30", "velha", 50), // dia-29: fora
      c("2026-12-29", "do dia", 50), // o próprio dia: fora
      c("2026-12-10", "sem clique", 0),
      c("2026-12-10", "outra página", 50, Q),
    ],
  );
  assert.deepEqual(r.map((x) => [x.palavra, x.valor]), [["longo", 33.34], ["midi", 33.33], [OUTRAS_PALAVRAS, 33.33]]);
  assert.equal(r.reduce((s, x) => s + Math.round(x.valor * 100), 0), 10000);
  assert.ok(Math.abs(r.reduce((s, x) => s + x.vendas, 0) - 1) < 1e-9);
  assert.ok(r.every((x) => x.estimado === true && x.pagina === P));
});

test("o resto vai para a maior parte; várias vendas somam por página e palavra, em ordem estável", () => {
  const consultas = [c("2026-12-20", "a", 1), c("2026-12-20", "b", 2)];
  const vendas = [
    { pagina: P, dia: "2026-12-21", valor: 0.01 },
    { pagina: P, dia: "2026-12-22", valor: 29.9 },
    { pagina: Q, dia: "2026-12-22", valor: 10.1 },
  ];
  const r = dividirPorPalavra(vendas, consultas);
  assert.deepEqual(r.map((x) => [x.pagina, x.palavra, x.valor]), [[Q, NAO_INFORMADA, 10.1], [P, "b", 19.95], [P, "a", 9.96]]);
  assert.deepEqual(r.map((x) => Number(x.vendas.toFixed(4))), [1, 1.3333, 0.6667]);
  assert.deepEqual(dividirPorPalavra([...vendas].reverse(), [...consultas].reverse()), r);
  assert.deepEqual(dividirPorPalavra([], consultas), []);
});
