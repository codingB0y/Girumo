import assert from "node:assert/strict";
import { test } from "node:test";
import { linkDoWhatsApp, urlValida } from "./buttons";
import { rotuloDaSaida, tituloDoBloco } from "./labels";
import { outsOf, type FlowButton, type FlowDef, type FlowNode, type MessageNode } from "./types";
import { validateFlow, type ValidateContext } from "./validate";

const ok: ValidateContext = { campaignSlugs: ["vip"], accountConnected: true, keywordsInUse: [] };
const codes = (def: FlowDef) => validateFlow(def, ok).map((i) => i.code).sort();
const gatilho = (on: "dm" | "comment"): FlowNode => ({ id: "gatilho", type: "trigger", on, keywords: ["quero"], postId: null, publicReply: null, storyReplies: false });
const menu = (buttons: FlowButton[], extra: Partial<MessageNode> = {}): MessageNode => ({ id: "menu", type: "message", text: "Oi! Como posso te ajudar?", button: null, wait: { minutes: 60 }, buttons, ...extra });
const ir = (label: string): FlowButton => ({ label, action: { kind: "goto" } });
const zap: FlowButton = { label: "Falar com vendedora", action: { kind: "whatsapp", phone: "5511912345678", text: "Oi!" } };
const so = (...nodes: FlowNode[]): FlowDef => ({ v: 1, nodes, edges: nodes.slice(1).map((n, i) => ({ from: nodes[i].id, out: i === 0 ? "next" : "b0", to: n.id })) });

test("link do WhatsApp só com dígitos e a mensagem pronta codificada; link de site só http(s) sem espaço", () => {
  assert.equal(linkDoWhatsApp("+55 (11) 91234-5678", " Oi, tudo bem? "), "https://wa.me/5511912345678?text=Oi%2C%20tudo%20bem%3F");
  assert.equal(linkDoWhatsApp("5511912345678", ""), "https://wa.me/5511912345678");
  assert.equal(urlValida("https://loja.com/catalogo"), "https://loja.com/catalogo");
  for (const ruim of ["javascript:alert(1)", "loja.com", "https://loja .com", ""]) assert.equal(urlValida(ruim), null, ruim);
});

test("saídas: um b<i> por botão de ir, mais other e timeout; mensagem só com links segue direto", () => {
  assert.deepEqual(outsOf(menu([ir("A"), zap, ir("C")])), ["b0", "b2", "other", "timeout"]);
  assert.deepEqual(outsOf(menu([zap], { wait: null })), ["next"]);
  const m = menu([ir("Link do grupo"), zap]);
  assert.equal(rotuloDaSaida("b0", m), "Link do grupo");
  assert.equal(tituloDoBloco(m), "Mensagem com botões");
  assert.equal(tituloDoBloco(menu([zap], { wait: null })), "Link de WhatsApp");
});

test("fluxo só de atendimento publica sem convite; fluxo que não manda nada é cobrado", () => {
  assert.deepEqual(codes(so(gatilho("dm"), menu([zap], { wait: null }))), []);
  assert.deepEqual(codes({ v: 1, nodes: [gatilho("dm")], edges: [] }), ["sem_convite"]);
});

test("botões: de 1 a 3, rótulo até 20, nada de escolhas junto, ir exige espera, link e campanha conferidos", () => {
  assert.ok(codes(so(gatilho("dm"), menu([ir("A"), ir("B"), ir("C"), ir("D")]))).includes("botoes_invalidos"));
  assert.ok(codes(so(gatilho("dm"), menu([ir("Um rótulo comprido demais aqui")]))).includes("botoes_invalidos"));
  assert.ok(codes(so(gatilho("dm"), menu([ir("")]))).includes("botao_vazio"));
  assert.ok(codes(so(gatilho("dm"), menu([ir("A")], { choices: ["Sim"] }))).includes("botoes_invalidos"));
  assert.ok(codes(so(gatilho("dm"), menu([ir("A")], { wait: null }))).includes("botao_sem_espera"));
  assert.ok(codes(so(gatilho("dm"), menu([{ label: "Zap", action: { kind: "whatsapp", phone: "1234", text: "" } }], { wait: null }))).includes("botoes_invalidos"));
  assert.ok(codes(so(gatilho("dm"), menu([{ label: "Site", action: { kind: "url", url: "loja.com" } }], { wait: null }))).includes("botoes_invalidos"));
  assert.ok(codes(so(gatilho("dm"), menu([{ label: "Grupo", action: { kind: "group", campaignSlug: null } }], { wait: null }))).includes("sem_campanha"));
  assert.ok(codes(so(gatilho("dm"), menu([{ label: "Grupo", action: { kind: "group", campaignSlug: "sumiu" } }], { wait: null }))).includes("campanha_inexistente"));
  assert.ok(codes(so(gatilho("dm"), menu([ir("A")], { text: "x".repeat(641) }))).includes("texto_longo"));
});

test("depois de comentário, o 1º direct com botões é recusado; depois do toque, a mensagem seguinte pode ter botões", () => {
  assert.ok(codes(so(gatilho("comment"), menu([zap], { wait: null }))).includes("botao_no_primeiro_direct"));
  const pergunta: MessageNode = { id: "q", type: "message", text: "Quer o link?", button: null, wait: { minutes: 60 }, choices: ["Sim"] };
  const depois = menu([zap], { id: "menu2", wait: null });
  const def: FlowDef = { v: 1, nodes: [gatilho("comment"), pergunta, depois], edges: [{ from: "gatilho", out: "next", to: "q" }, { from: "q", out: "v0", to: "menu2" }] };
  assert.deepEqual(codes(def), []);
});
