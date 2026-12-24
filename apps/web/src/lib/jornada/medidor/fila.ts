/** Monta os pacotes do coletor (`lib/jornada/pacote.ts`) dentro dos tetos dele. Puro. */
import { ehCelular } from "../../chat/widget/abrir-whatsapp";
import { COOKIE_DO_META_RE, lerCookie } from "../../chat/widget/origem";
import type { EntradaDaVisita, EventoDoPacote, Pacote } from "../pacote";

const BYTES_MAX = 8192;
const EVENTOS_MAX = 20;

/**
 * `JSON.stringify` obedece ao `toJSON` que biblioteca antiga pendura em `Array.prototype`, e aí o pacote sai estragado.
 * Só chave própria entra.
 */
export function json(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(json).join()}]`;
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${json(o[k])}`).join()}}`;
}

/** Bytes em UTF-8. Os textos já vêm sem meio emoji, que faria o `encodeURIComponent` lançar. */
const bytes = (t: string): number => encodeURIComponent(t).replace(/%../g, "x").length;

export type Cabeca = Omit<Pacote, "o" | "e">;

/** Os corpos a mandar, na ordem. A entrada vai no primeiro; se nem com um evento couber, fica de fora. */
export function montarPacotes(cabeca: Cabeca, entrada: EntradaDaVisita | undefined, eventos: readonly EventoDoPacote[]): string[] {
  const saida: string[] = [];
  let o = entrada;
  for (let i = 0; i < eventos.length; ) {
    let quantos = EVENTOS_MAX;
    let corpo = "";
    for (;;) {
      const e = eventos.slice(i, i + quantos);
      quantos = e.length;
      corpo = json({ ...cabeca, o, e });
      if (bytes(corpo) <= BYTES_MAX) break;
      if (quantos > 1) quantos = quantos >> 1;
      else if (o) o = undefined;
      else break;
    }
    saida.push(corpo);
    o = undefined;
    i += quantos;
  }
  return saida;
}

/** A entrada com o `_fbp` e o `_fbc` de agora: o pixel cria os dois depois da etiqueta. `sinal` muda quando eles mudam. */
export function comCookiesDaMeta(o: EntradaDaVisita, cookies: string): { entrada: EntradaDaVisita; sinal: string } {
  const ler = (nome: string): string => {
    const v = lerCookie(cookies, nome);
    return v && COOKIE_DO_META_RE.test(v) ? v : "";
  };
  const fbp = ler("_fbp");
  const fbc = ler("_fbc");
  if (!fbp && !fbc) return { entrada: o, sinal: "" };
  return { entrada: { ...o, x: { ...o.x, ...(fbp && { fbp }), ...(fbc && { fbc }) } }, sinal: `${fbp}|${fbc}` };
}

/** iPad novo se diz Macintosh; o toque é o que o entrega. */
export function aparelho(ua: string, toques: number): Pacote["d"] {
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && toques > 1) || (/Android/.test(ua) && !/Mobile/.test(ua))) return "t";
  return ehCelular(ua) ? "c" : "p";
}
