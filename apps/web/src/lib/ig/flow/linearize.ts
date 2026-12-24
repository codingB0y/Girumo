import { nodeById, targetOf, triggerOf } from "./graph";
import { MAIN_OUTS, outsOf, type FlowDef, type FlowNode, type FlowOut } from "./types";

export type Ramo = {
  out: FlowOut;
  /** O bloco em que o desvio chega, com os próprios desvios; `null` = "Parou aqui" ou bloco que já aparece. */
  alvo: Passo | null;
  /** Id de um bloco que já aparece na trilha ou em outro desvio (ciclo, ou dois caminhos no mesmo bloco). */
  volta: string | null;
};

export type Passo = {
  node: FlowNode;
  ramos: Ramo[];
  /** A saída principal e para onde ela vai; `to: null` = fim do fluxo. */
  proximo: { out: FlowOut; to: string | null } | null;
};

function saidaPrincipal(node: FlowNode): FlowOut | null {
  const outs = outsOf(node);
  return MAIN_OUTS.find((out) => outs.includes(out)) ?? null;
}

/**
 * A visão "Passo a passo": a trilha principal segue `next`, `replied`, `yes`,
 * `clicked` (nessa preferência); as outras saídas viram desvios pendurados no
 * passo. Cada bloco aparece uma vez: aberto por caminho, um quiz (3 botões para a
 * mesma próxima pergunta) triplicaria a cada pergunta. O mesmo grafo alimenta o mapa (`layout.ts`).
 */
export function linearize(def: FlowDef): Passo[] {
  const start = triggerOf(def);
  if (!start) return [];
  const principais: FlowNode[] = [];
  const naTrilha = new Set<string>();
  for (let atual: FlowNode | undefined = start; atual && !naTrilha.has(atual.id); ) {
    naTrilha.add(atual.id);
    principais.push(atual);
    const principal = saidaPrincipal(atual);
    const proximoId: string | null = principal ? targetOf(def, atual.id, principal) : null;
    atual = proximoId ? nodeById(def, proximoId) : undefined;
  }
  const jaAparece = new Set(naTrilha);
  return principais.map((node) => {
    const principal = saidaPrincipal(node);
    return {
      node,
      proximo: principal ? { out: principal, to: targetOf(def, node.id, principal) } : null,
      ramos: outsOf(node)
        .filter((out) => out !== principal)
        .map((out) => ramo(def, node.id, out, jaAparece)),
    };
  });
}

/**
 * O desvio em lista reta: enquanto o bloco só segue em frente (`next`), o próximo é irmão, não filho. Sem isso, um
 * catálogo de vídeos num desvio desceria um nível por bloco e os formulários ficariam sem largura.
 */
export function emLinha(passo: Passo): Passo[] {
  const lista: Passo[] = [];
  for (let atual: Passo | null = passo; atual; ) {
    const unico: Ramo | null = atual.ramos.length === 1 && atual.ramos[0].out === "next" ? atual.ramos[0] : null;
    lista.push(unico?.alvo ? { ...atual, ramos: [] } : atual);
    atual = unico?.alvo ?? null;
  }
  return lista;
}

/** `jaAparece` é acumulado de propósito entre todos os desvios da trilha. */
function ramo(def: FlowDef, from: string, out: FlowOut, jaAparece: Set<string>): Ramo {
  const alvoId = targetOf(def, from, out);
  if (!alvoId) return { out, alvo: null, volta: null };
  if (jaAparece.has(alvoId)) return { out, alvo: null, volta: alvoId };
  const node = nodeById(def, alvoId);
  if (!node) return { out, alvo: null, volta: null };
  jaAparece.add(alvoId);
  return {
    out,
    volta: null,
    alvo: { node, proximo: null, ramos: outsOf(node).map((o) => ramo(def, node.id, o, jaAparece)) },
  };
}
