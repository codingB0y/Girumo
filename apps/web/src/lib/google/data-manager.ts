import "server-only";

import { tokenDeAcesso } from "@/lib/google/conta-de-servico";

/**
 * Data Manager API do Google (`events:ingest`): manda ao Google Ads a conversão de uma conversa do chat.
 * Só o identificador do clique (gclid), o id da conversa e a hora saem: nenhum dado da pessoa, nem em hash.
 */

const ENDPOINT = "https://datamanager.googleapis.com/v1/events:ingest";
const TEMPO_LIMITE_MS = 8_000;
const MAX_ERRO = 300;

export type ConversaoDoGoogle = {
  /** ID da conta do Google Ads (10 dígitos). */
  conta: string;
  /** ID numérico da ação de conversão. */
  conversao: string;
  /** Deduplica com a tag do site: o `event_id` da sessão. */
  transactionId: string;
  quando: Date;
  gclid: string;
  /** Conta gerente por onde o acesso passa (só com a autorização da loja). */
  loginConta?: string | null;
};

/** `semToken`: a chave do Girumo não entrou no Google (nenhum pedido saiu), diferente de rede caída. */
export type ResultadoDoEnvio =
  | { ok: true; requestId: string | null }
  | { ok: false; status: number; erro: string; semToken?: true };

export type DepsDoDataManager = {
  fetch: typeof fetch;
  token: () => Promise<string | null>;
};

const DEPS: DepsDoDataManager = { fetch: (entrada, init) => fetch(entrada, init), token: () => tokenDeAcesso() };

/** Os mesmos `fetch` e endereço, com o token de quem chama (o da loja) no lugar da conta de serviço. */
export const depsComToken = (token: string): DepsDoDataManager => ({ fetch: DEPS.fetch, token: async () => token });

/** Puro: o corpo como o Google recebe. */
export function corpoDaConversao(c: ConversaoDoGoogle, validateOnly: boolean) {
  return {
    destinations: [
      {
        operatingAccount: { accountType: "GOOGLE_ADS", accountId: c.conta },
        ...(c.loginConta ? { loginAccount: { accountType: "GOOGLE_ADS", accountId: c.loginConta } } : {}),
        productDestinationId: c.conversao,
      },
    ],
    events: [
      {
        transactionId: c.transactionId,
        eventTimestamp: c.quando.toISOString(),
        eventSource: "WEB",
        adIdentifiers: { gclid: c.gclid },
      },
    ],
    validateOnly,
  };
}

/** Nunca lança. O erro leva a mensagem do Google (cortada), nunca o token. */
export async function enviarConversao(
  c: ConversaoDoGoogle,
  validateOnly: boolean,
  deps: DepsDoDataManager = DEPS,
): Promise<ResultadoDoEnvio> {
  try {
    const token = await deps.token();
    if (!token) return { ok: false, status: 0, erro: "sem credencial do Google", semToken: true };
    const r = await deps.fetch(ENDPOINT, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(corpoDaConversao(c, validateOnly)),
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    const texto = await r.text();
    let json: { requestId?: unknown; error?: { message?: unknown } } = {};
    try {
      json = JSON.parse(texto) as typeof json;
    } catch {
      /* corpo que não é JSON: vale só o status */
    }
    if (!r.ok) {
      // Só a mensagem do Google (JSON); corpo que não é JSON vira o status. O Google repete ids na
      // mensagem: tiramos clique, conta e conversão ANTES de cortar, para nenhum pedaço escapar.
      const msg = typeof json.error?.message === "string" ? json.error.message : "";
      const limpa = [c.gclid, c.conta, c.loginConta, c.conversao].reduce<string>((t, v) => (v ? t.split(v).join("[id]") : t), msg);
      return { ok: false, status: r.status, erro: (limpa || `HTTP ${r.status}`).slice(0, MAX_ERRO) };
    }
    return { ok: true, requestId: typeof json.requestId === "string" ? json.requestId : null };
  } catch (e) {
    return { ok: false, status: 0, erro: (e instanceof Error ? e.message : String(e)).slice(0, MAX_ERRO) };
  }
}
