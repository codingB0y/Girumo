import assert from "node:assert/strict";
import { test } from "node:test";
import { antesDoPrimeiroDirect, insertAt } from "./blocks-edit";
import { addButton, blocosSoltos, removeButton, updateButton } from "./buttons-edit";
import { MAX_NODES, outsOf, type FlowButton, type FlowDef, type FlowEdge, type FlowNode, type MessageNode } from "./types";

const gatilho: FlowNode = { id: "gatilho", type: "trigger", on: "dm", keywords: ["oi"], postId: null, publicReply: null, storyReplies: false };
const ir = (label: string): FlowButton => ({ label, action: { kind: "goto" } });
const site: FlowButton = { label: "Ver catálogo", action: { kind: "url", url: "https://loja.exemplo.com" } };
const fim: FlowNode = { id: "fim", type: "message", text: "Até logo", button: null, wait: null };
const outro: FlowNode = { id: "outro", type: "tag", add: ["x"], remove: [] };
const menu = (buttons: FlowButton[] | undefined, extra: Partial<MessageNode> = {}): MessageNode => ({ id: "menu", type: "message", text: "Oi!", button: null, wait: { minutes: 60 }, buttons, ...extra });
const no = (def: FlowDef, id: string) => def.nodes.find((n) => n.id === id);
const saidas = (def: FlowDef, from: string) => def.edges.filter((e) => e.from === from).map((e) => `${e.out}>${e.to}`).sort();
const lig = (from: string, out: FlowEdge["out"], to: string): FlowEdge => ({ from, out, to });

/** gatilho → menu (Link do grupo [ir] → fim, Catálogo [ir] solto, Outra resposta → outro). */
const comMenu = (): FlowDef => ({
  v: 1,
  nodes: [gatilho, menu([ir("Link do grupo"), ir("Catálogo")]), fim, outro],
  edges: [lig("gatilho", "next", "menu"), lig("menu", "b0", "fim"), lig("menu", "other", "outro")],
});

test("insertAt num botão solto põe o bloco novo ali, já ligado e sem nada depois", () => {
  const def = insertAt(comMenu(), "menu", "b1", "whatsapp");
  const novo = no(def, "whatsapp");
  assert.deepEqual(novo, { id: "whatsapp", type: "message", text: "", button: null, wait: null, buttons: [{ label: "Falar com vendedora", action: { kind: "whatsapp", phone: "", text: "Oi! Vim pelo Instagram." } }] });
  assert.deepEqual(saidas(def, "menu"), ["b0>fim", "b1>whatsapp", "other>outro"]);
  assert.deepEqual(saidas(def, "whatsapp"), []);
});

test("insertAt numa saída ocupada entra no meio: o que vinha depois passa a vir depois do bloco novo", () => {
  const def = insertAt(comMenu(), "menu", "b0", "mensagem");
  assert.deepEqual(no(def, "mensagem"), { id: "mensagem", type: "message", text: "", button: null, wait: null });
  assert.deepEqual(saidas(def, "menu"), ["b0>mensagem", "other>outro"]);
  assert.deepEqual(saidas(def, "mensagem"), ["next>fim"]);
});

test("os blocos de link nascem com um botão de link; a mensagem com botões, com um botão de ir e a espera", () => {
  const def = insertAt(insertAt(insertAt(comMenu(), "menu", "b1", "grupo"), "menu", "other", "site"), "fim", "next", "botoes");
  const grupo = no(def, "grupo");
  assert.deepEqual(grupo?.type === "message" && grupo.buttons, [{ label: "Entrar no grupo", action: { kind: "group", campaignSlug: null } }]);
  assert.deepEqual(grupo && outsOf(grupo), ["next"]);
  const deSite = no(def, "site");
  assert.deepEqual(deSite?.type === "message" && deSite.buttons, [{ label: "Ver catálogo", action: { kind: "url", url: "" } }]);
  assert.deepEqual(saidas(def, "site"), ["next>outro"], "entrou no meio da saída Outra resposta");
  const botoes = no(def, "botoes");
  assert.ok(botoes?.type === "message" && botoes.wait?.minutes === 1380);
  assert.deepEqual(botoes && outsOf(botoes), ["b0", "other", "timeout"]);
});

test("insertAt recusa saída que o bloco não tem, origem que não existe e Passar pra loja no meio do caminho", () => {
  const def = comMenu();
  assert.equal(insertAt(def, "menu", "b2", "mensagem"), def, "b2 não existe: o menu tem 2 botões");
  assert.equal(insertAt(def, "sumiu", "next", "mensagem"), def);
  assert.equal(insertAt(def, "menu", "b0", "loja"), def, "b0 já leva ao fim");
  assert.deepEqual(saidas(insertAt(def, "menu", "b1", "loja"), "menu"), ["b0>fim", "b1>loja", "other>outro"]);
});

test("addButton: o primeiro botão de ir numa mensagem leva o Segue pra ele e cria a espera; botão de link não mexe", () => {
  const def: FlowDef = { v: 1, nodes: [gatilho, menu(undefined, { wait: null }), fim], edges: [lig("gatilho", "next", "menu"), lig("menu", "next", "fim")] };
  const comLink = addButton(def, "menu", site);
  assert.deepEqual(saidas(comLink, "menu"), ["next>fim"]);
  assert.equal((no(comLink, "menu") as MessageNode).wait, null);
  const comIr = addButton(comLink, "menu", ir("Quero"));
  assert.deepEqual(saidas(comIr, "menu"), ["b1>fim"]);
  assert.deepEqual((no(comIr, "menu") as MessageNode).wait, { minutes: 1380 });
});

