import assert from "node:assert/strict";
import { test } from "node:test";

import { decidirMembro, liberar, PRONTOS, regra, type LinhaDaPagina, type PermissaoDaLoja } from "./regra";

const SEM_AVISO: PermissaoDaLoja = { modo: "sem_aviso", versao: 1, semVisita: true, declarado: false };
const AVISO: PermissaoDaLoja = { ...SEM_AVISO, modo: "aviso", versao: 3 };
const VISITOU: LinhaDaPagina = { m: "p", d: true, t: ["1100000001"], v: true };
const SO_TELEFONE: LinhaDaPagina = { m: "h", d: true, t: ["1100000002"] };

test("quem pode ir para uma lista, linha a linha da tabela do contrato", () => {
  const casos: [string, LinhaDaPagina, PermissaoDaLoja, boolean][] = [
    ["loja sem aviso e sem declaração", VISITOU, SEM_AVISO, false],
    ["loja sem aviso, com declaração", VISITOU, { ...SEM_AVISO, declarado: true }, true],
    ["só telefone, sem declaração", SO_TELEFONE, SEM_AVISO, false],
    ["só telefone, com declaração", SO_TELEFONE, { ...SEM_AVISO, declarado: true }, true],
    ["disse pode", { ...VISITOU, c: [3] }, AVISO, true],
    ["disse pode a um texto antigo", { ...VISITOU, c: [2] }, { ...AVISO, declarado: true }, false],
    ["visitou e não respondeu", VISITOU, { ...AVISO, declarado: true }, false],
    ["nunca visitou: só o interruptor", SO_TELEFONE, AVISO, false],
    ["nunca visitou: só a declaração", SO_TELEFONE, { ...AVISO, semVisita: false, declarado: true }, false],
    ["nunca visitou: os dois", SO_TELEFONE, { ...AVISO, declarado: true }, true],
    ["só medir vence o pode", { ...VISITOU, c: [3], s: true }, { ...AVISO, declarado: true }, false],
    ["só medir em loja sem aviso", { ...VISITOU, s: true }, { ...SEM_AVISO, declarado: true }, false],
    ["descadastro vence o pode", { ...VISITOU, c: [3], x: true }, { ...AVISO, declarado: true }, false],
    ["descadastro de quem é só telefone", { ...SO_TELEFONE, x: true }, { ...SEM_AVISO, declarado: true }, false],
    ["saiu da regra", { ...VISITOU, d: false }, { ...SEM_AVISO, declarado: true }, false],
    ["sem telefone nem e-mail", { m: "p", d: true, v: true }, { ...SEM_AVISO, declarado: true }, false],
  ];
  for (const [nome, linha, loja, vai] of casos) assert.equal(liberar(linha, loja) !== null, vai, nome);
  assert.equal(liberar({ ...VISITOU, c: [3] }, AVISO)?.consentiu, true);
  assert.equal(liberar(VISITOU, { ...SEM_AVISO, declarado: true })?.consentiu, false);
});

test("só a diferença viaja", () => {
  const renovarAntesDe = new Date("2026-08-01T00:00:00Z");
  const passo = (m: Partial<LinhaDaPagina>, vao: string[], podeEntrar = true, dela = vao) =>
    decidirMembro({ m: "p", d: true, ...m }, { vao, dela, podeEntrar, renovarAntesDe });
  const em = "2026-12-01T00:00:00Z";
  assert.equal(passo({}, ["a"]), "entra");
  assert.equal(passo({}, ["a"], false), "nada");
  assert.equal(passo({}, []), "nada");
  assert.equal(passo({ h: ["a"], q: em }, ["a"]), "nada");
  assert.equal(passo({ h: ["a"], q: em }, []), "sai");
  assert.equal(passo({ h: ["a"], q: em }, [], false), "sai");
  assert.equal(passo({ h: ["a"], q: em }, ["a", "b"]), "entra", "ganhou um e-mail");
  assert.equal(passo({ h: ["a", "b"], q: em }, ["a"]), "sai", "o b deixou de ser dela");
  assert.equal(passo({ h: ["a", "b"], q: em }, ["a"], false), "sai");
  assert.equal(passo({ h: ["a", "b"], q: em }, ["a"], true, ["a", "b"]), "nada", "o b não coube, mas é dela");
  assert.equal(passo({ h: ["a"] }, ["a"]), "entra", "ficou escrita e não se sabe se foi");
  assert.equal(passo({ h: ["a"], q: "2026-07-31T00:00:00Z" }, ["a"]), "entra", "vai vencer lá");
});

test("as oito prontas são regras válidas, e a torta não passa", () => {
  assert.equal(PRONTOS.length, 8);
  assert.equal(new Set(PRONTOS.map((p) => p.chave)).size, 8);
  for (const p of PRONTOS) assert.deepEqual(regra.parse(p.regra), p.regra);
  for (const torta of [
    { base: "tudo", dias: 1 }, { base: "pagou" }, { base: "pagou", dias: 0 }, { base: "pagou", dias: 366 }, { base: "pagou", dias: 1.5 }, { base: "acima_de", dias: 1 },
    { base: "pagou", dias: 1, valor: 5 }, { base: "pagou", dias: 1, produto: "x" }, { base: "no_grupo", dias: 1, funil: "vip" }, { base: "pagou", dias: 1, funil: "f_'; drop" }, { base: "pagou", dias: 1, sql: "x" },
  ]) assert.equal(regra.safeParse(torta).success, false, JSON.stringify(torta));
  assert.equal(regra.safeParse({ base: "pagou", dias: 1, funil: "f_meu-funil" }).success, true);
});
