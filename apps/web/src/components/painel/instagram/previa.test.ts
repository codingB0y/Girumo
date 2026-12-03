import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RECIPES } from "@/lib/ig/flow/recipes";
import type { FlowDef, FlowNode } from "@/lib/ig/flow/types";
import { Previa } from "./previa";

const comBotoes: FlowNode = {
  id: "m",
  type: "message",
  text: "Quer entrar no grupo?",
  button: null,
  wait: { minutes: 60 },
  buttons: [
    { label: "Vendedora", action: { kind: "whatsapp", phone: "5511912345678", text: "" } },
    { label: "Quero entrar", action: { kind: "goto" } },
  ],
};
const fim: FlowNode = { id: "f", type: "message", text: "Bem-vinda!", button: null, wait: null };

const fluxo = (trigger: FlowNode): FlowDef => ({
  v: 1,
  nodes: [trigger, comBotoes, fim],
  edges: [
    { from: trigger.id, out: "next", to: "m" },
    { from: "m", out: "b1", to: "f" },
  ],
});
const render = (def: FlowDef) => renderToStaticMarkup(createElement(Previa, { def, handle: null }));

test("a prévia mostra os botões da mensagem e a cliente toca no que segue a trilha", () => {
  const h = render(fluxo(RECIPES.dm_invite.build().nodes[0]));
  assert.match(h, /aria-label="Botões da mensagem"/);
  assert.match(h, /<li[^>]*>Vendedora<\/li><li[^>]*>Quero entrar<\/li>/);
  assert.match(h, /bg-\[#3797f0\][^>]*>Quero entrar</);
  assert.match(h, /Bem-vinda!/);
});

test("no 1º direct depois de comentário os botões saem como link no fim do texto", () => {
  const h = render(fluxo(RECIPES.comment_invite.build().nodes[0]));
  assert.doesNotMatch(h, /Botões da mensagem/);
  assert.match(h, /link do WhatsApp/);
});
