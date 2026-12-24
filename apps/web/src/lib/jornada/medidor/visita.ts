/**
 * A visita no navegador: a que está guardada, a que continua e a que nasce. Quem decide é `abreVisita`, a mesma regra do
 * servidor; aqui mora só o que é da página (URL, referrer, recarga) e o formato do que fica guardado.
 */
import { fonteDaBusca } from "../../origem/fonte";
import { caminhoLimpo } from "../caminho";
import { CHAVE_RE } from "../codigo";
import type { EntradaDaVisita } from "../pacote";
import type { Superficie } from "../tipos";
import { abreVisita, chegouDeDentro, marcaDaCampanha, type VisitaGuardada } from "../visita";
import type { Armario } from "./chave";
import { json } from "./fila";
import { textoLimpo } from "./links";

const PARADA_S = 30 * 60;
const TOQUE_MS = 2 * 60_000;
const CLIQUES = ["fbclid", "gclid", "gbraid", "wbraid", "ttclid"] as const;
const UTMS = [["m", "medium"], ["c", "campaign"], ["t", "term"], ["n", "content"]] as const;
/** Os tetos de `pacote.ts`. */
const UTM_MAX = 200;
const CLIQUE_MAX = 300;

/** O que fica em `girumo_v`: a `VisitaGuardada` e o que a etiqueta precisa na página seguinte. */
export type Guardada = VisitaGuardada & {
  /** De quem é: chave de visitante diferente, visita que não vale. */
  g: string;
  /** Por onde entrou. */
  o?: EntradaDaVisita;
  /** Os cookies da Meta que já foram com a entrada ("" = nenhum); ausente, a entrada ainda não foi. */
  m?: string;
  /** Último toque em link da própria loja, em ms. */
  t?: number;
};

/** O que a URL e o referrer dizem. `null` fora de http(s). */
export function entradaDaUrl(href: string, referrer: string, w: Superficie): EntradaDaVisita | null {
  const aqui = caminhoLimpo(href);
  if (!aqui) return null;
  const busca = new URL(href).searchParams;
  const e: EntradaDaVisita = { w, h: aqui.host, p: aqui.caminho };
  const de = caminhoLimpo(referrer);
  if (de) e.r = de.host;

  const u: NonNullable<EntradaDaVisita["u"]> = {};
  const fonte = textoLimpo(fonteDaBusca(busca, UTM_MAX) || "", UTM_MAX);
  if (fonte) u.s = fonte;
  UTMS.forEach(([letra, nome]) => {
    const v = textoLimpo(busca.get(`utm_${nome}`) || "", UTM_MAX);
    if (v) u[letra] = v;
  });
  if (Object.keys(u).length) e.u = u;

  const anuncio = busca.get("ad_id") || "";
  if (/^\d{1,25}$/.test(anuncio)) e.a = anuncio;

  const x: NonNullable<EntradaDaVisita["x"]> = {};
  CLIQUES.forEach((nome) => {
    const v = textoLimpo(busca.get(nome) || "", CLIQUE_MAX);
    if (v) x[nome] = v;
  });
  if (Object.keys(x).length) e.x = x;
  return e;
}

/** O `girumo_v` como está, sem conferir de quem é. */
function lerBruto(a: Armario): Guardada | null {
  try {
    const v = JSON.parse(a.ler("v") || "null") as Guardada | null;
    return v && typeof v.chave === "string" && CHAVE_RE.test(v.chave) && typeof v.marca === "string" && typeof v.ultima === "number"
      ? v
      : null;
  } catch {
    return null;
  }
}

/** A visita deste visitante. O cookie vence sozinho em 30 minutos: se está lá, a visita está viva. */
export function lerVisita(a: Armario, g: string, agora: number): Guardada | null {
  const bruta = lerBruto(a);
  const local = bruta && bruta.g === g ? bruta : null;
  const [chave, marca] = (a.lerCookie("v") || "").split(".");
  if (!CHAVE_RE.test(chave)) return local;
  return local && local.chave === chave ? { ...local, ultima: agora } : { g, chave, marca: marca || "", ultima: agora };
}

export function gravarVisita(a: Armario, v: Guardada): void {
  a.gravar("v", json(v));
  a.gravarCookie("v", `${v.chave}.${v.marca}`, PARADA_S);
}

/** A que nasce sem ninguém ter chegado de fora: página parada há 30 minutos. */
export function novaDireta(g: string, chave: string, href: string, w: Superficie, agora: number): Guardada {
  const aqui = caminhoLimpo(href);
  return { g, chave, marca: "", ultima: agora, o: aqui ? { w, h: aqui.host, p: aqui.caminho } : undefined };
}

export type NaChegada = {
  armario: Armario;
  href: string;
  referrer: string;
  superficie: Superficie;
  /** Recarregou ou voltou no histórico: ninguém chegou de lugar nenhum. */
  recarga: boolean;
  /** `dominios` + `checkout`. */
  hosts: readonly string[];
  /** O `?gv=` já conferido. */
  gv: { visitante: string; visita: string } | null;
  g: string;
  agora: number;
  nova: () => string;
};

/** A visita desta página: a que continua ou a que abre. */
export function chegar(p: NaChegada): Guardada {
  const { armario: a, agora } = p;
  const cheia = entradaDaUrl(p.href, p.referrer, p.superficie);
  const bruta = lerBruto(a);
  const toque = bruta && typeof bruta.t === "number" ? agora - bruta.t : -1;
  const chegada = {
    referrer: p.referrer || null,
    marca: cheia ? marcaDaCampanha(cheia) : "",
    cliqueDeAnuncio: !!(cheia && cheia.x),
    gv: !!p.gv,
    toqueDeDentro: toque >= 0 && toque < TOQUE_MS,
  };
  // Sem UTM nem referrer: serve à visita que continua (só para levar os cookies da Meta) e à que nasce direto.
  const direta = novaDireta(p.g, "", p.href, p.superficie, agora);
  if (p.gv) {
    const mesma = lerVisita(a, p.gv.visitante, agora);
    if (mesma && mesma.chave === p.gv.visita) return { ...mesma, ultima: agora };
    return { ...direta, g: p.gv.visitante, chave: p.gv.visita, m: "" };
  }
  const guardada = lerVisita(a, p.g, agora);
  const abre = abreVisita(guardada, p.recarga ? { ...chegada, toqueDeDentro: true } : chegada, p.hosts, agora);
  if (guardada && !abre) return guardada.o ? { ...guardada, ultima: agora } : { ...guardada, ultima: agora, o: direta.o, m: "" };
  if (chegouDeDentro(chegada, p.hosts) || !cheia) return { ...direta, chave: p.nova() };
  return { ...direta, chave: p.nova(), marca: chegada.marca, o: cheia };
}
