import { MAX_VIDEOS_SEGUIDOS, type FlowDef, type FlowEdge } from "./types";

/** Os vídeos que são o primeiro a passar do limite em algum caminho. `espera` = a ligação só segue depois de a pessoa agir, e a conta recomeça. */
export function videosAlemDoLimite(def: FlowDef, espera: (e: FlowEdge) => boolean): string[] {
  const chegadas = new Map<string, string[]>();
  for (const e of def.edges) {
    if (espera(e) || e.out === "clicked" || e.out === "not_clicked" || e.out === "timeout") continue;
    chegadas.set(e.to, [...(chegadas.get(e.to) ?? []), e.from]);
  }
  const videos = new Set(def.nodes.filter((n) => n.type === "media" && n.kind === "video").map((n) => n.id));
  const contados = new Map<string, number>();
  /** O maior número de vídeos seguidos num caminho que termina em `id`, contando ele. */
  const contar = (id: string): number => {
    const pronto = contados.get(id);
    if (pronto !== undefined) return pronto;
    contados.set(id, 0); // um ciclo (que a validação já acusa) não pode girar para sempre
    const total = Math.max(0, ...(chegadas.get(id) ?? []).map(contar)) + (videos.has(id) ? 1 : 0);
    contados.set(id, total);
    return total;
  };
  return [...videos].filter((id) => contar(id) === MAX_VIDEOS_SEGUIDOS + 1);
}
