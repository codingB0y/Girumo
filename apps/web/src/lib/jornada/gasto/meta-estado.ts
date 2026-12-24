/**
 * O `state` da volta da conexão da Meta: assinado, com domínio próprio (o do Instagram não serve aqui), preso à loja e à
 * pessoa. Vale 30 minutos: a tela de escolher contas, na Zernio, demora mais que um login.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

const DOMINIO = "meta-ads-connect-state";
export const VALIDADE_DO_ESTADO_MS = 30 * 60_000;

/** `publicos`: a loja saiu para conectar com escrita, e volta para a tela dos públicos. */
export type EstadoDaMeta = { tenantId: string; userId: string; exp: number; publicos?: true };

const assina = (corpo: string, segredo: string) => createHmac("sha256", segredo).update(DOMINIO).update(".").update(corpo).digest();

export function emitirEstadoDaMeta(tenantId: string, userId: string, segredo: string, agora = Date.now(), publicos = false): string {
  if (!segredo) throw new Error("Segredo do estado ausente.");
  const corpo = Buffer.from(JSON.stringify({ tenantId, userId, exp: agora + VALIDADE_DO_ESTADO_MS, ...(publicos ? { publicos: true as const } : {}) } satisfies EstadoDaMeta)).toString("base64url");
  return `${corpo}.${assina(corpo, segredo).toString("base64url")}`;
}

export function lerEstadoDaMeta(token: string | null, segredo: string, agora = Date.now()): EstadoDaMeta | null {
  if (!token || !segredo) return null;
  const [corpo, sig, sobra] = token.split(".");
  if (!corpo || !sig || sobra !== undefined) return null;
  const esperada = assina(corpo, segredo);
  const recebida = Buffer.from(sig, "base64url");
  if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) return null;
  try {
    const e = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as Partial<EstadoDaMeta>;
    if (typeof e.tenantId !== "string" || typeof e.userId !== "string" || typeof e.exp !== "number" || e.exp < agora) return null;
    return { tenantId: e.tenantId, userId: e.userId, exp: e.exp, ...(e.publicos === true ? { publicos: true as const } : {}) };
  } catch {
    return null;
  }
}
