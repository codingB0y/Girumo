/** Monta os pacotes do coletor (`lib/jornada/pacote.ts`) dentro dos tetos dele. Puro. */
import { COOKIE_DO_META_RE } from "../../chat/widget/origem";
import type { EntradaDaVisita, EventoDoPacote, Pacote } from "../pacote";
import { lerCookie } from "./chave";

const BYTES_MAX = 8192;
const EVENTOS_MAX = 20;

/** Bytes em UTF-8. Os textos já vêm sem meio emoji, que faria o `encodeURIComponent` lançar. */
const bytes = (t: string): number => encodeURIComponent(t).replace(/%../g, "x").length;

export type Cabeca = Omit<Pacote, "o" | "e">;

/** Os corpos a mandar, na ordem. A entrada vai no primeiro; se nem com um evento couber, fica de fora. */
export function montarPacotes(cabeca: Cabeca, o: EntradaDaVisita | undefined, e: readonly EventoDoPacote[]): string[] {
  // Lista por fora do `JSON.stringify`: biblioteca antiga pendura `toJSON` em `Array.prototype`, e o pacote sairia estragado.
  const corpo = `${JSON.stringify(Object.assign({}, cabeca, { o })).slice(0, -1)},"e":[${e.map((x) => JSON.stringify(x)).join()}]}`;
  const cabe = e.length <= EVENTOS_MAX && bytes(corpo) <= BYTES_MAX;
  if (cabe || (e.length < 2 && !o)) return [corpo];
  if (e.length < 2) return montarPacotes(cabeca, undefined, e);
  const quantos = e.length > EVENTOS_MAX ? EVENTOS_MAX : e.length >> 1;
  return montarPacotes(cabeca, o, e.slice(0, quantos)).concat(montarPacotes(cabeca, undefined, e.slice(quantos)));
}

/** A entrada com o `_fbp` e o `_fbc` de agora: o pixel cria os dois depois da etiqueta. `sinal` muda quando eles mudam. */
export function comCookiesDaMeta(o: EntradaDaVisita, cookies: string): { entrada: EntradaDaVisita; sinal: string } {
  const x: NonNullable<EntradaDaVisita["x"]> = Object.assign({}, o.x);
  let sinal = "";
  (["fbp", "fbc"] as const).forEach((nome) => {
    const v = lerCookie(cookies, `_${nome}`);
    if (v && COOKIE_DO_META_RE.test(v)) sinal += x[nome] = v;
  });
  return { entrada: sinal ? Object.assign({}, o, { x }) : o, sinal };
}

/**
 * iPad novo se diz Macintosh; o toque é o que o entrega. O "Mobile" vale em qualquer lugar do texto: o app do Instagram
 * repete "Android" depois dele, e olhar só para a frente fazia do celular um tablet.
 */
export function aparelho(ua: string, toques: number): Pacote["d"] {
  if (/iPad|^(?!.*Mobile).*Android/.test(ua) || (/Macintosh/.test(ua) && toques > 1)) return "t";
  return /Android|iPhone|iPod/.test(ua) ? "c" : "p";
}
