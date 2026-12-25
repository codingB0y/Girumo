/**
 * O que um link é, e como fica com a visita dentro. Puro: quem lê e escreve o `href` é o `cliques.ts`.
 *
 * O endereço é tratado como texto: só o parâmetro nosso entra ou troca, e o resto da busca fica byte a byte. O que não
 * dá para ler com certeza não muda.
 */
import { codigoCurto, comCodigo } from "../codigo";
import type { EventoDoPacote } from "../pacote";
import { tentar } from "./tentar";

type Tipo = EventoDoPacote["t"];

export type ContextoDoLink = {
  /** Endereço contra o qual o link relativo se resolve. */
  base: string;
  /** Host da página. */
  aqui: string;
  dominios: readonly string[];
  /** Hosts do pagamento. */
  checkout: readonly string[];
  /** Chave do visitante e `?gv=` pronto; "" antes da configuração: aí nenhum endereço muda. */
  visitante: string;
  gv: string;
};
/** `href`: o endereço novo, ou `null` se não muda. `daLoja`: leva a um host da própria loja. */
export type LinkLido = { tipo: Tipo; href: string | null; daLoja: boolean };

const ROTULO_MAX = 60;
/** `TETO_DA_MENSAGEM` de `codigo.ts`. A mensagem que a loja escreveu maior que isso fica inteira. */
const MENSAGEM_MAX = 1000;
const SOBRA_DO_CODIGO = 10;
const GV_RE = /^\w{26}\.\w{26}\.\w+\.[\w-]+$/;
// Os três leem o endereço sem `https://www.`.
const GRUPO_RE = /^(chat\.whatsapp\.com\/|whatsapp:\/\/chat\b)/;
/** Com o número da loja. Sem número é botão de compartilhar: o código iria na mensagem para a amiga. */
const CONVERSA_RE = /^(wa\.me\/\+?\d+\/?([?#]|$)|((api|web)\.whatsapp\.com\/|whatsapp:\/\/)[^#]*[?&]phone=(\+|%2B)?\d)/;
/** Link curto e catálogo: é conversa com a loja, mas não aceita texto. */
const ZAP_SEM_TEXTO_RE = /^(wa\.me\/[\w+]|api\.whatsapp\.com\/message\/)/;
/** `metadata[gj]`, com os colchetes escapados ou não. */
const GJ = "metadata(?:\\[|%5[bB])gj(?:\\]|%5[dD])";
/** Token da Yampi, com quantidade ou não. Com letra: `/r/2026122400` pode ser link de campanha da Girumo. */
const TOKENS_RE = /^\/r\/(?=[^/]*[A-Z])[A-Z0-9]{10}(:\d+)?(,[A-Z0-9]{10}(:\d+)?)*\/?$/;

const decodificado = (v: string) => tentar(() => decodeURIComponent(v.replace(/\+/g, " ")));

/** O parâmetro `nome` (texto de regex) antes do fragmento: o que vem até ele, e o valor cru. */
const achar = (href: string, nome: string): RegExpExecArray | null => new RegExp(`^([^#]*?[?&])${nome}=([^&#]*)`).exec(href);

/** Põe `novo` ("nome=valor") no lugar do que tinha o mesmo nome, ou no fim da busca. */
function comParametro(href: string, nome: string, novo: string): string {
  const m = achar(href, nome);
  if (m) return m[1] + novo + href.slice(m[0].length);
  const antes = href.split("#", 1)[0];
  return antes + (antes.indexOf("?") < 0 ? "?" : "&") + novo + href.slice(antes.length);
}

/** Tira o `gv` da Girumo do endereço. `null`: não tem, ou é um `gv` da própria loja. */
export function semGv(href: string): { gv: string; href: string } | null {
  const m = achar(href, "gv");
  if (!m || !GV_RE.test(m[2])) return null;
  const resto = href.slice(m[0].length);
  return { gv: m[2], href: resto[0] === "&" ? m[1] + resto.slice(1) : m[1].slice(0, -1) + resto };
}

function comCodigoNoTexto(href: string, visitante: string): string | null {
  const m = achar(href, "text");
  const texto = m ? decodificado(m[2]) : "";
  if (texto === null || !visitante) return null;
  const novo = comCodigo(texto.trim() || "Olá!", codigoCurto(visitante), Math.max(MENSAGEM_MAX, texto.length + SOBRA_DO_CODIGO));
  return novo === texto ? null : comParametro(href, "text", `text=${encodeURIComponent(novo)}`);
}

/** `null`: não leva a lugar nenhum (sem `href`, "#", `javascript:`). */
export function lerLink(bruto: string, c: ContextoDoLink): LinkLido | null {
  const cru = bruto.trim();
  const u = !cru || /^(#|javascript:)/i.test(cru) ? null : tentar(() => new URL(cru, c.base));
  if (!u) return null;
  const { href, hostname } = u;
  const semEsquema = href.replace(/^https?:\/\/(www\.)?/, "");
  const caminho = decodificado(u.pathname) || "";
  // A chave do visitante só entra em endereço HTTPS.
  const segura = u.protocol === "https:";
  let tipo: Tipo = "clique";
  let novo: string | null = null;
  let daLoja = false;
  if (GRUPO_RE.test(semEsquema)) tipo = "grupo";
  else if (CONVERSA_RE.test(semEsquema)) {
    tipo = "whatsapp";
    novo = comCodigoNoTexto(href, c.visitante);
  } else if (ZAP_SEM_TEXTO_RE.test(semEsquema)) tipo = "whatsapp";
  else if (segura && (TOKENS_RE.test(caminho) || (c.checkout.indexOf(hostname) >= 0 && /^\/r\/./.test(caminho)))) {
    tipo = "checkout";
    if (c.visitante) novo = comParametro(href, GJ, `metadata[gj]=${c.visitante}`);
  } else if (hostname) {
    daLoja = hostname === c.aqui || c.dominios.indexOf(hostname) >= 0;
    const atual = achar(href, "gv");
    // `gv` que não é nosso é da loja: fica como está.
    if (daLoja && hostname !== c.aqui && segura && c.gv && (!atual || GV_RE.test(atual[2]))) {
      novo = comParametro(href, "gv", `gv=${c.gv}`);
    }
  }
  return { tipo, href: novo === href ? null : novo, daLoja };
}

/** O que o botão sem link faz, pelo texto dele. Entrar no grupo do WhatsApp não é chamar a loja: quem conta isso é o `/r/`. */
export function tipoDoTexto(texto: string): Tipo {
  const t = texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/whatsapp/.test(t)) return /grupo/.test(t) ? "clique" : "whatsapp";
  if (/adicionar (ao carrinho|a sacola)/.test(t)) return "sacola";
  return /calcular frete/.test(t) ? "frete" : "clique";
}

/** Uma linha só, sem controle e sem meio emoji: o coletor recusa o pacote inteiro por causa de um deles. */
export function textoLimpo(v: string, max: number): string {
  return v
    .replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ")
    .trim()
    .slice(0, max)
    // Com o `u`, só casa a metade que ficou sem par.
    .replace(/[\ud800-\udfff]/gu, "")
    .trim();
}

/** O texto do botão, sem e-mail, telefone nem documento que a página tenha escrito nele. */
export function rotuloLimpo(texto: string): string {
  return textoLimpo(
    texto.slice(0, 1000).replace(/\S+@\S+/g, " ").replace(/[+(]?\d(?:[\s()./\u2010-\u2015-]*\d){7,}/g, " "),
    ROTULO_MAX,
  );
}
