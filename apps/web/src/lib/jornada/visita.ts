/**
 * Quando nasce uma visita nova. Link de dentro não muda a origem: a mesma regra na etiqueta e no servidor, para a bio, o
 * chat e o menu do site não tomarem o crédito do anúncio que trouxe a pessoa. Puro; a hora vem de quem chama.
 */
import type { EntradaDaVisita } from "./pacote";

const PARADA_MS = 30 * 60_000;

/** FNV-1a de 32 bits, em 8 caracteres. Não é segredo: só precisa mudar quando a campanha muda. */
function resumo(texto: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    h = Math.imul(h ^ (c & 0xff), 0x01000193);
    h = Math.imul(h ^ (c >> 8), 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * O que a **URL** diz da campanha num resumo de 8 caracteres; "" quando não há nada. `fbp` e `fbc` ficam de fora: são
 * cookies de meses e abririam visita à toa.
 */
export function marcaDaCampanha(e: Pick<EntradaDaVisita, "u" | "a" | "x">): string {
  const u = e.u ?? {};
  const x = e.x ?? {};
  const campos = [u.s, u.m, u.c, u.t, u.n, e.a, x.fbclid, x.gclid, x.gbraid, x.wbraid, x.ttclid];
  let junto = "";
  campos.forEach((campo, i) => {
    const valor = typeof campo === "string" ? campo.trim() : "";
    if (valor) junto += `${i}=${valor.length}:${valor};`;
  });
  return junto ? resumo(junto) : "";
}

/** `marca` é a da campanha que abriu a visita; `ultima`, a hora do último evento, em ms. */
export type VisitaGuardada = { chave: string; marca: string; ultima: number };
export type Chegada = {
  referrer: string | null;
  marca: string;
  /** A URL traz `fbclid`, `gclid`, `gbraid`, `wbraid` ou `ttclid`. */
  cliqueDeAnuncio: boolean;
  /** Veio `?gv=` válido. */
  gv: boolean;
  /** A etiqueta viu um toque em link da própria loja há menos de 2 minutos. */
  toqueDeDentro: boolean;
};

/** Host de uma URL http(s) ou de um host sozinho, sem `www.`: autorizar um vale para o par, como no chat do site. */
function hostDe(endereco: string): string | null {
  try {
    const u = new URL(endereco.includes("://") ? endereco : `https://${endereco}`);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.hostname.toLowerCase().replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/**
 * `gv` válido; ou referrer de host da loja (`dominios` + `checkout`, comparação exata); ou sem referrer, sem clique de
 * anúncio e com `toqueDeDentro`.
 */
export function chegouDeDentro(c: Chegada, hostsDaLoja: readonly string[]): boolean {
  if (c.gv) return true;
  if (!c.referrer) return !c.cliqueDeAnuncio && c.toqueDeDentro;
  const host = hostDe(c.referrer);
  return host !== null && hostsDaLoja.some((h) => hostDe(h) === host);
}

/**
 * Sem visita guardada; ou 30 minutos parada; ou chegada **de fora** com marca diferente de "" e da guardada. Com `gv`
 * válido nunca abre: a visita é a dele.
 */
export function abreVisita(
  guardada: VisitaGuardada | null,
  c: Chegada,
  hostsDaLoja: readonly string[],
  agora: number,
): boolean {
  if (c.gv) return false;
  // Negado de propósito: `ultima` estragada (NaN) também abre. O módulo cobre o relógio do aparelho que voltou no tempo.
  if (!guardada || !(Math.abs(agora - guardada.ultima) < PARADA_MS)) return true;
  return c.marca !== "" && c.marca !== guardada.marca && !chegouDeDentro(c, hostsDaLoja);
}
