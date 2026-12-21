import assert from "node:assert/strict";
import { test } from "node:test";
import type { FlowButton, FlowDef, FlowEdge, FlowNode, FlowOut, MessageNode } from "@/lib/ig/flow/types";
import { createFakeTransport } from "@/lib/ig/transport/fake";
import type { MensagemRecebida } from "@/lib/ig/webhook/events";
import { advance, type Deps, type RunState } from "./advance";
import { contatoDaPessoa } from "./ficha";
import { criarContatosFalsos } from "./ficha-falsa";
import { decidirRetomada, saidaDeReserva } from "./resposta";

const agora = () => new Date("2026-10-06T12:00:00Z");
const dm: RunState = { id: "run-1", flowId: "f1", ref: "ref123456789", sourceKind: "dm", providerAccountId: "z1", igUserId: "u1", comment: null, conversationId: "conv-1", windowExpiresAt: "2026-10-07T12:00:00Z", directsSent: 0 };
const comentario: RunState = { ...dm, sourceKind: "comment", comment: { platformPostId: "post", commentId: "com" }, conversationId: null, windowExpiresAt: "2026-10-13T12:00:00Z" };

function montar() {
  const { transport, chamadas } = createFakeTransport({});
  const passos: Array<[string, FlowOut]> = [];
  const { contatos } = criarContatosFalsos({ inicial: { ig_user_id: "u1" } });
  const contato = contatoDaPessoa(contatos, "loja-a", "u1", null, agora().toISOString());
  const deps: Deps = { transport, now: agora, contato, link: async (slug, ref) => `https://app/r/${slug}?ig=${ref}`, step: async (n, o) => { passos.push([n, o]); } };
  return { deps, chamadas, passos };
}

const gatilho = (on: "dm" | "comment"): FlowNode => ({ id: "gatilho", type: "trigger", on, keywords: ["quero"], postId: null, publicReply: null, storyReplies: false });
const BOTOES: FlowButton[] = [
  { label: "Link do grupo", action: { kind: "goto" } },
  { label: "Falar com vendedora", action: { kind: "whatsapp", phone: "+55 (11) 91234-5678", text: "Oi! Vim pelo Instagram." } },
  { label: "Ver catálogo", action: { kind: "url", url: "https://loja.exemplo.com/catalogo" } },
];
const menu = (extra: Partial<MessageNode> = {}): MessageNode => ({ id: "menu", type: "message", text: "Oi! Como posso te ajudar?", button: null, wait: { minutes: 60 }, buttons: BOTOES, saveTo: "assunto", ...extra });
const convite: FlowNode = { id: "convite", type: "invite", text: "Link:", campaignSlug: "vip", remindAfterMinutes: null };
const passa: FlowNode = { id: "passa", type: "handoff", text: null };
const flow = (nodes: FlowNode[], edges: FlowEdge[]): FlowDef => ({ v: 1, nodes, edges });
const lig = (from: string, out: FlowOut, to: string): FlowEdge => ({ from, out, to });
const def = flow([gatilho("dm"), menu(), convite, passa], [lig("gatilho", "next", "menu"), lig("menu", "b0", "convite"), lig("menu", "other", "passa")]);
const resposta = (text: string | null, payload?: string) => ({ message: { text }, metadata: payload ? { postbackPayload: payload } : undefined }) as unknown as MensagemRecebida;

test("mensagem com botões: ir vira postback run:bloco:b<i>, WhatsApp e site viram link; o run espera o toque", async () => {
  const { deps, chamadas } = montar();
  const r = await advance(def, dm, deps);
  assert.deepEqual([r.status, r.waiting, r.nodeId], ["active", "reply", "menu"]);
  const envio = chamadas[0];
  assert.ok(envio.metodo === "sendMessage");
  assert.deepEqual(envio.args.buttons, [
    { type: "postback", title: "Link do grupo", payload: "run-1:menu:b0" },
    { type: "url", title: "Falar com vendedora", url: "https://wa.me/5511912345678?text=Oi!%20Vim%20pelo%20Instagram." },
    { type: "url", title: "Ver catálogo", url: "https://loja.exemplo.com/catalogo" },
  ]);
  assert.equal(envio.args.quickReplies, undefined);
});

test("botão de grupo usa o link rastreado da campanha; mensagem só com links não espera e segue", async () => {
  const { deps, chamadas, passos } = montar();
  const soLinks = menu({ wait: null, buttons: [{ label: "Entrar no grupo", action: { kind: "group", campaignSlug: "vip" } }] });
  const fim: FlowNode = { id: "fim", type: "message", text: "Qualquer dúvida, é só chamar.", button: null, wait: null };
  const r = await advance(flow([gatilho("dm"), soLinks, fim], [lig("gatilho", "next", "menu"), lig("menu", "next", "fim")]), dm, deps);
  assert.deepEqual([r.status, r.nodeId], ["done", "fim"]);
  assert.ok(chamadas[0].metodo === "sendMessage");
  assert.deepEqual(chamadas[0].args.buttons, [{ type: "url", title: "Entrar no grupo", url: "https://app/r/vip?ig=ref123456789" }]);
  assert.deepEqual(passos.map((p) => p.join(":")), ["gatilho:next", "menu:next", "fim:next"]);
});

test("na resposta privada (1º direct depois de comentário) não vai botão: os links vão pro fim do texto", async () => {
  const { deps, chamadas } = montar();
  await advance(flow([gatilho("comment"), menu()], [lig("gatilho", "next", "menu")]), comentario, deps);
  assert.ok(chamadas[0].metodo === "privateReply");
  assert.equal(chamadas[0].args.message, "Oi! Como posso te ajudar?\nhttps://wa.me/5511912345678?text=Oi!%20Vim%20pelo%20Instagram.\nhttps://loja.exemplo.com/catalogo");
});

test("o toque no botão de ir leva à saída dele e guarda o rótulo; digitar o rótulo vale como toque", () => {
  const no = menu();
  assert.deepEqual(decidirRetomada(def, no, "run-1", resposta(null, "run-1:menu:b0")), { nodeId: "menu", out: "b0", guardar: { campo: "assunto", valor: "Link do grupo" } });
  assert.deepEqual(decidirRetomada(def, no, "run-1", resposta("link do grupo")), { nodeId: "menu", out: "b0", guardar: { campo: "assunto", valor: "Link do grupo" } });
});

test("outra resposta vai pra other quando ligada; sem other o run segue esperando; toque velho é ignorado", () => {
  const no = menu();
  assert.equal(decidirRetomada(def, no, "run-1", resposta("quanto custa?"))?.out, "other");
  const semOutro = flow(def.nodes, def.edges.filter((e) => e.out !== "other"));
  assert.equal(decidirRetomada(semOutro, no, "run-1", resposta("quanto custa?")), null);
  assert.equal(decidirRetomada(def, no, "run-1", resposta("Link do grupo", "run-velho:menu:b0")), null, "toque de outro run não vira resposta, nem com o rótulo no texto");
  assert.equal(decidirRetomada(def, no, "run-1", resposta(null, "run-1:menu:b1")), null, "b1 é link, não volta ao robô");
  assert.equal(saidaDeReserva(no), "other");
});
