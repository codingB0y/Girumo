import { reachableIds } from "./graph";
import { botaoDoLembrete, buttonIndex, buttonOut, MAX_BUTTONS, MAX_WAIT_MINUTES, type FlowButton, type FlowDef, type FlowEdge, type FlowNode, type MessageNode } from "./types";

/** Os blocos que deixam de ter caminho quando `antes` vira `depois` (vão para "Blocos soltos"): a tela confirma antes. */
export function blocosSoltos(antes: FlowDef, depois: FlowDef): string[] {
  const ficam = reachableIds(depois);
  return [...reachableIds(antes)].filter((id) => !ficam.has(id));
}

/**
 * Pôr, trocar e tirar botões de uma mensagem mantendo as ligações coerentes. A saída `b<i>` é a do botão
 * na posição `i`: tirar um botão renumera as seguintes, e um botão que vira link solta a ligação dele.
 * Com algum botão de ir a mensagem espera o toque (com `other` e `timeout`); só com links, segue direto.
 */
type Mapa = (i: number) => number | null;

const temIr = (buttons: readonly FlowButton[]): boolean => buttons.some((b) => b.action.kind === "goto");

function comBotoes(n: MessageNode, novos: FlowButton[]): MessageNode {
  const base: MessageNode = { ...n, button: novos.length ? null : n.button, buttons: novos };
  // Lista vazia é recusada na publicação: sem botão, a mensagem volta a ser só texto.
  if (!novos.length) delete base.buttons;
  const wait = temIr(novos) ? { minutes: n.wait?.minutes ?? MAX_WAIT_MINUTES } : temIr(n.buttons ?? []) ? null : n.wait;
  // Esperar a resposta e cobrar o clique pedem textos diferentes: ao trocar de papel, o lembrete sai.
  if ((wait === null) !== (n.wait === null)) delete base.reminder;
  return { ...base, wait };
}

function aplicar(def: FlowDef, nodeId: string, novos: (atual: FlowButton[]) => FlowButton[], mapa: Mapa): FlowDef {
  const alvo = def.nodes.find((n) => n.id === nodeId);
  if (!alvo || alvo.type !== "message") return def;
  const atual = alvo.buttons ?? [];
  const lista = novos(atual).slice(0, MAX_BUTTONS);
  const novo = comBotoes(alvo, lista);
  const tinhaIr = temIr(atual);
  const primeiroIr = lista.findIndex((b) => b.action.kind === "goto");
  const nodes = def.nodes.map<FlowNode>((n) => (n.id === nodeId ? novo : n));
  const edges = def.edges.flatMap<FlowEdge>((e) => {
    if (e.from !== nodeId) return [e];
    const i = buttonIndex(e.out);
    if (i !== null) {
      const j = mapa(i);
      return j !== null && lista[j]?.action.kind === "goto" ? [{ ...e, out: buttonOut(j) }] : [];
    }
    if (e.out === "other") return primeiroIr >= 0 ? [e] : [];
    if (e.out === "timeout") return novo.wait ? [e] : [];
    if (e.out === "reminder") return botaoDoLembrete(novo) !== null ? [e] : [];
    // O primeiro botão de ir herda o caminho que a mensagem seguia.
    if ((e.out === "next" || e.out === "replied") && !tinhaIr && primeiroIr >= 0) return [{ ...e, out: buttonOut(primeiroIr) }];
    return [e];
  });
  return { ...def, nodes, edges };
}

const mesmoIndice: Mapa = (i) => i;

export function addButton(def: FlowDef, nodeId: string, botao: FlowButton): FlowDef {
  const alvo = def.nodes.find((n) => n.id === nodeId);
  if (alvo?.type !== "message" || (alvo.buttons?.length ?? 0) >= MAX_BUTTONS) return def;
  return aplicar(def, nodeId, (l) => [...l, botao], mesmoIndice);
}

/** Troca o rótulo ou a ação do botão `index`. Virar link solta a ligação dele. */
export function updateButton(def: FlowDef, nodeId: string, index: number, botao: FlowButton): FlowDef {
  return aplicar(def, nodeId, (l) => (index < l.length ? l.map((b, i) => (i === index ? botao : b)) : l), mesmoIndice);
}

export function removeButton(def: FlowDef, nodeId: string, index: number): FlowDef {
  const alvo = def.nodes.find((n) => n.id === nodeId);
  if (alvo?.type !== "message" || index < 0 || index >= (alvo.buttons?.length ?? 0)) return def;
  return aplicar(def, nodeId, (l) => l.filter((_, i) => i !== index), (i) => (i === index ? null : i > index ? i - 1 : i));
}
