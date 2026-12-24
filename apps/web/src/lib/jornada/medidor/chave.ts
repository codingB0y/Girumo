/**
 * Onde a etiqueta guarda as coisas no navegador: `localStorage`, que é só daquele endereço, e cookie, que vale para
 * todos os endereços da loja e que o servidor lê. Navegador que nega um deles, ou os dois: segue sem lembrar.
 */
import { CHAVE_RE } from "../codigo";
import type { Pacote } from "../pacote";
import { tentar } from "./tentar";

/** 400 dias, o teto dos navegadores: a chave e a resposta do aviso. */
const LONGO_S = 34_560_000;

/** Os nomes que passam aqui são os nossos e os da Meta: nenhum tem sinal de regex. */
export function lerCookie(cookies: string, nome: string): string | null {
  const m = new RegExp(`(?:^|; )${nome}=([^;]*)`).exec(cookies);
  return m && m[1];
}

export type JanelaDoArmario = { localStorage: Storage; document: { cookie: string } };
export type Armario = {
  /** `girumo_<nome>` no `localStorage`. */
  ler(nome: string): string | null;
  gravar(nome: string, valor: string): void;
  /** `_gj<nome>` nos cookies. */
  lerCookie(nome: string): string | null;
  gravarCookie(nome: string, valor: string, segundos: number): void;
};

/** Os hosts de `FIRST_PARTY_HOST_PATTERN` (`custom-domains/host.ts`), que pesaria no pacote (o teste trava os dois iguais). */
const DA_CASA_RE = /^[\d.]+$|(^|\.)((girumo|hubflow)\.com\.br|vercel\.app|localhost)$/;
const DA_GIRUMO_RE = /(^|\.)girumo\.com\.br$/;

/** No host da Girumo, que é o mesmo para todas as lojas, todo nome leva a marca da loja. */
export function sufixoDaLoja(host: string, scriptDaquiMesmo: boolean, loja: string): string {
  return DA_GIRUMO_RE.test(host) || (scriptDaquiMesmo && DA_CASA_RE.test(host)) ? `_${loja}` : "";
}

/** O endereço autorizado mais curto que contém a página: o cookie vale para ele e para os de baixo. Fora do host da Girumo. */
export function dominioDoCookie(host: string, dominios: readonly string[]): string | null {
  return (
    dominios
      .map((d) => d.replace(/^www\./, ""))
      .filter((d) => `.${host}`.endsWith(`.${d}`))
      .sort((a, b) => a.length - b.length)[0] || null
  );
}

export function abrirArmario(w: JanelaDoArmario, sufixo: string, dominio: string | null): Armario {
  const daqui = (nome: string) => tentar(() => lerCookie(w.document.cookie, `_gj${nome}${sufixo}`));
  return {
    ler: (nome) => tentar(() => w.localStorage.getItem(`girumo_${nome}${sufixo}`)),
    gravar(nome, valor) {
      tentar(() => w.localStorage.setItem(`girumo_${nome}${sufixo}`, valor));
    },
    lerCookie: daqui,
    gravarCookie(nome, valor, segundos) {
      tentar(() => {
        const cookie = `_gj${nome}${sufixo}=${valor}; path=/; max-age=${segundos}; samesite=lax; secure`;
        if (dominio) w.document.cookie = `${cookie}; domain=${dominio}`;
        // Domínio recusado (sufixo público), ou um cookie só desta página na frente.
        if (!dominio || daqui(nome) !== valor) w.document.cookie = cookie;
      });
    },
  };
}

/** A chave do visitante. O cookie primeiro: é o que os outros endereços da loja e o servidor leem. */
export function lerChave(a: Armario): string | null {
  return [a.lerCookie(""), a.ler("g")].filter((v) => CHAVE_RE.test(v || ""))[0] || null;
}

export function gravarChave(a: Armario, chave: string): void {
  a.gravar("g", chave);
  // Regravar por script encurtaria para 7 dias, no Safari, o cookie que o servidor pôs.
  if (a.lerCookie("") !== chave) a.gravarCookie("", chave, LONGO_S);
}

const horaDa = (resposta: string): number => parseInt(resposta.split(".")[2] || "0", 36);

/**
 * A resposta do aviso, como fica guardada: `<1|2>.<versão respondida>.<segundos em base 36>` (1 pode, 2 só medir; sem
 * hora vale zero). Entre o cookie e o `localStorage` vale a mais nova; no empate, "só medir".
 */
export function lerResposta(a: Armario): string | null {
  return (
    [a.lerCookie("c"), a.ler("c")]
      .filter((v): v is string => /^[12]\.\d{1,9}(\.[0-9a-z]{1,8})?$/.test(v || ""))
      .sort((x, y) => horaDa(y) - horaDa(x) || Number(y[0]) - Number(x[0]))[0] || null
  );
}

/**
 * A resposta (guardada; ou só "0", ninguém respondeu, ou "2", GPC) como vai no pacote e no contato. Sem hora, "pode" vai
 * com a mais velha que existe: sem `ct` valeria a do pacote, e cada um passaria na frente de um "só medir" com hora.
 */
export function respostaNoPacote(resposta: string): Pick<Pacote, "c" | "cv" | "ct"> {
  const [c, cv] = resposta.split(".").map(Number);
  // Versão zero é loja sem aviso: não há o que dizer.
  return { c: c as Pacote["c"], cv: cv || undefined, ct: horaDa(resposta) || (c === 1 ? 1 : undefined) };
}

export function gravarResposta(a: Armario, resposta: string): void {
  a.gravar("c", resposta);
  a.gravarCookie("c", resposta, LONGO_S);
}

/**
 * Antes de este navegador passar a ser do visitante `g`: o "pode" guardado de outro não vale para ele, que pode ter dito
 * "só medir". Cookie e `localStorage` são conferidos cada um com a chave ao lado, porque o cookie é de todos os
 * endereços da loja. A que vale fica também aqui, para a recusa não acabar junto com o cookie.
 */
export function conferirResposta(a: Armario, g: string): void {
  const pode = (r: string | null): boolean => (r || "")[0] === "1";
  if (lerChave(a) !== g && pode(a.lerCookie("c"))) a.gravarCookie("c", "", LONGO_S);
  if (a.ler("g") !== g && pode(a.ler("c"))) a.gravar("c", "");
  const vale = lerResposta(a);
  if (vale) a.gravar("c", vale);
}
