/**
 * A chave do visitante, o código curto que a vendedora digita e o `?gv=` que leva a visita de um domínio da loja a
 * outro. Puro: roda no servidor e na etiqueta; o sorteio e a hora vêm de quem chama.
 */

/** Base32 de Crockford: sem i, l, o, u, que se confundem na leitura. */
const ALFABETO = "0123456789abcdefghjkmnpqrstvwxyz";
/** A chave do visitante e a da visita. */
export const CHAVE_RE = /^[0-9a-hjkmnp-tv-z]{26}$/;
const CODIGO_RE = /^[0-9A-HJKMNP-TV-Z]{5}$/;
const BYTES = 16;
/** Uma em cada seis chaves é sorteada de novo; duzentas seguidas só com o sorteio quebrado. */
const SORTEIOS_MAX = 200;
const CODIGOS_MAX = 10;
/** `TETO_DO_RESUMO` do chat (`lib/chat/resumo.ts`). */
const TETO_DA_MENSAGEM = 1000;
const ETIQUETA_MAX = 24;
const MINUTO_MS = 60_000;
const GV_MINUTOS = 2;
/** Um lado é o celular, o outro o servidor: os relógios não batem no segundo, e a virada do minuto conta como 1. */
const GV_ADIANTADO = 1;

const temLetraENumero = (t: string) => /[a-z]/i.test(t) && /[0-9]/.test(t);

/** 128 bits em 26 letras. Os dois bits que sobram ficam no fim, para os 5 primeiros terem os 25 bits inteiros. */
function emBase32(bytes: Uint8Array): string {
  let saida = "";
  let resto = 0;
  let bits = 0;
  for (let i = 0; i < BYTES; i++) {
    resto = (resto << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      saida += ALFABETO[(resto >> bits) & 31];
    }
    resto &= (1 << bits) - 1;
  }
  return saida + ALFABETO[(resto << (5 - bits)) & 31];
}

/** Sorteia de novo até os 5 primeiros terem letra **e** número: é o que separa um código de uma palavra comum. */
export function novaChave(aleatorio: (bytes: number) => Uint8Array): string {
  for (let i = 0; i < SORTEIOS_MAX; i++) {
    const bytes = aleatorio(BYTES);
    if (bytes.length < BYTES) break;
    const chave = emBase32(bytes);
    if (temLetraENumero(chave.slice(0, 5))) return chave;
  }
  throw new Error("jornada: sorteio sem acaso");
}

/** Os 5 primeiros, maiúsculos: "7K3F2". */
export function codigoCurto(visitante: string): string {
  return visitante.slice(0, 5).toUpperCase();
}

/** O da visita de anúncio no WhatsApp (`journey_talk_link`): só letras, que `novaChave` nunca sorteia. Não acha ninguém. */
export const CODIGO_DE_NINGUEM = "ZZZZZ";

/** O que foi digitado, no alfabeto do código (O→0, I e L→1), ou `null`. */
function normalizado(palavra: string): string | null {
  const c = palavra.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1");
  return CODIGO_RE.test(c) ? c : null;
}

/**
 * Candidatos num texto livre (mensagem, observação), já normalizados, sem repetir, no máximo 10. Entre parênteses ou
 * depois de "·": qualquer um, e primeiro. Solto na frase: só o que foi escrito com letra e número ("CARTA" não é código).
 */
export function codigosNoTexto(texto: string): string[] {
  const t = texto.normalize("NFC");
  const marcados: string[] = [];
  const soltos: string[] = [];
  // Letra acentuada faz parte da palavra: "ação7K3F2" não tem código.
  const palavras = /[0-9A-Za-zÀ-ÖØ-öø-ÿ]+/g;
  let fimDaAnterior = 0;
  for (let m = palavras.exec(t); m; m = palavras.exec(t)) {
    const inicio = m.index;
    const antes = m[0].length === 5 ? t.slice(fimDaAnterior, inicio).trimEnd().slice(-1) : "";
    fimDaAnterior = inicio + m[0].length;
    const codigo = m[0].length === 5 ? normalizado(m[0]) : null;
    if (!codigo) continue;
    if (antes === "·" || (antes === "(" && /^\s{0,3}\)/.test(t.slice(fimDaAnterior, fimDaAnterior + 4)))) marcados.push(codigo);
    else if (temLetraENumero(m[0])) soltos.push(codigo);
  }
  return Array.from(new Set(marcados.concat(soltos))).slice(0, CODIGOS_MAX);
}

/** Um código como `codigoCurto` escreve. Mais estrito que a leitura: "(CARTA)" é etiqueta da loja, não código. */
const ehCodigo = (t: string) => CODIGO_RE.test(t) && temLetraENumero(t);

