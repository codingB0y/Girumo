import assert from "node:assert/strict";
import { test } from "node:test";
import type { MessageNode } from "@/lib/ig/flow/types";
import type { MensagemRecebida } from "@/lib/ig/webhook/events";
import { diagnosticoDaRetomada } from "./resposta";

const resposta = (text: string | null, payload?: string) => ({ message: { text }, metadata: payload ? { postbackPayload: payload } : undefined }) as unknown as MensagemRecebida;
const pergunta: MessageNode = { id: "p", type: "message", text: "Quer o link?", button: null, wait: { minutes: 60 }, choices: ["Sim, quero", "Não"] };

test("o diagnóstico conta o que chegou sem guardar o texto da cliente", () => {
  const d = diagnosticoDaRetomada(pergunta, "run-1", resposta("Sim​"), "v0");
  assert.deepEqual(d, { node: "p", saida: "v0", tamanho: 4, invisiveis: ["U+200B"], toque: "nenhum", opcoes: 2, casaram: [0] });
  assert.ok(!JSON.stringify(d).includes("Sim"), "o texto não vai pro log");
});

test("aponta a ambiguidade e de quem é o toque", () => {
  const ambigua: MessageNode = { ...pergunta, choices: ["Sim, quero", "Quero, depois"] };
  assert.deepEqual(diagnosticoDaRetomada(ambigua, "run-1", resposta("sim quero"), "other").casaram, [0, 1]);
  assert.equal(diagnosticoDaRetomada(pergunta, "run-1", resposta("Sim, quero", "run-1:p:0"), "v0").toque, "deste_bloco");
  assert.equal(diagnosticoDaRetomada(pergunta, "run-1", resposta("Sim, quero", "run-velho:p:0"), null).toque, "de_outro");
  assert.equal(diagnosticoDaRetomada(pergunta, "run-1", resposta(null, "ig_story_reply"), null).toque, "desconhecido");
});

test("com botões de ir, confere os rótulos dos botões", () => {
  const menu: MessageNode = { id: "m", type: "message", text: "Oi", button: null, wait: { minutes: 60 }, buttons: [{ label: "Grupo", action: { kind: "goto" } }, { label: "Site", action: { kind: "url", url: "https://example.com" } }, { label: "Loja", action: { kind: "goto" } }] };
  const d = diagnosticoDaRetomada(menu, "run-1", resposta("loja"), "b2");
  assert.equal(d.opcoes, 2);
  assert.deepEqual(d.casaram, [2]);
  assert.equal(diagnosticoDaRetomada(menu, "run-1", resposta(null, "run-1:m:b0"), "b0").toque, "deste_bloco");
});
