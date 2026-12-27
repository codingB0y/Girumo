import "server-only";

import { naFrente } from "@/lib/custom-domains/frente";
import { registrarPaginasDoModelo } from "@/lib/stores/jornada-paginas-do-modelo";
import { esquecerJornada } from "@/lib/stores/jornada-sites";
import { listarPaginas } from "@/lib/stores/site-paginas";

import { modeloPronto } from "./registro";

/**
 * O domínio do site acabou de ativar: as páginas no ar entram em `journey_pages` com o endereço novo e o funil do modelo.
 * Funil que a loja corrigiu fica. `frente` = os `frontPaths` do domínio: com o site da loja na frente, só entra o que ele
 * busca. Nunca derruba quem chamou: o domínio já está ativo, e a etiqueta acha a página sozinha.
 */
export async function registrarSiteNoFunil(tenantId: string, host: string, frente: readonly string[] | null): Promise<void> {
  try {
    esquecerJornada(tenantId);
    const porFunil = new Map<Parameters<typeof registrarPaginasDoModelo>[2], { host: string; path: string }[]>();
    for (const p of await listarPaginas(tenantId)) {
      const funil = p.situacao === "no_ar" ? modeloPronto(p.modelo)?.modelo.funil : undefined;
      if (funil && (!frente || naFrente(frente, p.caminho))) porFunil.set(funil, [...(porFunil.get(funil) ?? []), { host, path: p.caminho }]);
    }
    for (const [funil, paginas] of porFunil) await registrarPaginasDoModelo(tenantId, paginas, funil);
  } catch (e) {
    console.error(`[site] funil do domínio ${tenantId}: ${e instanceof Error ? e.message : "erro"}`);
  }
}
