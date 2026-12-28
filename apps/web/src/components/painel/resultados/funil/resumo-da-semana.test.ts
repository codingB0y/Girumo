import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { ResumoDaSemana } from "@/lib/jornada/resumo-semanal";

import { CartaoDoResumo, type PropsDoCartaoDoResumo } from "./resumo-da-semana";

const resumo: ResumoDaSemana = {
  vendido: 1234, pagos: 12,
  comparacao: { texto: "23% a mais que na semana anterior.", tom: "alta" },
  origens: [{ nome: "Instagram", detalhe: "link da bio", vendido: 594 }],
  perda: "De 40 pessoas que deixaram contato, 26 não fizeram pedido.",
  anuncios: "Gasto em anúncio: R$ 200. Voltou 3,2 vezes.",
  acao: { id: "falam_nao_compram", texto: "Amanhã, chame no WhatsApp.", rotulo: "Ver o funil", href: "/painel/resultados" },
};

const desenhar = (muda: Partial<PropsDoCartaoDoResumo> = {}) =>
  renderToStaticMarkup(
    React.createElement(CartaoDoResumo, {
      semana: { de: "2026-12-14", ate: "2026-12-20" },
      carga: "ok",
      resumo,
      aoTentarDeNovo: () => {},
      ...muda,
    }),
  ).replace(/\u00a0/g, " ");

test("pronto: a semana, os números do resumo e a ação com o link", () => {
  const html = desenhar();
  assert.match(html, /Resumo da semana · 14 a 20 de dezembro/);
  for (const texto of [
    /R\$ 1\.234/, /12 pedidos pagos/, /23% a mais que na semana anterior/, /Instagram/, /R\$ 594/,
    /26 não fizeram pedido/, /Voltou 3,2 vezes/, /Amanhã, chame no WhatsApp/,
  ]) {
    assert.match(html, texto);
  }
});

test("a ação leva à tela certa; a que aponta para o próprio funil fica sem botão", () => {
  assert.doesNotMatch(desenhar(), /Ver o funil|href=/);
  const acao = { id: "sem_origem", texto: "Marque a origem.", rotulo: "Marcar a origem", href: "/painel/resultados/clientes?filtro=sem_origem" } as const;
  assert.match(desenhar({ resumo: { ...resumo, acao } }), /href="\/painel\/resultados\/clientes\?filtro=sem_origem"[^>]*>Marcar a origem/);
});

test("sem ads:manage: nada de gasto", () => {
  assert.doesNotMatch(desenhar({ resumo: { ...resumo, anuncios: null } }), /Gasto|Voltou/);
});

test("vazio: diz que não houve venda, sem lista e sem porcentagem, e mantém a ação", () => {
  const html = desenhar({
    resumo: {
      ...resumo, vendido: 0, pagos: 0, origens: [], anuncios: null,
      comparacao: { texto: "Na semana anterior não houve venda paga.", tom: "neutro" },
    },
  });
  assert.match(html, /Nenhuma venda paga nesta semana\./);
  assert.match(html, /Amanhã, chame no WhatsApp/);
  assert.doesNotMatch(html, /Mais vendeu|\d% a/);
});

test("carregando e erro", () => {
  assert.match(desenhar({ carga: "carregando", resumo: null }), /role="status" aria-label="Carregando o resumo da semana"/);
  const erro = desenhar({ carga: "erro", resumo: null });
  assert.match(erro, /role="alert"/);
  assert.match(erro, /Tentar de novo/);
});
