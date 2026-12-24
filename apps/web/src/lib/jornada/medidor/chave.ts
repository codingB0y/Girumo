/**
 * Onde a etiqueta guarda as coisas no navegador: `localStorage`, que é só daquele endereço, e cookie, que vale para
 * todos os endereços da loja e que o servidor lê. Navegador que nega um deles, ou os dois: segue sem lembrar.
 */
import { lerCookie } from "../../chat/widget/origem";
import { isFirstPartyHost } from "../../custom-domains/host";
import { CHAVE_RE } from "../codigo";

const CHAVE_DIAS = 400;
/** A resposta do aviso dura o mesmo que a chave. */
const LONGO_S = CHAVE_DIAS * 24 * 3600;

export type JanelaDoArmario = { localStorage: Storage; document: { cookie: string } };
export type Armario = {
  /** `girumo_<nome>` no `localStorage`. */
  ler(nome: string): string | null;
  gravar(nome: string, valor: string): void;
  /** `_gj<nome>` nos cookies. */
  lerCookie(nome: string): string | null;
  gravarCookie(nome: string, valor: string, segundos: number): void;
};

/** No host da Girumo, que é o mesmo para todas as lojas, todo nome leva a marca da loja. */
export function sufixoDaLoja(host: string, scriptDaquiMesmo: boolean, loja: string): string {
  const daGirumo = /(^|\.)girumo\.com\.br$/.test(host) || (scriptDaquiMesmo && isFirstPartyHost(host));
  return daGirumo ? `_${loja}` : "";
}

/** O endereço autorizado mais curto que contém a página: o cookie vale para ele e para os de baixo. */
export function dominioDoCookie(host: string, dominios: readonly string[]): string | null {
  const cabem = dominios
    .map((d) => d.replace(/^www\./, ""))
    .filter((d) => d.indexOf(".") > 0 && !/(^|\.)girumo\.com\.br$/.test(d) && (d === host || host.slice(-d.length - 1) === `.${d}`));
  return cabem.sort((a, b) => a.length - b.length)[0] || null;
}

export function abrirArmario(w: JanelaDoArmario, sufixo: string, dominio: string | null): Armario {
  const daqui = (nome: string): string | null => {
    try {
      return lerCookie(w.document.cookie, `_gj${nome}${sufixo}`);
    } catch {
      return null;
    }
  };
  return {
    ler(nome) {
      try {
        return w.localStorage.getItem(`girumo_${nome}${sufixo}`);
      } catch {
        return null;
      }
    },
    gravar(nome, valor) {
      try {
        w.localStorage.setItem(`girumo_${nome}${sufixo}`, valor);
      } catch {
        // Cheio ou negado.
      }
    },
    lerCookie: daqui,
    gravarCookie(nome, valor, segundos) {
      try {
        const cookie = `_gj${nome}${sufixo}=${valor}; path=/; max-age=${segundos}; samesite=lax; secure`;
        if (dominio) w.document.cookie = `${cookie}; domain=${dominio}`;
        // Domínio recusado (sufixo público), ou um cookie só desta página na frente.
        if (!dominio || daqui(nome) !== valor) w.document.cookie = cookie;
      } catch {
        // Negado.
      }
    },
  };
}

const chaveValida = (v: string | null): string | null => (v && CHAVE_RE.test(v) ? v : null);

/** A chave do visitante. O cookie primeiro: é o que os outros endereços da loja e o servidor leem. */
export function lerChave(a: Armario): string | null {
  return chaveValida(a.lerCookie("")) || chaveValida(a.ler("g"));
}

export function gravarChave(a: Armario, chave: string): void {
  a.gravar("g", chave);
  // Regravar por script encurtaria para 7 dias, no Safari, o cookie que o servidor pôs.
  if (a.lerCookie("") !== chave) a.gravarCookie("", chave, LONGO_S);
}

/** 1 pode, 2 só medir; `cv`: a versão do aviso respondido. */
export type Resposta = { c: 1 | 2; cv: number };

export function lerResposta(a: Armario): Resposta | null {
  const m = /^([12])\.(\d{1,9})$/.exec(a.lerCookie("c") || a.ler("c") || "");
  return m ? { c: m[1] === "1" ? 1 : 2, cv: Number(m[2]) } : null;
}

export function gravarResposta(a: Armario, c: 1 | 2, versao: number): void {
  a.gravar("c", `${c}.${versao}`);
  a.gravarCookie("c", `${c}.${versao}`, LONGO_S);
}
