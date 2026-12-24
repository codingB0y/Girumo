/**
 * O que um link é, e como fica com a visita dentro. Puro: quem lê e escreve o `href` é o `cliques.ts`.
 *
 * O endereço é tratado como texto: só o parâmetro nosso entra ou troca, e o resto da busca fica byte a byte. O que não
 * dá para ler com certeza não muda.
 */
import { codigoCurto, comCodigo } from "../codigo";
import type { EventoDoPacote } from "../pacote";

type Tipo = EventoDoPacote["t"];

export type ContextoDoLink = {
  /** Endereço contra o qual o link relativo se resolve. */
  pagina: string;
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
const GV_RE = /^[0-9a-hjkmnp-tv-z]{26}\.[0-9a-hjkmnp-tv-z]{26}\.[0-9a-z]{1,8}\.[\w-]+$/;
/** Token da Yampi, com quantidade ou não. Com letra: `/r/2026122400` pode ser link de campanha da Girumo. */
const TOKENS_RE = /^\/r\/(?=[^/]*[A-Z])[A-Z0-9]{10}(:\d+)?(,[A-Z0-9]{10}(:\d+)?)*\/?$/;

function decodificado(v: string): string | null {
  try {
    return decodeURIComponent(v.replace(/\+/g, " "));
  } catch {
    return null;
  }
}

/** Separa o endereço em antes da busca, pedaços da busca e fragmento. */
function abrir(href: string): { antes: string; busca: string[]; fim: string } {
  const cerca = href.indexOf("#");
  const semFim = cerca < 0 ? href : href.slice(0, cerca);
  const duvida = semFim.indexOf("?");
  const busca = duvida < 0 ? "" : semFim.slice(duvida + 1);
  return {
    antes: duvida < 0 ? semFim : semFim.slice(0, duvida),
    busca: busca ? busca.split("&") : [],
    fim: cerca < 0 ? "" : href.slice(cerca),
  };
}

function fechar(antes: string, busca: string[], fim: string): string {
  return antes + (busca.length ? `?${busca.join("&")}` : "") + fim;
}

const nomeDe = (pedaco: string): string | null => decodificado(pedaco.split("=", 1)[0]);
const valorDe = (pedaco: string): string => (pedaco.indexOf("=") < 0 ? "" : pedaco.slice(pedaco.indexOf("=") + 1));

/** Põe `nome=valor`, no lugar do que tinha o mesmo nome ou no fim. */
function comParametro(href: string, nome: string, valor: string): string {
  const { antes, busca, fim } = abrir(href);
  const novo = `${nome}=${valor}`;
  let posto = false;
  const nova = busca.map((p) => {
    if (posto || nomeDe(p) !== nome) return p;
    posto = true;
    return novo;
  });
  if (!posto) nova.push(novo);
  return fechar(antes, nova, fim);
}

/** O valor cru do parâmetro, ou `null` se ele não está lá. */
function parametro(href: string, nome: string): string | null {
  const achado = abrir(href).busca.filter((p) => nomeDe(p) === nome)[0];
  return achado === undefined ? null : valorDe(achado);
}

/** Tira o `gv` da Girumo do endereço. `null`: não tem, ou é um `gv` da própria loja. */
export function semGv(href: string): { gv: string; href: string } | null {
  const gv = parametro(href, "gv");
  if (gv === null || !GV_RE.test(gv)) return null;
  const { antes, busca, fim } = abrir(href);
  return { gv, href: fechar(antes, busca.filter((p) => p !== `gv=${gv}`), fim) };
}

function comCodigoNoTexto(href: string, visitante: string): string | null {
  const cru = parametro(href, "text");
  const texto = cru === null ? "" : decodificado(cru);
  if (texto === null || !visitante) return null;
  const novo = comCodigo(texto.trim() || "Olá!", codigoCurto(visitante), Math.max(MENSAGEM_MAX, texto.length + SOBRA_DO_CODIGO));
  return novo === texto ? null : comParametro(href, "text", encodeURIComponent(novo));
}

/**
 * O WhatsApp em si, ou `null` se o endereço não é dele. `conversa`: tem o número da loja e aceita texto pronto. Sem
 * número é botão de compartilhar: o código iria na mensagem para a amiga.
 */
function doWhatsapp(href: string, host: string, caminho: string): { tipo: Tipo; conversa: boolean } | null {
  const app = /^whatsapp:\/\/(\w*)/i.exec(href);
  if ((app && app[1].toLowerCase() === "chat") || host === "chat.whatsapp.com") return { tipo: "grupo", conversa: false };
  if (host === "wa.me") {
    return { tipo: caminho === "/" ? "clique" : "whatsapp", conversa: /^\/\+?\d+\/?$/.test(caminho) };
  }
  if (!app && host !== "api.whatsapp.com" && host !== "web.whatsapp.com") return null;
  if (/^\/message\//.test(caminho)) return { tipo: "whatsapp", conversa: false };
  const conversa = !!parametro(href, "phone");
  return { tipo: conversa ? "whatsapp" : "clique", conversa };
}

/** `null`: não leva a lugar nenhum (sem `href`, "#", `javascript:`). */
export function lerLink(bruto: string, c: ContextoDoLink): LinkLido | null {
  const cru = bruto.trim();
  if (!cru || cru[0] === "#" || /^javascript:/i.test(cru)) return null;
  let u: URL;
  try {
    u = new URL(cru, c.pagina);
  } catch {
    return null;
  }
  const web = u.protocol === "https:" || u.protocol === "http:";
  const host = web ? u.hostname.replace(/^www\./, "") : "";
  const zap = doWhatsapp(u.href, host, u.pathname);
  if (zap) return { tipo: zap.tipo, href: zap.conversa ? comCodigoNoTexto(u.href, c.visitante) : null, daLoja: false };
  if (!web) return { tipo: "clique", href: null, daLoja: false };

  const caminho = decodificado(u.pathname) || "";
  if (TOKENS_RE.test(caminho) || (c.checkout.indexOf(u.hostname) >= 0 && /^\/r\/[^/]+/.test(caminho))) {
    const novo = c.visitante ? comParametro(u.href, "metadata[gj]", c.visitante) : u.href;
    return { tipo: "checkout", href: novo === u.href ? null : novo, daLoja: false };
  }

  const aqui = new URL(c.pagina).hostname;
  const daLoja = u.hostname === aqui || c.dominios.indexOf(u.hostname) >= 0;
  let novo: string | null = null;
  if (daLoja && u.hostname !== aqui && u.protocol === "https:" && c.gv) {
    const atual = parametro(u.href, "gv");
    // `gv` que não é nosso é da loja: fica como está.
    if (atual === null || GV_RE.test(atual)) novo = comParametro(u.href, "gv", c.gv);
  }
  return { tipo: "clique", href: novo === u.href ? null : novo, daLoja };
}

/** O que o botão sem link faz, pelo texto dele. */
export function tipoDoTexto(texto: string): Tipo {
  const t = texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (t.indexOf("whatsapp") >= 0) return "whatsapp";
  if (/adicionar (ao carrinho|a sacola)/.test(t)) return "sacola";
  return t.indexOf("calcular frete") >= 0 ? "frete" : "clique";
}

/** Uma linha só, sem controle e sem meio emoji: o coletor recusa o pacote inteiro por causa de um deles. */
export function textoLimpo(v: string, max: number): string {
  const inteiro = v
    .replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ")
    .replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (par) => (par.length === 2 ? par : ""))
    .trim();
  return inteiro.slice(0, max).replace(/[\ud800-\udbff]$/, "").trim();
}

/** O texto do botão, sem e-mail, telefone nem documento que a página tenha escrito nele. */
export function rotuloLimpo(texto: string): string {
  return textoLimpo(
    texto.slice(0, 1000).replace(/\S+@\S+/g, " ").replace(/[+(]?\d(?:[\s().-]*\d){7,}/g, " "),
    ROTULO_MAX,
  );
}
