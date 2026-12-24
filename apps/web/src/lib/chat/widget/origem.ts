/**
 * Origem da visita no site do cliente (carregador, PR 6). Puro: quem lê `location`, `document.cookie` e
 * `localStorage` é o `carregador.ts`, que passa os textos para cá.
 *
 * Regra do índice ("Do lado da página do cliente"): a origem fica 90 dias em
 * `localStorage["girumo_chat_origem"]`. URL com `utm_*`, `src`, `source`, `origem`, `fbclid` ou `gclid` regrava
 * tudo (o último link marcado vale; `src`/`source`/`origem` entram como `utm.source`); a mesma URL de novo
 * (recarga) não regrava, para o carimbo do `fbc` continuar sendo o do clique.
 * Visita sem parâmetro: se o guardado é marcado (qualquer `utm.*`, `fbclid` ou `gclid`), mantém por 90 dias e
 * não grava (o carimbo `em` do `fbc` não muda). Se o guardado é só orgânico (sem marca), um referrer de outro
 * site, diferente do guardado, regrava como visita orgânica nova; navegação interna (mesmo host ou
 * subdomínio) e visita sem referrer mantêm. Sem nada guardado (ou vencido), guarda a página de entrada e o
 * referrer.
 */
import type { OrigemDaVisita } from "../tipos";
import { fonteDaBusca } from "../../origem/fonte";
import { LIMITES_DA_MENSAGEM, origemLimpa } from "./mensagens";

export const CHAVE_DA_ORIGEM = "girumo_chat_origem";
/**
 * Na página pronta, hospedada pela Girumo, o `localStorage` e os cookies são de todas as lojas: a origem é guardada por
 * chat, e o `_fbc` (o clique de um anúncio, talvez de outra loja) não vale. No site da loja nada muda.
 */
export function chaveDaOrigem(chat: string, naGirumo: boolean): string {
  return naGirumo ? `${CHAVE_DA_ORIGEM}_${chat}` : CHAVE_DA_ORIGEM;
}

export function cookiesDaVisita(cookies: string, naGirumo: boolean): string {
  return naGirumo ? cookies.split(";").filter((c) => c.split("=")[0].trim() !== "_fbc").join(";") : cookies;
}

/** 90 dias. Número pronto: conta feita aqui iria, sem uso, para o pacote da etiqueta. */
export const VALIDADE_DA_ORIGEM_MS = 7_776_000_000;

/** O `COOKIE_DO_META` de `lib/integracoes/cadastro-do-site.ts`: só sai `fbc`/`fbp` que o servidor aceitaria. */
export const COOKIE_DO_META_RE = /^fb\.\d\.\d+\.[A-Za-z0-9_.-]{1,200}$/;

type Utm = OrigemDaVisita["utm"];

/** O que fica no `localStorage` do site do cliente. `em` (ms) também é o carimbo do `fbc` montado. */
export type OrigemGuardada = {
  v: 1;
  em: number;
  entrada: string | null;
  referrer: string | null;
  utm: Utm;
  fbclid: string | null;
  gclid: string | null;
};

const L = LIMITES_DA_MENSAGEM;

function parametro(busca: URLSearchParams, nome: string, max: number): string | null {
  const v = busca.get(nome);
  return v ? v.slice(0, max) : null;
}

/** Os parâmetros de anúncio da URL, ou `null` quando ela não tem nenhum. */
export function anuncioDaUrl(href: string): { utm: Utm; fbclid: string | null; gclid: string | null } | null {
  let busca: URLSearchParams;
  try {
    busca = new URL(href).searchParams;
  } catch {
    return null;
  }
  const utm: Utm = {
    source: fonteDaBusca(busca, L.utm),
    medium: parametro(busca, "utm_medium", L.utm),
    campaign: parametro(busca, "utm_campaign", L.utm),
    content: parametro(busca, "utm_content", L.utm),
    term: parametro(busca, "utm_term", L.utm),
  };
  const fbclid = parametro(busca, "fbclid", L.clique);
  const gclid = parametro(busca, "gclid", L.clique);
  const tem = fbclid || gclid || utm.source || utm.medium || utm.campaign || utm.content || utm.term;
  return tem ? { utm, fbclid, gclid } : null;
}

/** O texto do `localStorage`, conferido. Torto, de outra versão ou vencido → `null`. */
export function lerGuardada(bruto: string | null, agora: number): OrigemGuardada | null {
  if (!bruto) return null;
  let dado: unknown;
  try {
    dado = JSON.parse(bruto);
  } catch {
    return null;
  }
  if (!dado || typeof dado !== "object") return null;
  const g = dado as { v?: unknown; em?: unknown };
  if (g.v !== 1 || typeof g.em !== "number" || !isFinite(g.em)) return null;
  if (g.em > agora || agora - g.em >= VALIDADE_DA_ORIGEM_MS) return null;
  const o = origemLimpa(dado);
  return { v: 1, em: g.em, entrada: o.entrada, referrer: o.referrer, utm: o.utm, fbclid: o.fbclid, gclid: o.gclid };
}

