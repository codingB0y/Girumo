import assert from "node:assert/strict";
import { test } from "node:test";
import { linhasDeSaida, nomeDoBloco } from "./labels";
import type { FlowNode } from "./types";

const mensagem = (buttons: NonNullable<Extract<FlowNode, { type: "message" }>["buttons"]>, wait: { minutes: number } | null): FlowNode => ({ id: "m", type: "message", text: "Oi", button: null, wait, buttons });

test("no mapa, os botões aparecem na ordem: o de link sem ligação, o de ir com a saída dele", () => {
  const n = mensagem(
    [
      { label: "Quero o grupo", action: { kind: "goto" } },
      { label: "Falar com vendedora", action: { kind: "whatsapp", phone: "5511912345678", text: "" } },
      { label: "", action: { kind: "url", url: "https://example.com" } },
    ],
    { minutes: 60 },
  );
  assert.deepEqual(
    linhasDeSaida(n).map((l) => [l.rotulo, l.link]),
    [
      ["Quero o grupo", false],
      ["Falar com vendedora", true],
      ["Botão 3", true],
      ["Outra resposta", false],
      ["Não respondeu em 1 h", false],
    ],
  );
});

test("mensagem só com botão de link segue pela saída de sempre e mostra o link", () => {
  const n = mensagem([{ label: "Ver catálogo", action: { kind: "url", url: "https://example.com" } }], null);
  assert.deepEqual(linhasDeSaida(n).map((l) => [l.chave, l.link]), [["link0", true], ["next", false]]);
});

test("bloco sem botão lista só as saídas", () => {
  const n: FlowNode = { id: "t", type: "tag", add: ["vip"], remove: [] };
  assert.deepEqual(linhasDeSaida(n).map((l) => [l.chave, l.rotulo, l.link]), [["next", "Segue", false]]);
});

test("nomeDoBloco distingue dois blocos do mesmo tipo pelo começo do texto, numa linha só", () => {
  const msg = (text: string): FlowNode => ({ id: "m", type: "message", text, button: null, wait: null });
  assert.equal(nomeDoBloco(msg("Oi!\n\nTudo bem?")), "Direct: Oi! Tudo bem?");
  assert.equal(nomeDoBloco(msg("a".repeat(60))), `Direct: ${"a".repeat(40)}…`);
  assert.equal(nomeDoBloco({ id: "t", type: "tag", add: ["vip"], remove: [] }), "Etiqueta: Põe: vip");
});
