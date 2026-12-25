/**
 * Os textos do brinde (F3) que o servidor escreve. `brinde` só existe no contexto quando a Yampi está dando um: sem ele,
 * nada do brinde vai para a página.
 */
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { reais } from "./catalogo/produtos";

/** `R$ 150` sem quebrar no meio. */
export const dinheiroDoBrinde = (v: number): string => reais(v).replace(" ", "\u00a0");

/**
 * O texto da loja, ou o de sempre. Texto que cita um valor que não existe (`{minimo}` sem mínimo) cairia pela metade:
 * vale o de sempre. `semValor` = marcas que este lugar não preenche.
 */
export function textoOuPadrao(escrito: string, padrao: string, semValor: readonly string[] = []): string {
  return escrito && !semValor.some((m) => escrito.includes(`{${m}}`)) ? escrito : padrao;
}

/** `modelo` é texto puro; `trocas` já vêm em HTML. Uma passada só: o nome do brinde não vira marca de novo. */
export function montarFrase(modelo: string, trocas: Readonly<Record<string, string>>): string {
  return escapeHtml(modelo).replace(/\{([a-z]+)\}/g, (tudo, marca: string) => (Object.hasOwn(trocas, marca) ? trocas[marca]! : tudo));
}

export const ICONE_DO_BRINDE =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M4 12v9h16v-9M3 8h18v4H3zM12 8v13M12 8C9.500 8 7 6.800 7 5a2 2 0 0 1 2-2c2 0 3 3 3 5Zm0 0c2.500 0 5-1.200 5-3a2 2 0 0 0-2-2c-2 0-3 3-3 5Z"/></svg>';
