import assert from "node:assert/strict";
import { test } from "node:test";
import { updateNode } from "@/lib/ig/flow/edit";
import { rotuloDaSaida } from "@/lib/ig/flow/labels";
import { removeButton } from "@/lib/ig/flow/buttons-edit";
import { parseFlowDef } from "@/lib/ig/flow/schema";
import { outsOf, type FlowDef, type FlowOut, type MessageNode } from "@/lib/ig/flow/types";
import { validateFlow } from "@/lib/ig/flow/validate";
import { createFakeTransport } from "@/lib/ig/transport/fake";
import type { EventoZernio, MensagemRecebida } from "@/lib/ig/webhook/events";
import type { RunRow } from "@/lib/stores/ig-runs";
import { enviarLembrete } from "./advance";
import { ambiente, direct } from "./ambiente-falso";
import { tratarEvento } from "./handle-event";
import { decidirRetomada } from "./resposta";

const LEMBRETE = { minutes: 120, text: "Quer ver todos os kits?", button: "Ver todos os kits" };
const pergunta = (extra: Partial<MessageNode> = {}): MessageNode => ({ id: "q", type: "message", text: "É pra qual idade?", button: null, wait: { minutes: 1380 }, saveTo: "idade", buttons: [{ label: "Bebê", action: { kind: "goto" } }, { label: "Juvenil", action: { kind: "goto" } }], reminder: LEMBRETE, ...extra });
const fluxo = (q: MessageNode = pergunta(), out: FlowOut | null = "reminder"): FlowDef => ({
  v: 1,
  nodes: [
    { id: "g", type: "trigger", on: "dm", keywords: ["kit"], postId: null, publicReply: null, storyReplies: false },
    q,
    { id: "kit", type: "message", text: "O kit de bebê", button: null, wait: null },
    { id: "todos", type: "message", text: "Todos os kits", button: null, wait: null },
  ],
  edges: [{ from: "g", out: "next", to: "q" }, { from: "q", out: q.wait ? (q.buttons ? "b0" : "replied") : "next", to: "kit" }, ...(out ? [{ from: "q", out, to: "todos" }] : [])],
});
const chegou = (text: string | null, payload?: string) => ({ message: { text }, metadata: payload ? { postbackPayload: payload } : undefined }) as unknown as MensagemRecebida;
const decidir = (q: MessageNode, text: string | null, payload?: string) => decidirRetomada(fluxo(q), q, "run-1", chegou(text, payload));

test("o lembrete com botão próprio sai só com ele, no lugar dos botões da pergunta", async () => {
  const { transport, chamadas } = createFakeTransport({});
  const run = { id: "run-1", ref: "ref-1", providerAccountId: "z1", conversationId: "c1" };
  const deps = { transport, link: async () => "https://app/r/vip" };
  await enviarLembrete(pergunta(), LEMBRETE.text, run, deps);
  await enviarLembrete(pergunta({ reminder: { ...LEMBRETE, button: null } }), LEMBRETE.text, run, deps);
  const botoes = chamadas.map((c) => (c.args as { buttons: Array<{ title: string; payload: string }> }).buttons.map((b) => [b.title, b.payload]));
  assert.deepEqual(botoes, [[["Ver todos os kits", "run-1:q:lembrete"]], [["Bebê", "run-1:q:b0"], ["Juvenil", "run-1:q:b1"]]]);
});

test("tocar ou digitar o botão do lembrete segue por `reminder` sem gravar a resposta; a pergunta continua valendo", () => {
  for (const q of [pergunta(), pergunta({ buttons: undefined, choices: ["Bebê", "Juvenil"] }), pergunta({ buttons: undefined })]) {
    assert.deepEqual(decidir(q, "Ver todos os kits", "run-1:q:lembrete"), { nodeId: "q", out: "reminder" });
    assert.deepEqual(decidir(q, "ver todos os KITS"), { nodeId: "q", out: "reminder" });
  }
  assert.equal(decidir(pergunta(), "quero ver todos os kits")?.out, "reminder");
  assert.deepEqual(decidir(pergunta(), null, "run-1:q:b1"), { nodeId: "q", out: "b1", guardar: { campo: "idade", valor: "Juvenil" } });
  assert.equal(decidir(pergunta(), "bebê, ver todos os kits")?.out, "b0", "respondeu à pergunta: a resposta vale mais que o lembrete");
});

