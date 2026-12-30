/**
 * O que a Yampi disse ao recusar, para quem lê depois. O corpo de um erro pode repetir o que foi mandado (CEP, pedido)
 * ou trazer dado de quem comprou: daqui só saem a frase e os campos, curtos, sem número comprido, e-mail nem link.
 *
 * Visto na Fase 0 (401 de verdade): `{ "message": "Frase. [XXXX-0000]", "status_code": 401 }`. `errors` por campo é o
 * costume do Laravel e ainda não foi visto.
 */

const FRASE_MAX = 160;
const CAMPO_MAX = 80;
const CAMPOS_MAX = 4;
const FORMA_MAX = 300;
const CHAVES_MAX = 12;
const NIVEIS_MAX = 3;

const NOME_DE_CAMPO = /^[a-z_]{1,40}$/i;

function limpar(v: string, teto: number): string {
  const limpo = v
    .slice(0, 1000)
    .replace(/[\p{C}\s]+/gu, " ")
    .replace(/https?:\/\/\S+/gi, "…")
    .replace(/\S+@\S+/g, "…")
    // Cinco algarismos ou mais, mesmo separados: CEP, pedido, telefone, documento. O código do erro (`[XXXX-0000]`) fica.
    .replace(/\d(?:[ ().,/-]*\d){4,}/g, "…")
    .trim();
  // Por letra, não por unidade de UTF-16: meio emoji o banco recusa.
  return [...limpo].slice(0, teto).join("");
}

/** O corpo de uma recusa numa linha só. null = veio vazio. */
export function motivoDaYampi(corpo: string): string | null {
  if (!corpo.trim()) return null;
  let lido: unknown;
  try {
    lido = JSON.parse(corpo);
  } catch {
    return "a resposta não é JSON";
  }
  const { message, errors } = (lido ?? {}) as { message?: unknown; errors?: unknown };
  const campos = errors && typeof errors === "object" ? Object.entries(errors).slice(0, CAMPOS_MAX) : [];
  const ditos = campos.map(([nome, v]) => {
    const primeiro: unknown = Array.isArray(v) ? v[0] : v;
    return `${limpar(nome, 40)} (${typeof primeiro === "string" ? limpar(primeiro, CAMPO_MAX) : formaDe(primeiro)})`;
  });
  const frase = typeof message === "string" ? limpar(message, FRASE_MAX) : "";
  return [frase, ...ditos].filter(Boolean).join(" · ") || formaDe(lido);
}

/** A forma do que não se soube ler: nomes e tipos, nunca um valor. Nome que não é só letra e `_` vira `?`. */
export function formaDe(v: unknown): string {
  return forma(v, 0).slice(0, FORMA_MAX);
}

function forma(v: unknown, nivel: number): string {
  if (v === null) return "null";
  if (typeof v !== "object") return typeof v;
  if (nivel === NIVEIS_MAX) return "…";
  if (Array.isArray(v)) return `[${v.length ? forma(v[0], nivel + 1) : ""}]`;
  const nomes = Object.entries(v).slice(0, CHAVES_MAX);
  return `{${nomes.map(([nome, x]) => `${NOME_DE_CAMPO.test(nome) ? nome : "?"}:${forma(x, nivel + 1)}`).join()}}`;
}
