import { freshId } from "./edit";
import { nodeById, reachableIds, targetOf } from "./graph";
import { MAIN_OUTS, MAX_NODES, MAX_WAIT_MINUTES, outsOf, type FlowButton, type FlowDef, type FlowEdge, type FlowNode, type FlowOut } from "./types";

/**
 * Operações de edição dos blocos livres (Mensagem, botões, links, Pergunta, Etiqueta, Se…): inserir em
 * qualquer saída, apagar religando, ligar cada saída a um bloco. Puras, como o resto desta pasta.
 */
export type NovoBloco = "mensagem" | "botoes" | "grupo" | "whatsapp" | "site" | "pergunta" | "etiqueta" | "se" | "loja" | "midia";

/** Os blocos que levam botão: o primeiro direct depois de um comentário não pode ser um deles. */
export const BLOCOS_COM_BOTAO: readonly NovoBloco[] = ["botoes", "grupo", "whatsapp", "site"];

const mainOut = (node: FlowNode): FlowOut | null => {
  const outs = outsOf(node);
  return MAIN_OUTS.find((o) => outs.includes(o)) ?? null;
};

const comLink = (id: string, botao: FlowButton): FlowNode => ({ id, type: "message", text: "", button: null, wait: null, buttons: [botao] });

function novoNo(kind: NovoBloco, id: string): FlowNode {
  if (kind === "mensagem") return { id, type: "message", text: "", button: null, wait: null };
  if (kind === "botoes") return { id, type: "message", text: "", button: null, wait: { minutes: MAX_WAIT_MINUTES }, buttons: [{ label: "", action: { kind: "goto" } }] };
  if (kind === "grupo") return comLink(id, { label: "Entrar no grupo", action: { kind: "group", campaignSlug: null } });
  if (kind === "whatsapp") return comLink(id, { label: "Falar com vendedora", action: { kind: "whatsapp", phone: "", text: "Oi! Vim pelo Instagram." } });
  if (kind === "site") return comLink(id, { label: "Ver catálogo", action: { kind: "url", url: "" } });
  if (kind === "etiqueta") return { id, type: "tag", add: [], remove: [] };
  if (kind === "loja") return { id, type: "handoff", text: null };
  if (kind === "midia") return { id, type: "media", mediaId: null, kind: null, name: "" };
  if (kind === "se") return { id, type: "condition", check: "field", field: "", values: [""] };
  return { id, type: "message", text: "", button: null, wait: { minutes: MAX_WAIT_MINUTES }, choices: ["Sim", "Não"], saveTo: null };
}

const silencioso = (n: FlowNode): boolean => n.type === "tag" || (n.type === "condition" && (n.check === "field" || n.check === "tag"));

/**
 * Um bloco posto depois de `fromId` seria o primeiro direct de quem comentou? Vale para o próprio gatilho de
 * comentário e para os blocos que não mandam nada (Etiqueta, Se…) a que se chega só por eles.
 */
export function antesDoPrimeiroDirect(def: FlowDef, fromId: string): boolean {
  const gatilho = def.nodes.find((n) => n.type === "trigger");
  if (!gatilho || gatilho.type !== "trigger" || gatilho.on !== "comment") return false;
  const vistos = new Set([gatilho.id]);
  const fila = [gatilho.id];
  for (let id = fila.shift(); id !== undefined; id = fila.shift()) {
    for (const e of def.edges) {
      const n = e.from === id && !vistos.has(e.to) ? nodeById(def, e.to) : undefined;
      if (!n || !silencioso(n)) continue;
      vistos.add(n.id);
      fila.push(n.id);
    }
  }
  return vistos.has(fromId);
}

/** Põe um bloco novo na saída principal de `afterId`; o que vinha depois passa a vir depois dele. */
export function insertAfter(def: FlowDef, afterId: string, kind: NovoBloco): FlowDef {
  const alvo = nodeById(def, afterId);
  const saida = alvo ? mainOut(alvo) : null;
  return saida ? insertAt(def, afterId, saida, kind) : def;
}

/**
 * Põe um bloco novo na saída `saida` de `afterId` (um botão, uma escolha, um caminho do Se… ou o Segue).
 * Se a saída já levava a algum bloco, ele passa a vir depois da saída principal do bloco novo.
 */
export function insertAt(def: FlowDef, afterId: string, saida: FlowOut, kind: NovoBloco): FlowDef {
  const alvo = nodeById(def, afterId);
  // Acima do limite a publicação e o rascunho recusam o fluxo inteiro.
  if (!alvo || !outsOf(alvo).includes(saida) || def.nodes.length >= MAX_NODES) return def;
  const seguinte = targetOf(def, afterId, saida);
  // Passar pra loja é fim de caminho: com algo depois, esse resto ficaria solto.
  if (kind === "loja" && seguinte) return def;
  const novo = novoNo(kind, freshId(def, kind === "se" ? "se" : kind));
  const saidaNova = mainOut(novo);
  const nodes = [...def.nodes];
  nodes.splice(nodes.findIndex((n) => n.id === afterId) + 1, 0, novo);
  const edges: FlowEdge[] = [
    ...def.edges.filter((e) => !(e.from === afterId && e.out === saida)),
    { from: afterId, out: saida, to: novo.id },
    ...(seguinte && saidaNova ? [{ from: novo.id, out: saidaNova, to: seguinte }] : []),
  ];
  return { ...def, nodes, edges };
}

