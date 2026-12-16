// apps/web/src/components/painel/chat/chats.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { ResumoDoChat } from "@/lib/chat/painel";

import { TelaDosChats, type PropsDaTelaDosChats } from "./chats";

const noop = () => {};
const AGORA = new Date("2026-12-07T15:00:00.000Z");

// Dados fictícios: nada da loja-piloto (repo público).
const NO_AR: ResumoDoChat = {
  id: "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a",
  publicId: "gw_abcdefgh12345678",
  nome: "Pré-atendimento da Loja Exemplo",
  situacao: "published",
  versaoPublicada: 2,
  dominios: ["loja-exemplo.com.br"],
  perguntas: 5,
  finaisDesqualificados: 3,
  criadoEm: "2026-12-01T12:00:00.000Z",
  atualizadoEm: "2026-12-02T12:00:00.000Z",
  numeros: null,
};
const RASCUNHO: ResumoDoChat = {
  ...NO_AR,
  id: "6e5d4c3b-2a1f-4e0d-9c8b-7a6f5e4d3c2b",
  nome: "Teste de perguntas novas",
  situacao: "draft",
  versaoPublicada: null,
  dominios: [],
  perguntas: 7,
};

const tela = (over: Partial<PropsDaTelaDosChats> = {}) =>
  renderToStaticMarkup(
    createElement(TelaDosChats, { carga: "ok", chats: [NO_AR, RASCUNHO], agora: AGORA, criando: null, aoCriar: noop, aoTentarDeNovo: noop, ...over }),
  );

test("cabeçalho e as duas explicações", () => {
  const h = tela();
  assert.match(h, /<h1[^>]*>Chat do site<\/h1>/);
  assert.match(h, /Um pré-atendimento que você instala em qualquer site com uma linha\./);
  assert.match(h, /href="#modelos"[^>]*>Novo chat<\/a>/);
  assert.match(h, /Qualificado<\/strong> vira lead: entra em Anúncios, conta no pixel e cruza com o Bling\./);
  assert.match(h, /Desqualificado<\/strong> não vira lead: fica só na contagem, sem nome nem número\./);
});

test("tabela: as colunas, a linha de cada chat e o link para abrir", () => {
  const h = tela();
  for (const coluna of ["Chat", "Instalado em", "Situação", "Conversas", "Qualificados", "Passam", "Última conversa", "Ações"]) {
    assert.match(h, new RegExp(`<th[^>]*>${coluna}</th>`));
  }
  assert.match(h, /Pré-atendimento da Loja Exemplo/);
  assert.match(h, /5 perguntas · 3 finais desqualificados/);
  assert.match(h, /loja-exemplo\.com\.br/);
  assert.match(h, />No ar<\/span>/);
  assert.match(h, /Rascunho · 7 perguntas/);
  assert.match(h, /ainda não instalado/);
  assert.match(h, />Rascunho<\/span>/);
  assert.match(h, new RegExp(`href="/painel/chat-do-site/${NO_AR.id}"[^>]*>Abrir`));
  // Sem números até o PR 10: quatro travessões por linha.
  assert.equal((h.match(/<td[^>]*>—<\/td>/g) ?? []).length, 8);
});

test("sem chat: o texto do vazio, sem tabela", () => {
  const h = tela({ chats: [] });
  assert.match(h, /Nenhum chat ainda\. Comece por um modelo aqui embaixo\./);
  assert.doesNotMatch(h, /<table/);
});

test("os três modelos, com os passos e o botão de cada um", () => {
  const h = tela();
  assert.match(h, /id="modelos"/);
  assert.match(h, /O modelo já vem com perguntas, finais e textos\./);
  assert.equal((h.match(/>Usar este modelo<\/button>/g) ?? []).length, 2);
  assert.equal((h.match(/>Começar em branco<\/button>/g) ?? []).length, 1);
  assert.match(h, /Pede o WhatsApp/);
});

test("criando: todos os botões de modelo travados e o do modelo escolhido diz Criando", () => {
  const h = tela({ criando: "simples" });
  assert.equal((h.match(/<button[^>]*disabled=""[^>]*>(Usar este modelo|Começar em branco|Criando…)<\/button>/g) ?? []).length, 3);
  assert.equal((h.match(/>Criando…<\/button>/g) ?? []).length, 1);
});

test("carregando, erro e desligado", () => {
  assert.match(tela({ carga: "carregando", chats: [] }), /Carregando os chats/);
  assert.match(tela({ carga: "erro", chats: [] }), /Não deu pra carregar os chats\./);
  const desligado = tela({ carga: "desligado", chats: [] });
  assert.match(desligado, /O Chat do site ainda não foi liberado para a sua loja\./);
  assert.doesNotMatch(desligado, /Começar por um modelo/);
});
