import "server-only";

import { classificarAnexo, type TipoDeAnexo } from "@/lib/ig/conversas/anexo";
import type { FlowDef } from "@/lib/ig/flow/types";
import type { Issue } from "@/lib/ig/flow/validate";
import { midiaParaEnvio } from "@/lib/media-store";

/** O link que a Zernio (ou a prévia do painel) baixa: curto, só para este uso. */
const LINK_SEGUNDOS = 600;

/** O arquivo da loja dentro dos limites do Instagram; de outra loja, apagado ou fora do limite = `null`. */
export async function midiaDoFluxo(tenantId: string, mediaId: string): Promise<{ url: string; tipo: TipoDeAnexo } | null> {
  const midia = await midiaParaEnvio(mediaId, tenantId, LINK_SEGUNDOS);
  if (!midia) return null;
  const anexo = classificarAnexo(midia.mime, midia.size);
  return anexo.ok ? { url: midia.url, tipo: anexo.tipo } : null;
}

/** Na publicação: o id vem do navegador, então cada arquivo é conferido na loja. */
export async function problemasDeMidia(tenantId: string, def: FlowDef): Promise<Issue[]> {
  const conferidos = await Promise.all(def.nodes.map(async (n): Promise<Issue[]> => {
    if (n.type !== "media" || !n.mediaId || (await midiaDoFluxo(tenantId, n.mediaId))) return [];
    return [{ code: "midia_invalida", nodeId: n.id, text: "Este arquivo não serve mais: envie de novo (foto em PNG ou JPEG até 8 MB, vídeo em MP4 até 25 MB)." }];
  }));
  return conferidos.flat();
}