function mesmoAnuncio(a: { utm: Utm; fbclid: string | null; gclid: string | null }, g: OrigemGuardada): boolean {
  return JSON.stringify([a.utm, a.fbclid, a.gclid]) === JSON.stringify([g.utm, g.fbclid, g.gclid]);
}

/**
 * Só origem e caminho: query e fragmento podem levar dado da pessoa (token de login, e-mail de campanha) e
 * a origem do anúncio já viaja nos campos próprios. É o mesmo corte que o servidor faz antes de gravar.
 */
function semQuery(v: string | null): string | null {
  try {
    const u = v ? new URL(v) : null;
    return u && u.origin !== "null" ? (u.origin + u.pathname).slice(0, L.url) : null;
  } catch {
    return null;
  }
}

/** O referrer é de outro site? Mesmo host, ou subdomínio um do outro (sem `www.`), é navegação interna. */
export function referrerDeFora(referrer: string, href: string): boolean {
  try {
    const r = new URL(referrer);
    if (r.protocol !== "http:" && r.protocol !== "https:") return false;
    const a = r.hostname.toLowerCase().replace(/^www\./, "");
    const b = new URL(href).hostname.toLowerCase().replace(/^www\./, "");
    if (!a || !b || a === b) return false;
    const fim = (x: string, y: string) => x.length > y.length && x.slice(x.length - y.length - 1) === "." + y;
    return !(fim(a, b) || fim(b, a));
  } catch {
    return false;
  }
}

function marcada(g: OrigemGuardada): boolean {
  const u = g.utm;
  return !!(g.fbclid || g.gclid || u.source || u.medium || u.campaign || u.content || u.term);
}

/** O que vale nesta visita e se é preciso gravar. */
export function proximaOrigem(
  guardada: OrigemGuardada | null,
  visita: { href: string; referrer: string; agora: number },
): { origem: OrigemGuardada; gravar: boolean } {
  const anuncio = anuncioDaUrl(visita.href);
  if (guardada && anuncio && mesmoAnuncio(anuncio, guardada)) return { origem: guardada, gravar: false };
  if (guardada && !anuncio) {
    const de = semQuery(visita.referrer);
    const organicaNova = !marcada(guardada) && referrerDeFora(visita.referrer, visita.href) && de !== guardada.referrer;
    if (!organicaNova) return { origem: guardada, gravar: false };
  }
  const nova: OrigemGuardada = {
    v: 1,
    em: visita.agora,
    entrada: semQuery(visita.href),
    referrer: semQuery(visita.referrer),
    utm: anuncio ? anuncio.utm : { source: null, medium: null, campaign: null, content: null, term: null },
    fbclid: anuncio ? anuncio.fbclid : null,
    gclid: anuncio ? anuncio.gclid : null,
  };
  return { origem: nova, gravar: true };
}

/** Um cookie de `document.cookie`, ou `null`. */
export function lerCookie(cookies: string, nome: string): string | null {
  const partes = cookies.split(";");
  for (let i = 0; i < partes.length; i++) {
    const parte = partes[i];
    const igual = parte.indexOf("=");
    if (igual < 0 || parte.slice(0, igual).trim() !== nome) continue;
    const valor = parte.slice(igual + 1).trim();
    try {
      return decodeURIComponent(valor);
    } catch {
      return valor;
    }
  }
  return null;
}

function doMeta(v: string | null): string | null {
  return v && COOKIE_DO_META_RE.test(v) ? v : null;
}

/**
 * A origem que vai no `ola`. `fbc`: o cookie `_fbc` do pixel da loja; sem ele e com `fbclid`, montado como o
 * pixel montaria (`fb.1.<ms do clique>.<fbclid>`). `fbc`/`fbp` fora do formato do Meta saem `null`.
 */
export function origemDaVisita(g: OrigemGuardada, agora: { pagina: string; cookies: string }): OrigemDaVisita {
  const montado = g.fbclid ? `fb.1.${g.em}.${g.fbclid}` : null;
  return origemLimpa({
    pagina: semQuery(agora.pagina),
    entrada: semQuery(g.entrada),
    referrer: semQuery(g.referrer),
    utm: g.utm,
    fbclid: g.fbclid,
    gclid: g.gclid,
    fbc: doMeta(lerCookie(agora.cookies, "_fbc")) || doMeta(montado),
    fbp: doMeta(lerCookie(agora.cookies, "_fbp")),
  });
}

/** Página do chat aberta direto (sem carregador): a origem sai da própria URL. Sem `fbc`/`fbp`: não há pixel da loja nesta origem. */
export function origemDaAberturaDireta(href: string, referrer: string): OrigemDaVisita {
  const a = anuncioDaUrl(href);
  return origemLimpa({
    pagina: semQuery(href),
    entrada: semQuery(href),
    referrer: semQuery(referrer),
    utm: a ? a.utm : undefined,
    fbclid: a ? a.fbclid : null,
    gclid: a ? a.gclid : null,
  });
}
