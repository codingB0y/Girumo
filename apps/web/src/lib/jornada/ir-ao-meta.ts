import type { AvisoDaLoja } from "@/lib/stores/jornada-sites";

/**
 * O Purchase do Bling lê o clique e os cookies do cadastro mais novo e os manda ao Meta. Com o aviso ligado, só com o
 * "pode"; sem aviso, sempre, menos para quem disse "só medir", agora ou antes. A mesma regra nas duas portas que gravam o
 * cadastro: o formulário do site e o servidor da loja.
 */
export function podeIrAoMeta(modo: AvisoDaLoja["modo"], r: { soMedir: boolean; pode: boolean }): boolean {
  return !r.soMedir && (modo !== "aviso" || r.pode);
}
