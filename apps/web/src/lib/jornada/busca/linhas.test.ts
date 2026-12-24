import assert from "node:assert/strict";
import { test } from "node:test";

import type { LinhaDoGoogle } from "./api";
import { chaveDaPagina, montarDia } from "./linhas";

const HOST = "loja-exemplo.com.br";
const l = (keys: string[], clicks: number, impressions: number, position: number): LinhaDoGoogle => ({ keys, clicks, impressions, position });

test("chave da página: host sem www mais o caminho", () => {
  assert.equal(chaveDaPagina("www.loja-exemplo.com.br", "/vestido"), "loja-exemplo.com.br/vestido");
});

test("vários endereços da mesma página somam, com a posição ponderada; o que sobra vira consulta vazia", () => {
  const r = montarDia(
    [
      l([`https://${HOST}/vestido`], 2, 10, 1),
      l([`http://www.${HOST}/vestido/?utm_source=x#topo`], 3, 30, 5),
    ],
    [
      l([`https://${HOST}/vestido`, "vestido midi"], 1, 8, 2),
      l([`https://www.${HOST}/vestido/`, "vestido midi"], 1, 2, 7),
    ],
    HOST,
  );
  assert.deepEqual(r, [
    { pagina: `${HOST}/vestido`, consulta: "vestido midi", impressoes: 10, cliques: 2, posicao: 3 },
    { pagina: `${HOST}/vestido`, consulta: "", impressoes: 30, cliques: 3, posicao: null },
  ]);
});

test("subdomínio fica com o próprio host; endereço de fora e endereço torto saem", () => {
  const r = montarDia(
    [l([`https://blog.${HOST}/post`], 1, 1, 1), l(["https://outraloja.com.br/x"], 9, 9, 1), l([`https://falsa${HOST}/x`], 9, 9, 1), l(["lixo"], 1, 1, 1)],
    [l(["https://outraloja.com.br/x", "vestido"], 9, 9, 1)],
    HOST,
  );
  assert.deepEqual(r, [{ pagina: `blog.${HOST}/post`, consulta: "", impressoes: 1, cliques: 1, posicao: null }]);
});

test("busca com telefone, CPF, e-mail ou comprida demais não é guardada: os números dela vão para a consulta vazia", () => {
  const url = `https://${HOST}/`;
  const ruins = ["zap 11 90000-0000", "cpf 000.000.000-00", "maria@loja-exemplo.com.br", "maria%40loja-exemplo.com.br", "é".repeat(401), ""];
  const r = montarDia(
    [l([url], 10, 20, 1)],
    [...ruins.map((q) => l([url, q], 1, 2, 1)), l([url, "é".repeat(400)], 1, 2, 1.005)],
    HOST,
  );
  assert.deepEqual(r.map((x) => [x.consulta.length, x.cliques, x.impressoes]), [[400, 1, 2], [0, 9, 18]]);
});

test("a diferença nunca é negativa, e posição tem duas casas e teto", () => {
  const url = `https://${HOST}/a`;
  assert.deepEqual(montarDia([l([url], 1, 5, 12345.678)], [l([url, "a"], 2, 5, 1.234)], HOST), [
    { pagina: `${HOST}/a`, consulta: "a", impressoes: 5, cliques: 2, posicao: 1.23 },
  ]);
  assert.equal(montarDia([l([url], 0, 3, 12345.678)], [l([url, "a"], 0, 3, 12345.678)], HOST)[0].posicao, 9999.99);
});
