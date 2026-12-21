import assert from "node:assert/strict";
import { test } from "node:test";
import type { FlowDef, FlowOut } from "@/lib/ig/flow/types";
import { createFakeTransport } from "@/lib/ig/transport/fake";
import { ZernioError } from "@/lib/ig/transport/types";
import { advance, type Deps, type RunState } from "./advance";
import { contatoDaPessoa } from "./ficha";
import { criarContatosFalsos } from "./ficha-falsa";

const agora = () => new Date("2026-10-06T12:00:00Z");
/** Quem comentou e já respondeu no direct: `retomar` continua da pergunta. */
const run: RunState = { id: "run-1", flowId: "f1", ref: "ref123456789", sourceKind: "comment", providerAccountId: "z1", igUserId: "u1", comment: null, conversationId: "conv-1", windowExpiresAt: "2026-10-07T12:00:00Z", directsSent: 1 };
const def: FlowDef = {
  v: 1,
  nodes: [
    { id: "gatilho", type: "trigger", on: "comment", keywords: ["quero"], postId: null, publicReply: null, storyReplies: false },
    { id: "pede", type: "message", text: "Me responde aqui", button: null, wait: { minutes: 60 } },
    { id: "segue", type: "condition", check: "follows" },
    { id: "pede_seguir", type: "message", text: "Segue a loja e me responde", button: null, wait: { minutes: 60 } },
    { id: "convite", type: "invite", text: "Link:", campaignSlug: "vip", remindAfterMinutes: null },
  ],
  edges: [
    { from: "gatilho", out: "next", to: "pede" },
    { from: "pede", out: "replied", to: "segue" },
    { from: "segue", out: "yes", to: "convite" },
    { from: "segue", out: "no", to: "pede_seguir" },
    { from: "pede_seguir", out: "replied", to: "segue" },
  ],
};

function montar(opts: Parameters<typeof createFakeTransport>[0], extra: Partial<Deps> = {}) {
  const { transport, chamadas } = createFakeTransport(opts);
  const passos: Array<[string, FlowOut]> = [];
  const soltos: number[] = [];
  const deps: Deps = {
    transport,
    now: agora,
    contato: contatoDaPessoa(criarContatosFalsos({ inicial: { ig_user_id: "u1" } }).contatos, "loja-a", "u1", null, agora().toISOString()),
    link: async (slug) => `https://app/r/${slug}`,
    step: async (n, o) => { passos.push([n, o]); },
    soltarAck: () => { soltos.push(chamadas.length); },
    ...extra,
  };
  return { deps, chamadas, passos, soltos };
}
const respondeu = { nodeId: "pede", out: "replied" as const };

test("segue a loja: solta o webhook, pergunta pela pessoa certa e manda o convite", async () => {
  const { deps, chamadas, passos, soltos } = montar({ segue: true });
  const r = await advance(def, run, deps, respondeu);
  assert.deepEqual([r.status, r.nodeId], ["done", "convite"]);
  assert.deepEqual(chamadas.map((c) => c.metodo), ["followStatus", "sendMessage"]);
  assert.deepEqual(chamadas[0].args, { accountId: "z1", userId: "u1" });
  assert.deepEqual(soltos, [0], "o webhook responde antes da consulta");
  assert.deepEqual(passos, [["pede", "replied"], ["segue", "yes"]]);
});

test("não segue, ou o Instagram não informa: pede pra seguir e espera a resposta", async () => {
  for (const segue of [false, null]) {
    const { deps, passos } = montar({ segue });
    const r = await advance(def, run, deps, respondeu);
    assert.deepEqual([r.status, r.waiting, r.nodeId], ["active", "reply", "pede_seguir"], String(segue));
    assert.deepEqual(passos.at(-1), ["segue", "no"]);
  }
});

test("respondeu depois de seguir: confere de novo e o convite sai", async () => {
  const { deps, chamadas } = montar({ segue: true });
  const r = await advance(def, run, deps, { nodeId: "pede_seguir", out: "replied" });
  assert.equal(r.nodeId, "convite");
  assert.equal(chamadas.filter((c) => c.metodo === "followStatus").length, 1);
});

test("erro passageiro insiste 3 vezes; erro fixo não insiste; nos dois a pessoa recebe direct", async () => {
  for (const [status, vezes] of [[503, 3], [403, 1]] as const) {
    const pausas: number[] = [];
    const { deps, chamadas } = montar({ falhar: { followStatus: new ZernioError(status, "api_error", "x", null, "x") } }, { esperar: async (ms) => { pausas.push(ms); } });
    const r = await advance(def, run, deps, respondeu);
    assert.equal(r.nodeId, "pede_seguir", String(status));
    assert.equal(chamadas.filter((c) => c.metodo === "followStatus").length, vezes);
    assert.equal(pausas.length, vezes - 1);
  }
});

test("reenvio do evento: a saída gravada vale, sem perguntar de novo", async () => {
  const { deps, chamadas } = montar({ segue: false }, { saidasGravadas: new Map([["segue", "yes"]]) });
  const r = await advance(def, run, deps, respondeu);
  assert.equal(r.nodeId, "convite");
  assert.ok(chamadas.every((c) => c.metodo !== "followStatus"));
});

/** A Zernio guarda a chave por 24 h: repetida, devolve a resposta antiga e não manda nada. */
const chaves = (chamadas: ReturnType<typeof montar>["chamadas"]) => chamadas.flatMap((c) => (c.metodo === "sendMessage" ? [c.args.idempotencyKey] : []));

test("respondeu sem seguir duas vezes: o pedido sai de novo com outra chave, e o reenvio da mesma resposta repete a chave", async () => {
  const { deps, chamadas } = montar({ segue: false });
  const deNovo = { nodeId: "pede_seguir", out: "replied" as const };
  await advance(def, { ...run, respostaId: "m-1" }, deps, respondeu);
  await advance(def, { ...run, respostaId: "m-2" }, deps, deNovo);
  await advance(def, { ...run, respostaId: "m-2" }, deps, deNovo);
  const [a, b, c] = chaves(chamadas);
  assert.notEqual(a, b, "o segundo pedido é outro direct");
  assert.equal(b, c, "reenvio do mesmo evento não duplica");
});

test("a chave cabe nos 255 caracteres da Zernio mesmo com id de mensagem comprido", async () => {
  const { deps, chamadas } = montar({ segue: false });
  await advance(def, { ...run, respostaId: "x".repeat(400) }, deps, respondeu);
  assert.ok(chaves(chamadas).every((k) => k.length <= 255));
});
