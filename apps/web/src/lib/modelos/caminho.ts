/** O caminho de uma página dentro da loja e o prefixo dele em cada endereço (contrato, "Endereço"). Puro. */
import { getPublicSiteUrl } from "@/lib/brand";

/** O mesmo formato do CHECK de `site_pages.path`. */
const CAMINHO_RE = /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/;
export const CAMINHO_MAX = 120;
/** Pedaço único: slug de produto, de categoria e de loja. */
export const PEDACO_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** O grupo dos produtos sem categoria na Yampi. */
export const SEM_CATEGORIA = "Outros";

/** O pedaço de `/catalogo/<categoria>`. Nomes que dão o mesmo slug são a mesma categoria. */
export function slugDaCategoria(nome: string): string {
  const slug = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  return slug || "categoria";
}

export function caminhoValido(caminho: unknown): caminho is string {
  return typeof caminho === "string" && caminho.length <= CAMINHO_MAX && CAMINHO_RE.test(caminho);
}

/** Por onde a visita chegou. `principal` é o domínio da loja inteira (M14b). */
export type Lugar =
  | { uso: "girumo"; loja: string }
  | { uso: "links"; loja: string }
  | { uso: "principal"; loja: string };

/**
 * O endereço da página neste lugar. Caminho torto vira a página inicial: nunca um link para fora.
 *
 * No domínio de links, `/s` sozinho é o link da campanha de slug "s", que já funciona hoje. Por isso a página inicial
 * de lá aponta para o endereço dela na Girumo.
 */
export function enderecoNoLugar(lugar: Lugar, caminho: string): string {
  const c = caminhoValido(caminho) ? caminho : "/";
  if (lugar.uso === "principal") return c;
  if (lugar.uso === "links" && c !== "/") return `/s${c}`;
  const naGirumo = `/s/${lugar.loja}${c === "/" ? "" : c}`;
  return lugar.uso === "links" ? `${getPublicSiteUrl()}${naGirumo}` : naGirumo;
}