test("texto digitado que responde à pergunta não cai no lembrete, mesmo parecido com o botão dele", () => {
  const livre = (button: string, extra: Partial<MessageNode> = {}) => pergunta({ buttons: undefined, reminder: { ...LEMBRETE, button }, ...extra });
  const saida = (q: MessageNode, texto: string) => decidir(q, texto)?.out;
  assert.equal(saida(livre("Sim, ver todos", { wait: { minutes: 1380, keywords: ["sim", "quero"] } }), "sim"), "replied");
  assert.equal(saida(livre("Sim, ver todos"), "sim, tenho loja"), "replied");
  assert.equal(saida(livre("Sim"), "sim, tenho loja"), "replied");
  assert.equal(saida(livre("Quero ver", { button: "Quero ver" }), "quero ver"), "replied");
});

test("toque no lembrete de outro bloco, de outro run ou que perdeu o botão não vira resposta", () => {
  const solta = pergunta({ buttons: undefined });
  for (const payload of ["run-1:outra:lembrete", "run-9:q:lembrete"]) assert.equal(decidir(solta, "Ver todos os kits", payload), null, payload);
  assert.equal(decidir({ ...solta, reminder: { ...LEMBRETE, button: null } }, "Ver todos os kits", "run-1:q:lembrete"), null);
});

test("de ponta a ponta: o toque no lembrete retoma o atendimento e manda o bloco ligado nele", async () => {
  const esperando = { id: "run-esp", tenant_id: "loja-a", ig_account_id: "a1", flow_id: "f", flow_version: 1, source_kind: "dm", source_id: "m-0", ig_user_id: "u1", username: null, matched_keyword: null, ref: "ref-esp", status: "active", node_id: "q", waiting: "reply", wake_at: "2026-10-07T11:00:00Z", window_expires_at: "2026-10-07T11:00:00Z", clicked_at: null, error_code: null, error_message: null, started_at: "2026-10-06T11:00:00Z", updated_at: "2026-10-06T11:00:01Z", finished_at: null } as RunRow;
  const { amb, chamadas, fichas } = ambiente({ fluxos: async () => [{ id: "f", version: 1, published: fluxo() }], esperando });
  const base = direct as Extract<EventoZernio, { event: "message.received" }>;
  const ev: EventoZernio = { ...base, message: { ...base.message, platformMessageId: "m-lembrete", text: "Ver todos os kits" }, metadata: { postbackPayload: "run-esp:q:lembrete" } };
  assert.equal((await tratarEvento(ev, amb)).kind, "handled");
  assert.deepEqual(chamadas.map((c) => (c.args as { message: string }).message), ["Todos os kits"]);
  assert.equal(fichas.linhas.get("loja-a:u1")?.fields.idade, undefined);
});

test("a saída só existe com o botão ligado numa pergunta que espera, e some junto com ele", () => {
  assert.deepEqual(outsOf(pergunta()), ["b0", "b1", "other", "reminder", "timeout"]);
  assert.deepEqual(outsOf(pergunta({ reminder: { ...LEMBRETE, button: null } })), ["b0", "b1", "other", "timeout"]);
  assert.deepEqual(outsOf(pergunta({ wait: null, buttons: undefined })), ["next"]);
  assert.equal(rotuloDaSaida("reminder", pergunta()), "Ver todos os kits (no lembrete)");
  const ligada = (d: FlowDef) => d.edges.some((e) => e.out === "reminder");
  assert.equal(ligada(updateNode(fluxo(), "q", { reminder: { ...LEMBRETE, button: "" } })), true, "apagar o texto para reescrever não solta a ligação");
  assert.equal(ligada(updateNode(fluxo(), "q", { reminder: { ...LEMBRETE, button: null } })), false);
  assert.equal(ligada(updateNode(fluxo(), "q", { reminder: null })), false);
  const semIr = removeButton(removeButton(fluxo(), "q", 1), "q", 0);
  assert.equal(ligada(semIr), false, "sem botão de ir a mensagem não espera, e o lembrete sai");
});

test("publicar pede texto curto e destino para o botão do lembrete", () => {
  const ver = (def: FlowDef) => validateFlow(def, { campaignSlugs: null, accountConnected: true, keywordsInUse: [] }).map((i) => i.code);
  const com = (button: string) => pergunta({ reminder: { ...LEMBRETE, button } });
  assert.deepEqual(ver(fluxo()), []);
  assert.deepEqual(ver(fluxo(com(" "))), ["botao_vazio"]);
  assert.deepEqual(ver(fluxo(com("a".repeat(21)))), ["botoes_invalidos"]);
  assert.deepEqual(ver({ ...fluxo(pergunta(), null), nodes: fluxo().nodes.filter((n) => n.id !== "todos") }), ["botoes_invalidos"]);
  assert.equal(parseFlowDef(fluxo()).ok, true);
});
