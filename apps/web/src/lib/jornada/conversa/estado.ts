/**
 * O `state` da volta da conexão do WhatsApp: assinado, com domínio próprio (o do Instagram e o da Meta não servem aqui),
 * preso à loja, à pessoa e ao número, este pelo id da linha, porque o `state` vai na URL e telefone não pode ir.
 * A página da Zernio vale 60 minutos: 90 deixam terminar quem usou todos.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

const DOMINIO = "whatsapp-connect-state";
export const VALIDADE_DO_ESTADO_MS = 90 * 60_000;

export type EstadoDoWhatsapp = { tenantId: string; userId: string; numeroId: string; exp: number };

const assina = (corpo: string, segredo: string) => createHmac("sha256", segredo).update(DOMINIO).update(".").update(corpo).digest();

export function emitirEstado(e: Omit<EstadoDoWhatsapp, "exp">, segredo: string, agora = Date.now()): string {
  if (!segredo) throw new Error("Segredo do estado ausente.");
  const { tenantId, userId, numeroId } = e;
  const corpo = Buffer.from(JSON.stringify({ tenantId, userId, numeroId, exp: agora + VALIDADE_DO_ESTADO_MS } satisfies EstadoDoWhatsapp)).toString("base64url");
  return `${corpo}.${assina(corpo, segredo).toString("base64url")}`;
}

export function lerEstado(token: string | null, segredo: string, agora = Date.now()): EstadoDoWhatsapp | null {
  if (!token || !segredo) return null;
  const [corpo, sig, sobra] = token.split(".");
  if (!corpo || !sig || sobra !== undefined) return null;
  const esperada = assina(corpo, segredo);
  const recebida = Buffer.from(sig, "base64url");
  if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) return null;
  try {
    const e = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as Partial<EstadoDoWhatsapp>;
    if (typeof e.tenantId !== "string" || typeof e.userId !== "string" || typeof e.numeroId !== "string") return null;
    if (typeof e.exp !== "number" || e.exp < agora) return null;
    return { tenantId: e.tenantId, userId: e.userId, numeroId: e.numeroId, exp: e.exp };
  } catch {
    return null;
  }
}

/**
 * O segredo do endereço de aviso do WhatsApp, derivado do `AUTH_SECRET`: sem variável nova e diferente do segredo do
 * Instagram, para a assinatura de um não valer no outro. Trocar o `AUTH_SECRET` troca este; a conferência do cron acerta.
 */
export function segredoDoAviso(segredo: string): string {
  if (!segredo) throw new Error("Segredo do aviso ausente.");
  return createHmac("sha256", segredo).update("whatsapp-aviso-webhook.v1").digest("hex");
}
