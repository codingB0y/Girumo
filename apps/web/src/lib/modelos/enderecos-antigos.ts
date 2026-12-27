/** A lista de endereços do site antigo que a loja cola, conferida e pronta para `site_redirects`. Puro. */
import { apexOf } from "@/lib/custom-domains/hostname";

import { caminhoValido } from "./caminho";

/** O teto de `site_redirects` por loja (`site_redirects_guard`). */
export const ENDERECOS_MAX = 500;
/** O teto de `site_redirects.from_path`. */
const ANTIGO_MAX = 300;
/** O CHECK `site_redirects_to_reservado`. */
const DESTINO_RESERVADO_RE = /^\/(?:api|s|r|c|p|j|bio|chat|rastreio|painel|login|fonts)(?:\/|$)/;
/** O que o domínio da loja responde sozinho, antes de olhar a lista (`customHostRoute`). */
const ANTIGO_RESERVADO_RE = /^\/(?:(?:api|s|r|c|p)(?:\/|$)|(?:rastreio(?:\/[^/]+(?:\/parar)?)?|demo|robots\.txt|sitemap\.xml|favicon\.ico)$)/;

export type Endereco = { de: string; para: string };
/** `apagar`: endereços antigos encobertos por uma página no ar que é destino da lista; no banco, fechariam um círculo. */
export type Plano = { ok: true; gravar: Endereco[]; apagar: string[] } | { ok: false; linha: number | null; motivo: string };

type Site = {
  /** O domínio do site da loja, com ou sem `www.`. */
  hostname: string;
  /** Os que a loja já tem, velho → novo. Sem os mantidos, que contam em `noAr`. */
  existentes: Readonly<Record<string, string>>;
  /** Caminhos que já abrem, por página no ar ou por endereço mantido: o endereço antigo ali nunca seria lido. */
  noAr: ReadonlySet<string>;
  /** Slugs dos links de campanha da loja: em `/<slug>` o link responde antes do endereço antigo. */
  links: ReadonlySet<string>;
};

/** Planilha colada vem com tabulação. O espaço fica por último: "/a, /b" é vírgula. */
const SEPARADORES = [/\t+/, /→|=>|->/, /;/, /,/, /\s+/];

function partir(linha: string): string[] {
  const separador = SEPARADORES.find((s) => s.test(linha));
  return (separador ? linha.split(separador) : [linha]).map((p) => p.trim()).filter(Boolean);
}

/** `%c3` e `%C3` são o mesmo endereço (RFC 3986), e cada site escreve de um jeito. O resto é letra por letra. */
export const comHexMaiusculo = (caminho: string): string => caminho.replace(/%[0-9a-f]{2}/gi, (x) => x.toUpperCase());

/** Site muito antigo escreve acento em latin-1 (`%E7`): o Next responde 400 antes de a rota ver. */
function legivel(caminho: string): boolean {
  try {
    decodeURIComponent(caminho);
    return true;
  } catch {
    return false;
  }
}

/** O caminho como o navegador vai pedir (acento vira `%C3%A7`), só do domínio da loja. null = de fora, ou não é endereço. */
function caminhoDaqui(texto: string, hostname: string): { caminho: string; sobra: boolean } | null {
  if (!/^(?:\/|https?:\/\/)/i.test(texto)) return null;
  let url: URL;
  try {
    url = new URL(texto, `https://${hostname}`);
  } catch {
    return null;
  }
  if (apexOf(url.hostname) !== apexOf(hostname) || url.port || url.username) return null;
  // O Next tira a barra do fim e as repetidas antes de a rota ver o pedido.
  const caminho = comHexMaiusculo(url.pathname.replace(/\/{2,}/g, "/").replace(/(.)\/$/, "$1"));
  return { caminho, sobra: Boolean(url.search || url.hash) };
}

