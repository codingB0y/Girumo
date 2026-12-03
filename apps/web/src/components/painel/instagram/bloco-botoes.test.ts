import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { FlowDef, FlowNode, FlowOut, MessageNode } from "@/lib/ig/flow/types";
import { NovoBlocoAqui } from "./adicionar-bloco";
import { BlocoForm } from "./bloco-form";
import { temLigacaoLivre } from "./ligacoes";

const noop = () => {};
const campanhas = [{ slug: "vip", name: "Grupo VIP" }];
const render = (node: FlowNode, primeiro = false) =>
  renderToStaticMarkup(createElement(BlocoForm, { node, primeiroDepoisDoComentario: primeiro, def: { v: 1, nodes: [node], edges: [] }, confirmar: async () => true, campanhas, issues: [], chaves: [], aoMudar: noop, editarDef: noop }));

const menu: MessageNode = {
  id: "menu",
  type: "message",
  text: "Oi! Como posso te ajudar?",
  button: null,
  wait: { minutes: 1380 },
  buttons: [
    { label: "Link do grupo", action: { kind: "goto" } },
    { label: "Falar com vendedora", action: { kind: "whatsapp", phone: "5511912345678", text: "Oi!" } },
    { label: "Entrar", action: { kind: "group", campaignSlug: "vip" } },
  ],
};

test("mensagem com botões: cada botão com texto, ação e link; sem modo de resposta nem palavras; no limite, sem Adicionar", () => {
  const h = render(menu);
  for (const b of ["Botão 1", "Botão 2", "Botão 3"]) assert.match(h, new RegExp(`>${b}</legend>`));
  assert.match(h, /aria-label="Texto do botão 1: Mensagem com botões \(menu\)"/);
  assert.match(h, /https:\/\/wa\.me\/5511912345678\?text=Oi!/);
  assert.match(h, /<option value="vip" selected="">Grupo VIP<\/option>/);
  assert.match(h, /de 640/, "com botão a mensagem vai até 640 caracteres");
  assert.doesNotMatch(h, /Como a pessoa responde/);
  assert.doesNotMatch(h, /Adicionar resposta/);
  assert.doesNotMatch(h, />Adicionar botão</);
  assert.match(h, /não avisa o robô do toque/);
});

test("mensagem só de texto oferece Adicionar botão, menos no 1º direct depois de comentário", () => {
  const texto: MessageNode = { id: "m", type: "message", text: "Oi", button: null, wait: null };
  assert.match(render(texto), />Adicionar botão</);
  assert.doesNotMatch(render(texto, true), />Adicionar botão</);
});

test("Novo bloco diz onde entra: numa saída solta ou no meio de um caminho", () => {
  const gatilho: FlowNode = { id: "gatilho", type: "trigger", on: "dm", keywords: ["oi"], postId: null, publicReply: null, storyReplies: false };
  const fim: FlowNode = { id: "fim", type: "message", text: "Até logo", button: null, wait: null };
  const comIr: MessageNode = { ...menu, buttons: [menu.buttons![0], { label: "Catálogo", action: { kind: "goto" } }] };
  const def: FlowDef = { v: 1, nodes: [gatilho, comIr, fim], edges: [{ from: "gatilho", out: "next", to: "menu" }, { from: "menu", out: "b0", to: "fim" }] };
  const aqui = (de: string, saida: FlowOut) => renderToStaticMarkup(createElement(NovoBlocoAqui, { def, de, saida, editar: noop }));
  assert.match(aqui("menu", "b1"), /aria-label="Novo bloco em “Catálogo” de Mensagem com botões \(menu\)"[^>]*>.*Novo bloco aqui/);
  assert.match(aqui("menu", "b0"), /aria-label="Novo bloco depois do passo Mensagem com botões \(menu\)"[^>]*>.*Novo bloco depois deste/);
  assert.match(aqui("menu", "other"), /aria-expanded="false"/);
  assert.equal(aqui("sumiu", "next"), "");
  assert.ok(temLigacaoLivre(comIr), "os botões de ir ligam a bloco que já existe");
  assert.ok(!temLigacaoLivre(fim));
});
