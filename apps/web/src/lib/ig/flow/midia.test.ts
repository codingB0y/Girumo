import assert from "node:assert/strict";
import { test } from "node:test";
import { insertAt, removeBlock } from "./blocks-edit";
import { updateNode } from "./edit";
import { nomeDoBloco } from "./labels";
import { parseFlowDef } from "./schema";
import type { FlowDef, TriggerNode } from "./types";
import { validateFlow } from "./validate";

const ctx = { campaignSlugs: null, accountConnected: true, keywordsInUse: [] };
const base = (on: TriggerNode["on"]): FlowDef => ({
  v: 1,
  nodes: [
    { id: "gatilho", type: "trigger", on, keywords: ["oi"], postId: null, publicReply: null, storyReplies: false },
    { id: "pede", type: "message", text: "Quer ver a loja?", button: null, wait: { minutes: 60 } },
    { id: "fim", type: "message", text: "Gostou?", button: null, wait: null },
  ],
  edges: [{ from: "gatilho", out: "next", to: "pede" }, { from: "pede", out: "replied", to: "fim" }],
});
const codigos = (d: FlowDef) => validateFlow(d, ctx).map((i) => i.code);

test("Foto ou vídeo entra no meio do caminho, pede o arquivo, e com ele o fluxo publica e passa pelo schema", () => {
  const novo = insertAt(base("dm"), "pede", "replied", "midia");
  assert.deepEqual(novo.edges.filter((e) => e.from === "midia"), [{ from: "midia", out: "next", to: "fim" }]);
  assert.deepEqual(codigos(novo), ["midia_vazia"]);
  const pronto = updateNode(novo, "midia", { mediaId: "abc", kind: "video", name: "loja.mp4" });
  assert.deepEqual(codigos(pronto), []);
  assert.equal(parseFlowDef(JSON.parse(JSON.stringify(pronto))).ok, true);
  assert.equal(nomeDoBloco(pronto.nodes.find((n) => n.id === "midia")!), "Foto ou vídeo: loja.mp4");
  assert.deepEqual(removeBlock(pronto, "midia").edges, base("dm").edges);
});

test("depois de comentário: não pode ser o 1º direct, nem vir antes da resposta; depois dela pode", () => {
  const com = (d: FlowDef) => updateNode(d, "midia", { mediaId: "abc", kind: "image", name: "a.png" });
  assert.ok(codigos(com(insertAt(base("comment"), "gatilho", "next", "midia"))).includes("midia_no_primeiro_direct"));
  assert.deepEqual(codigos(com(insertAt(base("comment"), "pede", "replied", "midia"))), []);
});
