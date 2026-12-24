import assert from "node:assert/strict";
import { test } from "node:test";

import type { BlocoRico } from "../tipos";
import {
  avisoDoColado, blocoNovo, envolver, juntarColados, linhasDaTabela, temFormato, textoDaTabela, TIPOS_DE_BLOCO,
} from "./edicao";
import { BLOCO } from "./blocos";

const p = (texto: string): BlocoRico => ({ tipo: "paragrafo", texto });

test("todo bloco novo passa no esquema do servidor", () => {
  for (const { tipo } of TIPOS_DE_BLOCO) assert.equal(BLOCO.safeParse(blocoNovo(tipo)).success, true, tipo);
  assert.equal(TIPOS_DE_BLOCO.length, 10);
});

test("envolver: marca a seleção, sem levar os espaços das pontas", () => {
  assert.deepEqual(envolver("um dois três", 3, 8, "**"), { texto: "um **dois** três", inicio: 5, fim: 9 });
  assert.equal(envolver("abc", 0, 3, "*").texto, "*abc*");
  assert.equal(envolver("veja aqui", 5, 9, { link: "https://loja-exemplo.com.br/a_(b)" }).texto,
    "veja [aqui](https://loja-exemplo.com.br/a_(b%29)");
});

test("envolver: sem seleção, entra um texto de exemplo já marcado", () => {
  assert.deepEqual(envolver("ab", 1, 1, "**"), { texto: "a**texto**b", inicio: 3, fim: 8 });
});

test("envolver: seleção de várias linhas marca linha por linha", () => {
  assert.equal(envolver("um\n\ndois", 0, 8, "**").texto, "**um**\n\n**dois**");
});

test("tabela: a primeira linha é o cabeçalho, a barra separa e a tabulação também", () => {
  assert.deepEqual(linhasDaTabela("Tamanho | Idade\nP|2\n\nM\t4"), { cabecalho: ["Tamanho", "Idade"], linhas: [["P", "2"], ["M", "4"]] });
  assert.deepEqual(linhasDaTabela(""), { cabecalho: [], linhas: [] });
});

test("tabela: vai e volta, também com barra dentro da célula", () => {
  const t = { cabecalho: ["A | B", "C"], linhas: [["1", ""], ["", "2"]] };
  assert.deepEqual(linhasDaTabela(textoDaTabela(t)), t);
});

test("tabela: tetos de colunas, linhas e letras", () => {
  const t = linhasDaTabela([Array(10).fill("x".repeat(600)).join("|"), ...Array(70).fill("a|b")].join("\n"));
  assert.equal(t.cabecalho.length, 8);
  assert.equal(t.cabecalho[0].length, 120);
  assert.equal(t.linhas.length, 60);
});

test("temFormato: só texto corrido não é estrutura", () => {
  assert.equal(temFormato({ blocos: [p("oi \\* tudo")], fotosFora: 0, cortados: 0 }), false);
  assert.equal(temFormato({ blocos: [p("**oi**")], fotosFora: 0, cortados: 0 }), true);
  assert.equal(temFormato({ blocos: [p("a"), p("b")], fotosFora: 0, cortados: 0 }), true);
  assert.equal(temFormato({ blocos: [{ tipo: "subtitulo", texto: "a" }], fotosFora: 0, cortados: 0 }), true);
  assert.equal(temFormato({ blocos: [], fotosFora: 1, cortados: 0 }), false);
});

test("juntar: troca o bloco vazio, entra depois do cheio e vai para o fim", () => {
  const novos = [p("x"), p("y")];
  assert.deepEqual(juntarColados([p("a"), p("")], 1, novos, 10).blocos, [p("a"), p("x"), p("y")]);
  assert.deepEqual(juntarColados([p("a"), p("b")], 0, novos, 10).blocos, [p("a"), p("x"), p("y"), p("b")]);
  assert.deepEqual(juntarColados([p("a")], null, novos, 10).blocos, [p("a"), p("x"), p("y")]);
  assert.deepEqual(juntarColados([p("")], null, novos, 10).blocos, novos);
});

test("juntar: no teto, sobra do que chegou e nunca do que já estava", () => {
  const r = juntarColados([p("a"), p("b")], 0, [p("x"), p("y"), p("z")], 3);
  assert.deepEqual(r.blocos, [p("a"), p("x"), p("b")]);
  assert.equal(r.cortados, 2);
});

test("aviso do que se colou", () => {
  assert.equal(avisoDoColado(1, 0, 0), "1 bloco entrou no texto.");
  assert.equal(avisoDoColado(3, 1, 0), "3 blocos entraram no texto. 1 foto ficou de fora: envie pelo bloco Foto.");
  assert.match(avisoDoColado(3, 2, 1), /2 fotos ficaram de fora: envie pelo bloco Foto\. Parte do texto foi cortada/);
  assert.equal(avisoDoColado(0, 0, 0), "Não veio texto para colar.");
});
