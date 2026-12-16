import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { ID_PUBLICO_RE } from "@/lib/chat/schema";
import { resolveSecret } from "@/lib/runtime-secrets";

/**
 * Token do chat do site: prova que a visita recebeu AQUELE roteiro (chat e versão) do documento
 * `/chat/<id>`, e por quanto tempo vale. HMAC-SHA256 no molde de `lib/pages/render-context-core.ts`,
 * com domínio próprio: um token do chat nunca passa por contexto de página, e vice-versa.
 *
 * Não é segredo da loja nem identifica a visita: só amarra as três rotas públicas ao documento.
 */

const DOMINIO = "girumo-chat-token.v1";
const TAMANHO_MAX = 512;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const VERSAO_MAX = 2_147_483_647;

/** Documento publicado: a página do cliente pode ficar aberta o dia inteiro. */
export const VALIDADE_DO_TOKEN_MS = 24 * 60 * 60 * 1000;
/** Conversa de teste (painel). */
export const VALIDADE_DO_TOKEN_DE_TESTE_MS = 30 * 60 * 1000;

export type TokenDoChat = { chat: string; versao: number; teste: boolean };
type Carga = { c: string; v: number; t: 0 | 1; e: number };

function segredo(): string {
  return resolveSecret("AUTH_SECRET", process.env.AUTH_SECRET, process.env.NODE_ENV, "dz-dev-secret-troque-em-producao");
}

function assinatura(carga: string): Buffer {
  return createHmac("sha256", segredo()).update(DOMINIO).update(".").update(carga).digest();
}

function cargaValida(v: unknown): v is Carga {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const c = v as Record<string, unknown>;
  return (
    Object.keys(c).sort().join(",") === "c,e,t,v" &&
    typeof c.c === "string" &&
    ID_PUBLICO_RE.test(c.c) &&
    Number.isInteger(c.v) &&
    (c.v as number) >= 0 &&
    (c.v as number) <= VERSAO_MAX &&
    (c.t === 0 || c.t === 1) &&
    Number.isInteger(c.e) &&
    (c.e as number) > 0
  );
}

export function assinarToken(t: { chat: string; versao: number; teste: boolean; validade: Date }): string {
  const carga: Carga = { c: t.chat, v: t.versao, t: t.teste ? 1 : 0, e: Math.floor(t.validade.getTime() / 1000) };
  if (!cargaValida(carga)) throw new Error("Token do chat inválido.");
  const codificada = Buffer.from(JSON.stringify(carga), "utf8").toString("base64url");
  return `${codificada}.${assinatura(codificada).toString("base64url")}`;
}

/** `null` = forjado, malformado ou vencido. Quem chama ainda confere se o `chat` é o do pedido. */
export function lerToken(token: string, agora: Date = new Date()): TokenDoChat | null {
  if (typeof token !== "string" || token.length === 0 || token.length > TAMANHO_MAX) return null;
  const partes = token.split(".");
  if (partes.length !== 2 || !BASE64URL_RE.test(partes[0]) || !BASE64URL_RE.test(partes[1])) return null;
  try {
    const recebida = Buffer.from(partes[1], "base64url");
    // Base64url não canônico decodifica para os mesmos bytes: só a forma exata passa.
    if (recebida.toString("base64url") !== partes[1]) return null;
    const esperada = assinatura(partes[0]);
    if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) return null;
    const carga: unknown = JSON.parse(Buffer.from(partes[0], "base64url").toString("utf8"));
    if (!cargaValida(carga)) return null;
    if (carga.e * 1000 <= agora.getTime()) return null;
    return { chat: carga.c, versao: carga.v, teste: carga.t === 1 };
  } catch {
    return null;
  }
}
