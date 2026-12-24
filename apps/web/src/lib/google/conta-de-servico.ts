import "server-only";

import { createSign } from "node:crypto";

/**
 * Conta de serviço do Girumo para a Data Manager API do Google. Cada loja adiciona o e-mail dela como
 * usuária da conta de Google Ads. A chave vem só da variável de ambiente e nunca sai daqui: nem em log,
 * nem em erro, nem em resposta.
 */

export const VARIAVEL_DA_CONTA = "GOOGLE_ADS_SERVICE_ACCOUNT_JSON";
const ESCOPO_ENVIO = "https://www.googleapis.com/auth/datamanager";
/** Ler o Search Console, e só ler. */
export const ESCOPO_BUSCA = "https://www.googleapis.com/auth/webmasters.readonly";
const ENDPOINT_DO_TOKEN = "https://oauth2.googleapis.com/token";
const TEMPO_LIMITE_MS = 5_000;
const FOLGA_MS = 60_000;

export type ContaDeServico = { email: string; chavePrivada: string };

/** O JSON da chave, cru ou em base64. `null` quando ausente ou inválido. */
export function contaDeServico(env: Record<string, string | undefined> = process.env): ContaDeServico | null {
  const bruto = env[VARIAVEL_DA_CONTA]?.trim();
  if (!bruto) return null;
  const texto = bruto.startsWith("{") ? bruto : Buffer.from(bruto, "base64").toString("utf8");
  try {
    const j: unknown = JSON.parse(texto);
    if (!j || typeof j !== "object") return null;
    const { client_email: email, private_key: chave } = j as Record<string, unknown>;
    if (typeof email !== "string" || !email || typeof chave !== "string" || !chave.includes("PRIVATE KEY")) return null;
    return { email, chavePrivada: chave };
  } catch {
    return null;
  }
}

export type DepsDoToken = {
  fetch: typeof fetch;
  agora: () => number;
  conta: ContaDeServico | null;
};

const DEPS = (): DepsDoToken => ({ fetch, agora: () => Date.now(), conta: contaDeServico() });

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

function assertiva(conta: ContaDeServico, escopo: string, agoraMs: number): string {
  const iat = Math.floor(agoraMs / 1000);
  const cabecalho = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: conta.email, scope: escopo, aud: ENDPOINT_DO_TOKEN, iat, exp: iat + 3600 }));
  const assinatura = createSign("RSA-SHA256").update(`${cabecalho}.${claims}`).sign(conta.chavePrivada);
  return `${cabecalho}.${claims}.${b64url(assinatura)}`;
}

/**
 * Devolve uma função que entrega o token de acesso, guardado em memória até 60 s antes de vencer.
 * Devolve `null` (nunca lança, nunca escreve o motivo) se não há credencial ou o Google recusou.
 */
export function criarTokenDeAcesso(escopo = ESCOPO_ENVIO): (deps?: DepsDoToken) => Promise<string | null> {
  let guardado: { token: string; venceEm: number } | null = null;
  return async (deps = DEPS()) => {
    try {
      const agora = deps.agora();
      if (guardado && agora < guardado.venceEm - FOLGA_MS) return guardado.token;
      if (!deps.conta) return null;
      const r = await deps.fetch(ENDPOINT_DO_TOKEN, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion: assertiva(deps.conta, escopo, agora),
        }).toString(),
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
      if (!r.ok) return null;
      const j = (await r.json()) as { access_token?: unknown; expires_in?: unknown };
      if (typeof j.access_token !== "string" || !j.access_token) return null;
      const dura = typeof j.expires_in === "number" && j.expires_in > 0 ? j.expires_in : 3600;
      guardado = { token: j.access_token, venceEm: agora + dura * 1000 };
      return guardado.token;
    } catch {
      return null;
    }
  };
}

/** Os tokens do processo: um cache por escopo, para todas as lojas (a conta de serviço é a mesma). */
export const tokenDeAcesso = criarTokenDeAcesso();
export const tokenDaBusca = criarTokenDeAcesso(ESCOPO_BUSCA);
