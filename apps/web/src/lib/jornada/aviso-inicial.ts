/**
 * Com o que a linha de `journey_sites` nasce: o aviso de cookies ligado. Só a linha nova; a que já existe não muda.
 * Sem link, o aviso aparece do mesmo jeito e a tela pede o endereço da política. Puro.
 */

import type { AvisoDaLoja } from "@/lib/stores/jornada-sites";
import { lerMarca } from "@/lib/modelos/marca";

import { lerLinkDaPolitica, TEXTO_PADRAO } from "./aviso";

export const EH_DE_PRIVACIDADE = /privacidade/i;

export function avisoDeLojaNova(link: string | null): AvisoDaLoja {
  // O texto vai gravado: mudar o padrão no código não muda o de quem já tem.
  return { modo: "aviso", versao: 1, texto: TEXTO_PADRAO, link, sem_visita: true, declarado_em: null, declarado_por: null };
}

/** O endereço da política de privacidade dos Dados da loja. `noSite` leva o caminho ("/privacidade") ao endereço da loja. */
export function politicaDaMarca(marca: unknown, noSite: (caminho: string) => string): string | null {
  for (const p of lerMarca(marca).politicas) {
    if (!EH_DE_PRIVACIDADE.test(p.nome)) continue;
    const link = lerLinkDaPolitica(p.url.startsWith("/") ? noSite(p.url) : p.url);
    if (link) return link;
  }
  return null;
}
