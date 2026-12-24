/**
 * O aviso de cookies da loja: o que o servidor e o navegador precisam saber igual. Puro e pequeno, vai na etiqueta.
 */

import { podeSair } from "./conversoes/decidir";

export const TEXTO_PADRAO =
  "Esta loja anota as páginas que você abre e os botões que toca neste aparelho e, se você deixar seu contato ou comprar, liga isso a você. Podemos usar também para anúncios na Meta e no Google?";
export const TEXTO_MAX = 400;
export const LINK_MAX = 300;

/** Só `https:` sem usuário nem senha; qualquer outra coisa é `null`. */
export function lerLinkDaPolitica(bruto: unknown): string | null {
  if (typeof bruto !== "string") return null;
  try {
    const url = new URL(bruto);
    return url.protocol === "https:" && !url.username && !url.password && url.href.length <= LINK_MAX ? url.href : null;
  } catch {
    return null;
  }
}

/** `<1|2>.<versão>.<segundos em base 36>`, a hora opcional. Um "pode" a um texto antigo não vale. */
export function podeAnuncio(resposta: string | null, versao: number): boolean {
  const m = /^1\.(\d{1,9})(\.[0-9a-z]{1,8})?$/.exec(resposta || "");
  const vale = m !== null && Number(m[1]) === versao;
  return podeSair({
    uso: "conversao", aviso: "aviso", resposta: vale ? "pode" : "sem_resposta", visitou: true, semVisita: false, declarado: false, descadastrada: false,
  }).envia;
}
