import test from "node:test";
import assert from "node:assert/strict";
import { layout } from "./layout";
import { linearize, type Passo } from "./linearize";
import { RECIPES } from "./recipes";
import { MAX_NODES, type FlowDef, type FlowNode } from "./types";

test("a trilha segue respondeu → segue a loja → clicou, e os desvios ficam pendurados", () => {
  const trilha = linearize(RECIPES.comment_follow_invite.build());
  assert.deepEqual(trilha.map((p) => p.node.id), ["gatilho", "pede", "segue", "convite"]);
  assert.deepEqual(trilha[1].ramos.map((r) => [r.out, r.alvo?.node.id ?? null, r.volta]), [["timeout", null, null]]);
  const naoSegue = trilha[2].ramos.find((r) => r.out === "no");
  assert.equal(naoSegue?.alvo?.node.id, "pede_seguir");
  assert.deepEqual(naoSegue?.alvo?.ramos.map((r) => [r.out, r.volta]), [["replied", "segue"], ["timeout", null]]);
  assert.equal(trilha[3].ramos.find((r) => r.out === "not_clicked")?.alvo?.node.id, "lembrete");
  assert.deepEqual(trilha[3].proximo, { out: "clicked", to: null });
});

test("sem gatilho não há trilha", () => {
  assert.deepEqual(linearize({ v: 1, nodes: [], edges: [] }), []);
});

/** Quiz: cada pergunta tem 3 botões que levam à mesma próxima. Por caminho seriam 3^n cópias. */
function quiz(perguntas: number): FlowDef {
  const ids = Array.from({ length: perguntas }, (_, i) => `q${i}`);
  return {
    v: 1,
    nodes: [
      { id: "gatilho", type: "trigger", on: "dm", keywords: ["oi"], postId: null, publicReply: null, storyReplies: false },
      { id: "menu", type: "message", text: "?", button: null, wait: { minutes: 60 }, buttons: [{ label: "Sair", action: { kind: "goto" } }, { label: "Quiz", action: { kind: "goto" } }] },
      { id: "fim", type: "handoff", text: null },
      ...ids.map((id): FlowNode => ({ id, type: "message", text: id, button: null, wait: { minutes: 60 }, buttons: ["a", "b", "c"].map((label) => ({ label, action: { kind: "goto" } })) })),
    ],
    edges: [
      { from: "gatilho", out: "next", to: "menu" },
      { from: "menu", out: "b0", to: "fim" },
      { from: "menu", out: "b1", to: "q0" },
      ...ids.flatMap((id, i) => (["b0", "b1", "b2", "other"] as const).map((out) => ({ from: id, out, to: ids[i + 1] ?? "fim" }))),
    ],
  };
}

const blocosDe = (passos: readonly Passo[]): string[] => passos.flatMap((p) => [p.node.id, ...p.ramos.flatMap((r) => (r.alvo ? blocosDe([r.alvo]) : []))]);

test("bloco em que vários caminhos chegam aparece uma vez só; os outros caminhos apontam pra ele", () => {
  const def = quiz(6);
  const trilha = linearize(def);
  assert.deepEqual(blocosDe(trilha).sort(), def.nodes.map((n) => n.id).sort());
  const q0 = trilha[1].ramos.find((r) => r.out === "b1")?.alvo;
  assert.deepEqual(q0?.ramos.map((r) => [r.out, r.alvo?.node.id ?? null, r.volta]), [["b0", "q1", null], ["b1", null, "q1"], ["b2", null, "q1"], ["other", null, "q1"], ["timeout", null, null]]);
});

test("um fluxo no limite de blocos desenha cada bloco e cada ligação uma vez no Mapa", () => {
  const def = quiz(MAX_NODES - 3);
  const l = layout(def);
  assert.equal(def.nodes.length, MAX_NODES);
  assert.equal(new Set(l.nodes.map((n) => n.id)).size, l.nodes.length);
  assert.equal(l.nodes.length, def.nodes.length);
  assert.equal(l.edges.length, def.edges.length);
});
