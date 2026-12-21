import assert from "node:assert/strict";
import { test } from "node:test";
import type { FlowNode } from "./flow/types";
import { levaLinkDoGrupo } from "./flow/buttons";
import { cliquesIncompletos, diasValidos, numerosDoBloco, numerosValidos, type Numeros } from "./numeros";

const numeros = (extra: Partial<Numeros> = {}): Numeros => ({ dias: 30, chamaram: 56, terminaram: 20, pararam: 34, andando: 2, interrompidos: 0, blocos: {}, saidas: {}, ...extra });

const pergunta: FlowNode = {
  id: "p", type: "message", text: "Compra pra quê?", wait: { minutes: 1440 },
  buttons: [
    { label: "Revender", action: { kind: "goto" } },
    { label: "Ver o site", action: { kind: "url", url: "https://loja.test" } },
    { label: "Uso próprio", action: { kind: "goto" } },
  ],
} as FlowNode;

test("pergunta com botões: cada botão de ir com quantos tocaram e a fatia de quem chegou", () => {
  const n = numerosDoBloco(pergunta, numeros({ blocos: { p: { chegaram: 56, pararam: 21, andando: 1 } }, saidas: { "p:b0": 14, "p:b2": 7, "p:other": 13 } }));
  assert.deepEqual(n, {
    chegaram: 56, pararam: 21, andando: 1,
    saidas: [
      { chave: "b0", rotulo: "Revender", pessoas: 14, porcento: 25 },
      { chave: "b2", rotulo: "Uso próprio", pessoas: 7, porcento: 13 },
      { chave: "other", rotulo: "Outra resposta", pessoas: 13, porcento: 23 },
    ],
  }, "o botão de link não é medido e quem não respondeu já está em pararam");
});

test("bloco em que ninguém chegou: tudo zero, sem divisão por zero", () => {
  const n = numerosDoBloco(pergunta, numeros());
  assert.equal(n.chegaram, 0);
  assert.deepEqual(n.saidas.map((s) => [s.pessoas, s.porcento]), [[0, 0], [0, 0], [0, 0]]);
});

test("saída única não vira linha: bloco sem escolha só diz quantos chegaram", () => {
  const etiqueta = { id: "e", type: "tag", add: ["vip"], remove: [] } as unknown as FlowNode;
  assert.deepEqual(numerosDoBloco(etiqueta, numeros({ blocos: { e: { chegaram: 4, pararam: 0, andando: 0 } }, saidas: { "e:next": 4 } })), { chegaram: 4, pararam: 0, andando: 0, saidas: [] });
});

test("clique do convite não vira linha de saída: vem contado no bloco", () => {
  const convite = { id: "c", type: "invite", text: "Entra", campaignSlug: "x" } as unknown as FlowNode;
  assert.deepEqual(numerosDoBloco(convite, numeros({ blocos: { c: { chegaram: 9, pararam: 0, andando: 0, clicaram: 4 } } })), { chegaram: 9, pararam: 0, andando: 0, clicaram: 4, saidas: [] });
});

test("período aceita 7, 30 e 90; qualquer outra coisa vira 30", () => {
  assert.deepEqual(["7", "30", "90", "365", "-1", "7.5", "", null].map(diasValidos), [7, 30, 90, 30, 30, 30, 30, 30]);
});

test("corpo sem a forma esperada é recusado", () => {
  assert.equal(numerosValidos(numeros()), true);
  for (const ruim of [null, [], {}, { ...numeros(), blocos: null }, { ...numeros(), chamaram: "56" }]) assert.equal(numerosValidos(ruim), false);
});

test("só convite e mensagem com botão do grupo contam clique", () => {
  const com = (action: object) => ({ ...pergunta, wait: null, buttons: [{ label: "Entrar", action }] }) as FlowNode;
  assert.deepEqual([com({ kind: "group", campaignSlug: "vip" }), com({ kind: "url", url: "https://loja.test" }), pergunta, { id: "c", type: "invite" } as FlowNode].map(levaLinkDoGrupo), [true, false, false, true]);
});

test("avisa enquanto o período alcança atendimentos de antes da contagem de cliques", () => {
  const em = (iso: string) => Date.parse(iso);
  assert.equal(cliquesIncompletos(7, em("2026-12-22T12:00:00Z")), true);
  assert.equal(cliquesIncompletos(7, em("2026-12-28T12:00:00Z")), false);
  assert.equal(cliquesIncompletos(90, em("2026-12-28T12:00:00Z")), true);
});
