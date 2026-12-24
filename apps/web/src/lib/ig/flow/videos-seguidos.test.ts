import assert from "node:assert/strict";
import { test } from "node:test";
import { emLinha, linearize } from "./linearize";
import { MAX_VIDEOS_SEGUIDOS, type FlowDef, type FlowNode, type FlowOut } from "./types";
import { validateFlow } from "./validate";

const video = (i: number): FlowNode => ({ id: `v${i}`, type: "media", mediaId: `m${i}`, kind: "video", name: "kit.mp4" });
const mais: FlowNode = { id: "mais", type: "message", text: "Quer ver mais?", button: null, wait: { minutes: 1380 }, buttons: [{ label: "Ver mais", action: { kind: "goto" } }] };
/** Gatilho → blocos em fila; de `mais` sai pelo botão. */
const fila = (blocos: FlowNode[]): FlowDef => {
  const nodes: FlowNode[] = [{ id: "g", type: "trigger", on: "dm", keywords: ["kit"], postId: null, publicReply: null, storyReplies: false }, ...blocos];
  return { v: 1, nodes, edges: nodes.slice(1).map((n, i) => ({ from: nodes[i].id, out: (nodes[i].id === "mais" ? "b0" : "next") as FlowOut, to: n.id })) };
};
const videos = (de: number, n: number) => Array.from({ length: n }, (_, i) => video(de + i));
const acusados = (def: FlowDef) => validateFlow(def, { campaignSlugs: null, accountConnected: true, keywordsInUse: [] }).filter((i) => i.code === "videos_demais").map((i) => i.nodeId);

test("acusa o primeiro vídeo que passa do limite, e a mensagem que espera recomeça a conta", () => {
  assert.deepEqual(acusados(fila(videos(1, MAX_VIDEOS_SEGUIDOS))), []);
  assert.deepEqual(acusados(fila(videos(1, MAX_VIDEOS_SEGUIDOS + 3))), [`v${MAX_VIDEOS_SEGUIDOS + 1}`]);
  assert.deepEqual(acusados(fila([...videos(1, MAX_VIDEOS_SEGUIDOS), mais, ...videos(20, MAX_VIDEOS_SEGUIDOS)])), []);
});

test("conta pelo caminho mais longo, e um ciclo não trava", () => {
  const def = fila(videos(1, MAX_VIDEOS_SEGUIDOS + 1));
  const ultimo = `v${MAX_VIDEOS_SEGUIDOS + 1}`;
  const comAtalho: FlowDef = { ...def, nodes: [...def.nodes, { id: "se", type: "condition", check: "tag", tag: "x" } as FlowNode], edges: [...def.edges.filter((e) => e.from !== "g"), { from: "g", out: "next", to: "se" }, { from: "se", out: "yes", to: "v1" }, { from: "se", out: "no", to: ultimo }] };
  assert.deepEqual(acusados(comAtalho), [ultimo]);
  assert.doesNotThrow(() => acusados({ ...def, edges: [...def.edges, { from: ultimo, out: "next", to: "v1" }] }));
});

test("um desvio que só segue em frente vira lista reta, e para no bloco que abre caminhos", () => {
  const base = fila([mais, ...videos(1, 3)]);
  const outra: FlowNode = { ...mais, id: "outra" } as FlowNode;
  const def: FlowDef = { ...base, nodes: [...base.nodes, outra], edges: [...base.edges.map((e) => (e.from === "mais" ? { ...e, out: "other" as const } : e)), { from: "v3", out: "next", to: "outra" }] };
  const desvio = linearize(def)[1].ramos.find((r) => r.out === "other")?.alvo;
  assert.ok(desvio);
  const lista = emLinha(desvio);
  assert.deepEqual(lista.map((p) => p.node.id), ["v1", "v2", "v3", "outra"]);
  assert.deepEqual(lista.map((p) => p.ramos.length > 0), [false, false, false, true]);
});
