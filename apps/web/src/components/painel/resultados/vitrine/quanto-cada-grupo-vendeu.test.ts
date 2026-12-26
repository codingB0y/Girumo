import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ehVendasPorGrupo, larguraDaBarra, mesesDaEscolha, type VendasPorGrupo } from "@/lib/resultados/vendas-por-grupo";

import { QuantoCadaGrupoVendeu, type PropsDosGrupos } from "./quanto-cada-grupo-vendeu";

const grupo = (n: number, total: number, nome: string | null = `Grupo ${n}`) => ({ id: `g${n}@g.us`, nome, total, vendas: 1, compradoras: 1 });
const dados = (muda: Partial<VendasPorGrupo> = {}): VendasPorGrupo => ({
  mes: "2026-12", total: 350.5, vendas: 3, grupos: [grupo(1, 200.5), grupo(2, 100, " ")], fora: { total: 50, vendas: 1 }, meses: ["2026-12"], ...muda,
});
const desenhar = (muda: Partial<PropsDosGrupos> = {}) =>
  renderToStaticMarkup(React.createElement(QuantoCadaGrupoVendeu, {
    dados: dados(), carga: "ok", mes: "2026-12", agora: "2026-12", aoEscolherMes: () => {}, aoTentarDeNovo: () => {}, ...muda,
  })).replace(/\u00a0/g, " ");

test("cada grupo com nome, valor com centavos e barra contra o primeiro; o que ficou fora vem por último", () => {
  const html = desenhar();
  assert.match(html, /Grupo 1.*R\$ 200,50.*--p:1.*Grupo sem nome.*R\$ 100,00.*--p:0\.49.*Fora dos grupos.*R\$ 50,00.*Comprou e não está em grupo seu/);
  assert.match(html, /Conta toda compra de quem estava no grupo, mesmo quando a cliente chegou pelo site ou por um anúncio\. Se a cliente está em dois grupos, a venda vai para o primeiro em que a Girumo viu ela\./);
  assert.doesNotMatch(html, /Ver todos/);
});

test("mais de dez grupos: os dez primeiros e Ver todos", () => {
  const html = desenhar({ dados: dados({ grupos: Array.from({ length: 11 }, (_, i) => grupo(i + 1, 100 - i)) }) });
  assert.match(html, /Grupo 10</);
  assert.doesNotMatch(html, /Grupo 11</);
  assert.match(html, /Ver todos/);
});

test("mês sem venda ensina a anotar, com o nome do mês que a resposta traz", () => {
  const html = desenhar({ dados: dados({ vendas: 0, total: 0, grupos: [], fora: { total: 0, vendas: 0 } }) });
  assert.match(html, /Nenhuma venda anotada em dezembro\. Anote pelo número da cliente e a Girumo acha o grupo dela\./);
  assert.match(html, /href="\/painel\/vendas"/);
  assert.doesNotMatch(html, /Fora dos grupos/);
});

test("erro não vira zero, e carregando não vira vazio", () => {
  assert.doesNotMatch(desenhar({ carga: "erro" }), /R\$|Nenhuma venda/);
  assert.doesNotMatch(desenhar({ carga: "carregando", dados: null }), /R\$|Nenhuma venda/);
  // Trocando de mês: o anterior continua desenhado, apagado, e a espera diz qual mês vem.
  const trocando = desenhar({ carga: "carregando", mes: "2026-11" });
  assert.match(trocando, /Somando as vendas de novembro.*opacity-60.*Grupo 1/);
  assert.doesNotMatch(desenhar(), /opacity-60/);
});

test("a escolha tem o mês de agora e os anteriores com venda, sem repetir nem mostrar mês que ainda não chegou", () => {
  assert.deepEqual(mesesDaEscolha("2026-12", "2026-12", ["2027-01", "2026-12", "2026-10"]), ["2026-12", "2026-10"]);
  assert.deepEqual(mesesDaEscolha("2026-12", "2026-09", []), ["2026-12", "2026-09"]);
  assert.match(desenhar({ dados: dados({ meses: ["2026-12", "2026-10"] }) }), /dezembro de 2026.*outubro de 2026/);
});

test("barra e forma da resposta", () => {
  assert.deepEqual([larguraDaBarra(50, 100), larguraDaBarra(0.1, 100), larguraDaBarra(0, 0)], [0.5, 0.02, 0.02]);
  assert.equal(ehVendasPorGrupo(dados()), true);
  for (const torto of [null, [], { error: "x" }, { ...dados(), fora: null }]) assert.equal(ehVendasPorGrupo(torto), false);
});
