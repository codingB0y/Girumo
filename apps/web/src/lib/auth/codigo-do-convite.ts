import { hmac, iguais } from "@/lib/auth/codigo-da-troca-de-email";

/**
 * O código do convite de quem ganhou a loja pelo admin. Assinado com domínio próprio: não vale como código da troca de e-mail nem
 * como cookie de sessão, nem o contrário. Do e-mail vai só uma marca feita com o segredo.
 *
 * O prazo é longo, e o código não sabe se já foi usado: quem o recebe confere se a pessoa já entrou (`convite-da-loja.ts`).
 */
const DOMINIO = "convite-da-loja";
const DOMINIO_DO_EMAIL = "convite-da-loja-email";
export const VALIDADE_DO_CONVITE_MS = 7 * 24 * 60 * 60_000;

export type ConviteLido = {
  authUserId: string;
  /** Em ms. */
  emitidoEm: number;
  /** O e-mail do login ainda é o de quando o convite saiu? */
  saiuPara(emailDoLogin: string | undefined): boolean;
};

export function emitirConvite({ authUserId, email }: { authUserId: string; email: string }, segredo: string, agora = Date.now()): string {
  if (!segredo) throw new Error("Segredo do convite ausente.");
  const para = hmac(DOMINIO_DO_EMAIL, email.toLowerCase(), segredo).toString("base64url");
  const corpo = Buffer.from(JSON.stringify({ sub: authUserId, para, em: agora })).toString("base64url");
  return `${corpo}.${hmac(DOMINIO, corpo, segredo).toString("base64url")}`;
}

export function lerConvite(codigo: string | null | undefined, segredo: string, agora = Date.now()): ConviteLido | null {
  if (!codigo || !segredo) return null;
  const [corpo, sig, sobra] = codigo.split(".");
  if (!corpo || !sig || sobra !== undefined || !iguais(sig, hmac(DOMINIO, corpo, segredo))) return null;
  try {
    const { sub, para, em } = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof sub !== "string" || typeof para !== "string" || typeof em !== "number") return null;
    if (agora - em >= VALIDADE_DO_CONVITE_MS) return null;
    return {
      authUserId: sub,
      emitidoEm: em,
      saiuPara: (email) => Boolean(email) && iguais(para, hmac(DOMINIO_DO_EMAIL, email!.toLowerCase(), segredo)),
    };
  } catch {
    return null;
  }
}
