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
import { textoLimpo } from "./links";
import { tentar } from "./tentar";

/** 30 minutos. */
const PARADA_S = 1800;
/** 2 minutos. */
const TOQUE_MS = 120_000;
const CLIQUES = ["fbclid", "gclid", "gbraid", "wbraid", "ttclid"] as const;
const UTMS = { m: "medium", c: "campaign", t: "term", n: "content", i: "id" };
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

  /** Só o que tem valor, e nada se nenhum tem. */
  const comValor = <K extends string>(nomes: readonly K[], max: number, ler: (nome: K) => string | null) => {
    const o: Partial<Record<K, string>> = {};
    nomes.forEach((nome) => {
      const v = textoLimpo(ler(nome) || "", max);
      if (v) o[nome] = v;
    });
    return Object.keys(o).length ? o : null;
  };
  const u = comValor(["s", "m", "c", "t", "n", "i"], UTM_MAX, (k) => (k === "s" ? fonteDaBusca(busca, UTM_MAX) : busca.get(`utm_${UTMS[k]}`)));
  const x = comValor(CLIQUES, CLIQUE_MAX, (k) => busca.get(k));
  const anuncio = busca.get("ad_id") || "";
  if (u) e.u = u;
  if (/^\d{1,25}$/.test(anuncio)) e.a = anuncio;
  if (x) e.x = x;
  return e;
}

/** O `girumo_v` como está, sem conferir de quem é. */
function lerBruto(a: Armario): Guardada | null {
  const v = tentar(() => JSON.parse(a.ler("v") || "null") as Guardada | null);
  // `ultima` estragada conta como visita vencida (`abreVisita`).
  return v && CHAVE_RE.test(v.chave) ? v : null;
}

/** A visita deste visitante. O cookie vence sozinho em 30 minutos: se está lá, a visita está viva. */
export function lerVisita(a: Armario, g: string, agora: number): Guardada | null {
  const bruta = lerBruto(a);
  const local = bruta && bruta.g === g ? bruta : null;
  const [chave, marca] = (a.lerCookie("v") || "").split(".");
  if (!CHAVE_RE.test(chave)) return local;
  return local && local.chave === chave ? Object.assign(local, { ultima: agora }) : { g, chave, marca: marca || "", ultima: agora };
}

export function gravarVisita(a: Armario, v: Guardada): void {
  a.gravar("v", JSON.stringify(v));
  a.gravarCookie("v", `${v.chave}.${v.marca}`, PARADA_S);
}

/** A que nasce sem ninguém ter chegado de fora: página parada há 30 minutos. */
export function novaDireta(g: string, chave: string, href: string, w: Superficie, agora: number): Guardada {
  return { g, chave, marca: "", ultima: agora, o: entradaDaUrl(href.split(/[?#]/)[0], "", w) || undefined };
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
  const { armario, agora, gv, hosts } = p;
  const g = gv ? gv.visitante : p.g;
  // Só não é http(s) onde a etiqueta nem começa.
  const cheia = entradaDaUrl(p.href, p.referrer, p.superficie) as EntradaDaVisita;
  // Sem UTM nem referrer: serve à visita que continua (só para levar os cookies da Meta) e à que nasce direto.
  const direta = novaDireta(g, "", p.href, p.superficie, agora);
  const toque = agora - ((lerBruto(armario) || direta).t || 0);
  const chegada = {
    referrer: p.referrer,
    marca: marcaDaCampanha(cheia),
    cliqueDeAnuncio: !!cheia.x,
    gv: !!gv,
    toqueDeDentro: toque >= 0 && toque < TOQUE_MS,
  };
  const deDentro = chegouDeDentro(chegada, hosts);
  // Recarregar não é clique novo: sem marca, só os 30 minutos contam.
  const marca = chegada.marca;
  if (p.recarga) chegada.marca = "";

  let continua = lerVisita(armario, g, agora);
  if (gv) {
    if (!continua || continua.chave !== gv.visita) continua = { g, chave: gv.visita, marca: "", ultima: agora };
  } else if (abreVisita(continua, chegada, hosts, agora)) continua = null;
  if (continua) return Object.assign(continua.o ? {} : { o: direta.o, m: "" }, continua, { ultima: agora });

  direta.chave = p.nova();
  return deDentro ? direta : Object.assign(direta, { marca, o: cheia });
}