/** "CAT" → "CAT·7K3F2"; "CAT·8M4G3" → "CAT·7K3F2"; "8M4G3" → "7K3F2"; `null` se é longa demais para etiqueta. */
function etiquetaCom(etiqueta: string, codigo: string): string | null {
  const ponto = etiqueta.lastIndexOf("·");
  const base = ehCodigo(etiqueta.slice(ponto + 1).trim()) ? etiqueta.slice(0, Math.max(ponto, 0)).trimEnd() : etiqueta;
  // O teto é o da etiqueta sem o código: com ele junto, a segunda passada não a reconheceria.
  if (base.length > ETIQUETA_MAX) return null;
  return base ? `${base}·${codigo}` : codigo;
}

/**
 * Separa a mensagem no corpo, que pode encolher, e no fim com o código, que não pode. Só o fim é lido: é onde o código é
 * sempre escrito, e "(38X40)" no meio da frase é medida, não código.
 */
// Nas duas regex, `·` e `ó` vão escapados: a etiqueta é só ASCII, para rodar em site com qualquer codificação.
function partes(texto: string, codigo: string): { corpo: string; fim: string } {
  if (texto.endsWith(")")) {
    const abre = texto.lastIndexOf("(");
    const dentro = texto.slice(abre + 1, -1).trim();
    const etiqueta = abre >= 0 && /^[^\s()\u00b7]+(?:\s*\u00b7\s*[^\s()]+)?$/.test(dentro) ? etiquetaCom(dentro, codigo) : null;
    if (etiqueta) {
      const antes = texto.slice(0, abre);
      const corpo = antes.trimEnd();
      return { corpo, fim: `${antes.slice(corpo.length).slice(0, 2)}(${etiqueta})` };
    }
  }
  const quebra = texto.lastIndexOf("\n");
  const ultima = texto.slice(quebra + 1).trim();
  const etiqueta = /^C\u00f3digo \S/.test(ultima) ? etiquetaCom(ultima.slice(7).trim(), codigo) : null;
  if (etiqueta) {
    return { corpo: texto.slice(0, Math.max(quebra, 0)), fim: `${quebra >= 0 ? "\n" : ""}Código ${etiqueta}` };
  }
  return { corpo: texto, fim: `${texto ? " " : ""}(${codigo})` };
}

/** Corta sem deixar meio emoji no fim: `encodeURIComponent` lança com ele. */
function cortar(texto: string, max: number): string {
  if (texto.length <= max) return texto;
  const ultimo = texto.charCodeAt(max - 1);
  return texto.slice(0, ultimo >= 0xd800 && ultimo <= 0xdbff ? max - 1 : max).trimEnd();
}

/**
 * "Oi! (CAT)" → "Oi! (CAT·7K3F2)"; última linha "Código X" (a mensagem pronta do chat) → "Código X·7K3F2"; sem nenhum
 * dos dois → "Oi! (7K3F2)"; já tem código → troca. Passou do teto: encurta o texto, nunca o código.
 */
export function comCodigo(mensagem: string, codigo: string, teto: number = TETO_DA_MENSAGEM): string {
  const { corpo, fim } = partes(mensagem.trimEnd(), codigo);
  if (fim.trimStart().length > teto) return `(${codigo})`;
  const cortado = cortar(corpo, Math.max(0, teto - fim.length));
  return cortado ? cortado + fim : fim.trimStart();
}

/** `<visitante>.<visita>.<minuto em base 36>.<loja>`: quem chega com ele continua a mesma visita. */
export function montarGv(visitante: string, visita: string, loja: string, agora: Date): string {
  return `${visitante}.${visita}.${Math.floor(agora.getTime() / MINUTO_MS).toString(36)}.${loja}`;
}

/** `null`: torto, de outra loja, de mais de 2 minutos ou mais de 1 minuto no futuro. */
export function lerGv(gv: string, loja: string, agora: Date): { visitante: string; visita: string } | null {
  const [visitante, visita, minuto, daLoja, ...sobra] = gv.split(".", 5);
  if (!loja || daLoja !== loja || sobra.length > 0) return null;
  if (!CHAVE_RE.test(visitante) || !CHAVE_RE.test(visita) || !/^[0-9a-z]{1,8}$/.test(minuto)) return null;
  const idade = Math.floor(agora.getTime() / MINUTO_MS) - parseInt(minuto, 36);
  return idade >= -GV_ADIANTADO && idade <= GV_MINUTOS ? { visitante, visita } : null;
}