/**
 * Apaga o bloco; quem chegava nele passa a chegar no que vinha depois da saída principal. O gatilho fica.
 * `loose`: os blocos que deixam de ter caminho até eles (vão para "Blocos soltos"); a tela confirma antes.
 */
export function planRemoveBlock(def: FlowDef, id: string): { def: FlowDef; loose: string[] } {
  const alvo = nodeById(def, id);
  if (!alvo || alvo.type === "trigger") return { def, loose: [] };
  const saida = mainOut(alvo);
  const seguinte = saida ? targetOf(def, id, saida) : null;
  const edges = def.edges.flatMap<FlowEdge>((e) => {
    if (e.from === id) return [];
    if (e.to !== id) return [e];
    return seguinte && seguinte !== id && seguinte !== e.from ? [{ ...e, to: seguinte }] : [];
  });
  const depois: FlowDef = { ...def, nodes: def.nodes.filter((n) => n.id !== id), edges };
  const antes = reachableIds(def);
  const ficam = reachableIds(depois);
  return { def: depois, loose: [...antes].filter((x) => x !== id && !ficam.has(x)) };
}

export const removeBlock = (def: FlowDef, id: string): FlowDef => planRemoveBlock(def, id).def;

/** Liga a saída `out` de `from` ao bloco `to`; `null` desliga (o fluxo para ali). */
export function linkOut(def: FlowDef, from: string, out: FlowOut, to: string | null): FlowDef {
  const origem = nodeById(def, from);
  if (!origem || !outsOf(origem).includes(out)) return def;
  if (to !== null && (to === from || !nodeById(def, to))) return def;
  const edges = def.edges.filter((e) => !(e.from === from && e.out === out));
  return { ...def, edges: to ? [...edges, { from, out, to }] : edges };
}

const CAMPO_PARA_SIM_NAO: Partial<Record<FlowOut, FlowOut>> = { v0: "yes", other: "no" };
const SIM_NAO_PARA_CAMPO: Partial<Record<FlowOut, FlowOut>> = { yes: "v0", no: "other" };

export type Conferencia = "field" | "tag" | "follows";
const semConfigurar = (id: string, check: Conferencia): FlowNode => {
  if (check === "field") return { id, type: "condition", check, field: "", values: [""] };
  return check === "tag" ? { id, type: "condition", check, tag: "" } : { id, type: "condition", check };
};

/**
 * Troca o que o Se… confere. Campo → sim/não (etiqueta, segue a loja): `v0` vira `yes` e `other` vira `no`; sim/não →
 * campo, o inverso; entre dois de sim/não as ligações ficam.
 * `lost`: as saídas ligadas que não têm par (`v1`…) e por isso perdem a ligação; a tela confirma antes.
 */
export function planConditionCheck(def: FlowDef, id: string, check: Conferencia): { def: FlowDef; lost: FlowOut[] } {
  const alvo = nodeById(def, id);
  if (!alvo || alvo.type !== "condition" || alvo.check === check) return { def, lost: [] };
  const nodes = def.nodes.map<FlowNode>((n) => (n.id === id ? semConfigurar(id, check) : n));
  if (alvo.check !== "field" && check !== "field") return { def: { ...def, nodes }, lost: [] };
  const mapa = check === "field" ? SIM_NAO_PARA_CAMPO : CAMPO_PARA_SIM_NAO;
  const lost: FlowOut[] = [];
  const edges = def.edges.flatMap<FlowEdge>((e) => {
    if (e.from !== id) return [e];
    const nova = mapa[e.out];
    if (nova) return [{ ...e, out: nova }];
    lost.push(e.out);
    return [];
  });
  return { def: { ...def, nodes, edges }, lost };
}

export const setConditionCheck = (def: FlowDef, id: string, check: Conferencia): FlowDef => planConditionCheck(def, id, check).def;

/** Os campos da ficha que o próprio fluxo já usa (Pergunta guarda, Se… confere): sugestão ao digitar. */
export function fieldKeysIn(def: FlowDef): string[] {
  const chaves = new Set<string>();
  for (const n of def.nodes) {
    if (n.type === "message" && n.saveTo) chaves.add(n.saveTo);
    if (n.type === "condition" && n.check === "field" && n.field) chaves.add(n.field);
  }
  return [...chaves].sort();
}
