import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * O código dos dois links da troca de e-mail. Assinado com HMAC e separado por domínio (mesmo molde de `ig/connect/state.ts`):
 * não vale como cookie de sessão, nem o contrário, e a etapa vai assinada, então o de uma não vale na outra.
 *
 * O corpo se lê sem o segredo, e o segundo link pode cair na caixa de uma pessoa estranha: do endereço atual vai só uma marca
 * feita com o segredo, que não dá para testar contra uma lista de e-mails.
 */
const DOMINIO = "troca-de-email";
const DOMINIO_DO_ATUAL = "troca-de-email-atual";
export const VALIDADE_DO_CODIGO_MS = 60 * 60_000;

/** De quem é a caixa que recebeu o link: a do endereço atual, que vem primeiro, ou a do novo. */
export type Etapa = "atual" | "novo";
export type PedidoDeTroca = { authUserId: string; atual: string; novo: string; etapa: Etapa };
export type CodigoLido = {
  authUserId: string;
  novo: string;
  etapa: Etapa;
  /** Em ms. Comparado com a última troca de senha. */
  emitidoEm: number;
  /** O e-mail do login ainda é o de quando o código saiu? */
  saiDe(emailDoLogin: string | undefined): boolean;
};

export function hmac(dominio: string, texto: string, segredo: string): Buffer {
  return createHmac("sha256", segredo).update(dominio).update(".").update(texto).digest();
}

export function iguais(a: string, b: Buffer): boolean {
  const recebida = Buffer.from(a, "base64url");
  return recebida.length === b.length && timingSafeEqual(recebida, b);
}

export function emitirCodigo({ authUserId, atual, novo, etapa }: PedidoDeTroca, segredo: string, agora = Date.now()): string {
  if (!segredo) throw new Error("Segredo da troca de e-mail ausente.");
  const de = hmac(DOMINIO_DO_ATUAL, atual.toLowerCase(), segredo).toString("base64url");
  const corpo = Buffer.from(JSON.stringify({ sub: authUserId, de, novo, etapa, em: agora })).toString("base64url");
  return `${corpo}.${hmac(DOMINIO, corpo, segredo).toString("base64url")}`;
}

export function lerCodigo(codigo: string | null | undefined, segredo: string, agora = Date.now()): CodigoLido | null {
  if (!codigo || !segredo) return null;
  const [corpo, sig, sobra] = codigo.split(".");
  if (!corpo || !sig || sobra !== undefined || !iguais(sig, hmac(DOMINIO, corpo, segredo))) return null;
  try {
    const { sub, de, novo, etapa, em } = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof sub !== "string" || typeof de !== "string" || typeof novo !== "string" || typeof em !== "number") return null;
    if ((etapa !== "atual" && etapa !== "novo") || agora - em >= VALIDADE_DO_CODIGO_MS) return null;
    return {
      authUserId: sub,
      novo,
      etapa,
      emitidoEm: em,
      saiDe: (email) => Boolean(email) && iguais(de, hmac(DOMINIO_DO_ATUAL, email!.toLowerCase(), segredo)),
    };
  } catch {
    return null;
  }
}