/**
 * Lê a lista e devolve o que gravar, com o destino FINAL de cada endereço (nunca dois saltos), inclusive o dos que a loja já
 * tinha. Um erro em qualquer linha recusa a lista inteira: meia lista gravada ninguém sabe conferir.
 */
export function planejarEnderecos(lista: string, { hostname, existentes, noAr, links }: Site): Plano {
  const recusar = (linha: number | null, motivo: string): Plano => ({ ok: false, linha, motivo });
  const novos = new Map<string, { para: string; linha: number }>();

  for (const [i, bruta] of lista.split(/\r\n|\r|\n/).entries()) {
    const linha = i + 1;
    const partes = partir(bruta.trim());
    if (!partes.length) continue;
    if (partes.length !== 2) return recusar(linha, "Escreva o endereço antigo e o novo, separados por vírgula.");
    const [de, para] = partes.map((p) => caminhoDaqui(p, hostname));
    if (!de || !para) return recusar(linha, `Os dois endereços precisam ser do domínio ${hostname}, começando com / ou https://.`);
    if (de.sobra || para.sobra) return recusar(linha, "Tire o que vem depois de ? ou #. O endereço antigo vale com qualquer ? no fim.");
    if (de.caminho.length > ANTIGO_MAX) return recusar(linha, `O endereço antigo passa de ${ANTIGO_MAX} caracteres.`);
    if (!legivel(de.caminho)) return recusar(linha, "O endereço antigo tem um acento escrito de um jeito que o navegador não abre mais.");
    if (!caminhoValido(para.caminho)) return recusar(linha, "O endereço novo só pode ter letra minúscula sem acento, número e hífen.");
    if (DESTINO_RESERVADO_RE.test(para.caminho)) return recusar(linha, "O endereço novo é usado pelo sistema. Escolha uma página da loja.");
    if (de.caminho === para.caminho) continue;
    if (ANTIGO_RESERVADO_RE.test(de.caminho)) return recusar(linha, "O endereço antigo é usado pelo sistema, e não dá para redirecionar.");
    if (noAr.has(de.caminho)) return recusar(linha, `Já existe uma página no ar em ${de.caminho}.`);
    if (links.has(de.caminho.slice(1))) return recusar(linha, `${de.caminho} já é um link de campanha da loja.`);
    const repetido = novos.get(de.caminho);
    if (repetido && repetido.para !== para.caminho) return recusar(linha, `Este endereço antigo já está na linha ${repetido.linha}, com outro destino.`);
    if (!repetido) novos.set(de.caminho, { para: para.caminho, linha });
  }
  if (!novos.size) return recusar(null, "Cole pelo menos um endereço.");

  const todos = new Map([...Object.entries(existentes), ...[...novos].map(([de, { para }]) => [de, para] as const)]);
  if (todos.size > ENDERECOS_MAX) return recusar(null, `São até ${ENDERECOS_MAX} endereços antigos por loja, e com esta lista seriam ${todos.size}.`);

  const gravar: Endereco[] = [];
  // Os novos primeiro: um círculo sempre passa por um deles, e é a linha dele que ajuda.
  for (const de of new Set([...novos.keys(), ...todos.keys()])) {
    // Encoberto pela página: ninguém lê.
    if (noAr.has(de)) continue;
    const vistos = new Set([de]);
    let para = todos.get(de) as string;
    while (!vistos.has(para) && todos.has(para) && !noAr.has(para)) {
      vistos.add(para);
      para = todos.get(para) as string;
    }
    if (vistos.has(para)) return recusar(novos.get(de)?.linha ?? null, `A lista dá a volta: ${de} acaba voltando para ele mesmo.`);
    if (!Object.hasOwn(existentes, de) || existentes[de] !== para) gravar.push({ de, para });
  }
  const destinos = new Set(gravar.map((g) => g.para));
  return { ok: true, gravar, apagar: Object.keys(existentes).filter((de) => noAr.has(de) && destinos.has(de)) };
}