test("addButton para no limite de 3 e tira as palavras da espera (o toque é o filtro)", () => {
  const def: FlowDef = { v: 1, nodes: [gatilho, menu([], { wait: { minutes: 60, keywords: ["sim"] } })], edges: [lig("gatilho", "next", "menu")] };
  const cheio = addButton(addButton(addButton(def, "menu", ir("A")), "menu", ir("B")), "menu", ir("C"));
  assert.deepEqual((no(cheio, "menu") as MessageNode).wait, { minutes: 60 });
  assert.equal(addButton(cheio, "menu", ir("D")), cheio);
});

test("updateButton de ir para link solta a ligação do botão; sem botão de ir, cai a espera, Outra resposta e o tempo", () => {
  const def = updateButton(comMenu(), "menu", 0, site);
  assert.deepEqual(saidas(def, "menu"), ["other>outro"], "b0 virou link, b1 segue de ir");
  const soLinks = updateButton(def, "menu", 1, { label: "Zap", action: { kind: "whatsapp", phone: "5511912345678", text: "" } });
  assert.deepEqual(saidas(soLinks, "menu"), []);
  assert.equal((no(soLinks, "menu") as MessageNode).wait, null);
  assert.deepEqual(updateButton(comMenu(), "menu", 0, ir("Novo rótulo")).edges, comMenu().edges, "trocar só o rótulo não mexe nas ligações");
});

test("trocar o papel da mensagem (esperar resposta ou só links) tira o lembrete: o texto era do outro papel", () => {
  const grupo: FlowButton = { label: "Entrar no grupo", action: { kind: "group", campaignSlug: "vip" } };
  const com = (botoes: FlowButton[], wait: MessageNode["wait"]): FlowDef => ({ v: 1, nodes: [gatilho, menu(botoes, { wait, reminder: { minutes: 60, text: "Oi?" } })], edges: [lig("gatilho", "next", "menu")] });
  const lembrete = (def: FlowDef) => (no(def, "menu") as MessageNode).reminder?.text;
  assert.equal(lembrete(updateButton(com([ir("A")], { minutes: 120 }), "menu", 0, grupo)), undefined);
  assert.equal(lembrete(addButton(com([grupo], null), "menu", ir("A"))), undefined);
  assert.equal(lembrete(addButton(com([grupo], null), "menu", site)), "Oi?", "segue só com links");
  assert.equal(lembrete(addButton(com([ir("A")], { minutes: 120 }), "menu", grupo)), "Oi?", "segue esperando");
});

test("removeButton renumera as ligações dos botões seguintes e, sem botão nenhum, a mensagem volta a ser só texto", () => {
  const def: FlowDef = {
    v: 1,
    nodes: [gatilho, menu([ir("A"), site, ir("C")]), fim, outro],
    edges: [lig("gatilho", "next", "menu"), lig("menu", "b0", "fim"), lig("menu", "b2", "outro"), lig("menu", "timeout", "fim")],
  };
  const semA = removeButton(def, "menu", 0);
  assert.deepEqual((no(semA, "menu") as MessageNode).buttons?.map((b) => b.label), ["Ver catálogo", "C"]);
  assert.deepEqual(saidas(semA, "menu"), ["b1>outro", "timeout>fim"]);
  const vazio = removeButton(removeButton(semA, "menu", 0), "menu", 0);
  assert.equal("buttons" in (no(vazio, "menu") as MessageNode), false);
  assert.deepEqual(saidas(vazio, "menu"), []);
  assert.equal(removeButton(def, "menu", 7), def);
  assert.deepEqual(blocosSoltos(def, removeButton(def, "menu", 0)), [], "fim segue alcançável pelo tempo esgotado");
  assert.deepEqual(blocosSoltos(def, removeButton(def, "menu", 2)), ["outro"]);
});

test("insertAt para no limite de blocos do fluxo", () => {
  const cheio: FlowDef = { v: 1, nodes: [gatilho, ...Array.from({ length: MAX_NODES - 1 }, (_, i): FlowNode => ({ id: `e${i}`, type: "tag", add: [], remove: [] }))], edges: [] };
  assert.equal(insertAt(cheio, "gatilho", "next", "mensagem"), cheio);
});

test("depois de um comentário, bloco com botão não entra antes do primeiro direct (nem atrás de Etiqueta ou Se…)", () => {
  const comentario: FlowNode = { id: "gatilho", type: "trigger", on: "comment", keywords: ["quero"], postId: null, publicReply: null, storyReplies: false };
  const se: FlowNode = { id: "se", type: "condition", check: "tag", tag: "vip" };
  const def: FlowDef = {
    v: 1,
    nodes: [comentario, outro, se, fim],
    edges: [lig("gatilho", "next", "outro"), lig("outro", "next", "se"), lig("se", "yes", "fim")],
  };
  assert.deepEqual(["gatilho", "outro", "se", "fim"].map((id) => antesDoPrimeiroDirect(def, id)), [true, true, true, false]);
  assert.equal(antesDoPrimeiroDirect(comMenu(), "gatilho"), false, "gatilho de direct já abre a conversa");
});
