import assert from "node:assert/strict";
import { test } from "node:test";
import type { FlowDef, FlowNode, FlowOut } from "@/lib/ig/flow/types";
import { createFakeTransport } from "@/lib/ig/transport/fake";
import { ZernioError } from "@/lib/ig/transport/types";
import { advance, type Deps, type RunState } from "./advance";
import { contatoDaPessoa } from "./ficha";
import { criarContatosFalsos } from "./ficha-falsa";

const agora = () => new Date("2026-10-06T12:00:00Z");
const dm: RunState = { id: "run-1", flowId: "f1", ref: "ref123456789", sourceKind: "dm", providerAccountId: "z1", igUserId: "u1", comment: null, conversationId: "conv-9", windowExpiresAt: "2026-10-07T12:00:00Z", directsSent: 0 };
const video: FlowNode = { id: "video", type: "media", mediaId: "m1", kind: "video", name: "loja.mp4" };
const fluxo = (midia: FlowNode = video): FlowDef => ({
  v: 1,
  nodes: [
    { id: "gatilho", type: "trigger", on: "dm", keywords: ["oi"], postId: null, publicReply: null, storyReplies: false },
    midia,
    { id: "pergunta", type: "message", text: "Gostou?", button: null, wait: { minutes: 60 } },
  ],
  edges: [{ from: "gatilho", out: "next", to: "video" }, { from: "video", out: "next", to: "pergunta" }],
});

function montar(opts: Parameters<typeof createFakeTransport>[0] = {}, extra: Partial<Deps> = {}) {
  const { transport, chamadas } = createFakeTransport(opts);
  const ordem: string[] = [];
  const passos: Array<[string, FlowOut]> = [];
  const esperas: number[] = [];
  const { contatos } = criarContatosFalsos({ inicial: { ig_user_id: "u1" } });
  const deps: Deps = {
    transport: { ...transport, sendMedia: (i) => { ordem.push("video"); return transport.sendMedia(i); }, sendMessage: (i) => { ordem.push("texto"); return transport.sendMessage(i); } },
    now: agora,
    contato: contatoDaPessoa(contatos, "loja-a", "u1", null, agora().toISOString()),
    link: async () => "x",
    step: async (n, o) => { ordem.push(`passo:${n}`); passos.push([n, o]); },
    midia: async (id) => ({ url: `https://arquivos/${id}?assinado`, tipo: "video" }),
    soltarAck: () => { ordem.push("ack"); },
    esperar: async (ms) => { esperas.push(ms); },
    ...extra,
  };
  return { deps, chamadas, ordem, passos, esperas };
}

test("vídeo: grava o passo, libera o ack, manda o vídeo e só então a próxima mensagem", async () => {
  const { deps, chamadas, ordem } = montar();
  const r = await advance(fluxo(), dm, deps);
  assert.deepEqual(ordem, ["passo:gatilho", "passo:video", "ack", "video", "texto"]);
  assert.deepEqual([r.status, r.nodeId, r.waiting, r.directsSent], ["active", "pergunta", "reply", 2]);
  assert.deepEqual(chamadas[0], { metodo: "sendMedia", args: { accountId: "z1", conversationId: "conv-9", attachmentUrl: "https://arquivos/m1?assinado", attachmentType: "video", idempotencyKey: "run-1:video" } });
});

test("vídeo recusado, fora do ar ou apagado não para o fluxo nem é tentado de novo", async () => {
  for (const erro of [new ZernioError(422, "invalid", "attachment_fetch_failed", null, "x"), new ZernioError(0, "network_error", "network_error", null, "x")]) {
    const { deps, ordem } = montar({ falhar: { sendMedia: erro } });
    const r = await advance(fluxo(), dm, deps);
    assert.deepEqual([r.status, r.nodeId, r.directsSent], ["active", "pergunta", 1]);
    assert.equal(ordem.filter((o) => o === "video").length, 1);
  }
  for (const midia of [async () => null, async () => { throw new Error("banco fora"); }]) {
    const { deps, ordem } = montar({}, { midia });
    assert.equal((await advance(fluxo(), dm, deps)).nodeId, "pergunta");
    assert.ok(!ordem.includes("video"));
  }
});

test("reenvio do evento: o vídeo cujo passo já foi gravado não sai de novo", async () => {
  const { deps, ordem } = montar({}, { saidasGravadas: new Map<string, FlowOut>([["video", "next"]]) });
  const r = await advance(fluxo(), dm, deps);
  assert.equal(r.nodeId, "pergunta");
  assert.deepEqual(ordem, ["passo:gatilho", "texto"]);
});

test("depois do ack ninguém reenvia o evento: a mensagem seguinte é tentada 3 vezes, com a mesma chave", async () => {
  const fora = new ZernioError(503, "api_error", "temporarily_unavailable", null, "x");
  const { deps, chamadas, esperas } = montar({ falhar: { sendMessage: fora } });
  await assert.rejects(advance(fluxo(), dm, deps));
  const textos = chamadas.filter((c) => c.metodo === "sendMessage");
  assert.equal(textos.length, 3);
  assert.equal(new Set(textos.map((c) => c.metodo === "sendMessage" && c.args.idempotencyKey)).size, 1);
  assert.equal(esperas.length, 2);
});

test("sem vídeo no caminho nada muda: uma tentativa e nenhum ack adiantado", async () => {
  const def = fluxo();
  const semVideo: FlowDef = { ...def, nodes: def.nodes.filter((n) => n.id !== "video"), edges: [{ from: "gatilho", out: "next", to: "pergunta" }] };
  const { deps, chamadas, ordem } = montar({ falhar: { sendMessage: new ZernioError(503, "api_error", "temporarily_unavailable", null, "x") } });
  await assert.rejects(advance(semVideo, dm, deps));
  assert.equal(chamadas.length, 1);
  assert.ok(!ordem.includes("ack"));
});

test("janela fechada: o vídeo não sai", async () => {
  const { deps, ordem } = montar();
  const r = await advance(fluxo(), { ...dm, windowExpiresAt: "2026-10-06T11:00:00Z" }, deps);
  assert.equal(r.errorCode, "window_expired");
  assert.ok(!ordem.includes("video"));
});
