import "server-only";

import { tokenDeAcesso } from "@/lib/google/conta-de-servico";

/**
 * Data Manager API do Google (`events:ingest`): manda ao Google Ads a conversão de uma conversa do chat.
 * Só o identificador do clique (gclid), o id da conversa e a hora saem: nenhum dado da pessoa, nem em hash.
 */

const BASE = "https://datamanager.googleapis.com/v1";
const ENDPOINT = `${BASE}/events:ingest`;
const ENDPOINT_DO_RESULTADO = `${BASE}/requestStatus:retrieve`;
const TEMPO_LIMITE_MS = 8_000;
const TEMPO_LIMITE_DO_PUBLICO_MS = 20_000;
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
  /** `razao`: o código do Google (`ErrorReason`), quando ele o diz. Só letras maiúsculas e `_`: nunca dado. */
  | { ok: false; status: number; erro: string; semToken?: true; razao?: string };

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
export function enviarConversao(c: ConversaoDoGoogle, validateOnly: boolean, deps: DepsDoDataManager = DEPS): Promise<ResultadoDoEnvio> {
  return enviarCorpo(corpoDaConversao(c, validateOnly), [c.gclid, c.conta, c.loginConta, c.conversao], deps);
}

/** Um pedido já montado. `ids`: o que o Google pode repetir na mensagem de erro, e que sai dela. Nunca lança. */
export async function enviarCorpo(corpo: object, ids: readonly (string | null | undefined)[], deps: DepsDoDataManager = DEPS): Promise<ResultadoDoEnvio> {
  const r = await pedir(ENDPOINT, { method: "POST", body: JSON.stringify(corpo) }, ids, deps);
  if (!r.ok) return r;
  const { requestId } = r.json as { requestId?: unknown };
  return { ok: true, requestId: typeof requestId === "string" ? requestId : null };
}

/** O que aconteceu com um pedido aceito: "aceito" não é "contado". Sai uns 30 min depois. Nunca lança. */
export function lerResultado(requestId: string, deps: DepsDoDataManager = DEPS): Promise<{ ok: true; json: unknown } | (ResultadoDoEnvio & { ok: false })> {
  return pedir(`${ENDPOINT_DO_RESULTADO}?requestId=${encodeURIComponent(requestId)}`, { method: "GET" }, [requestId], deps);
}

export type PedidoDePublico = {
  /** Depois de `/v1/`, montado pelo servidor. */
  caminho: string;
  /** Sem corpo é GET. */
  corpo?: object;
  /** Só `userLists` lê a conta gerente no cabeçalho; os outros a levam no destino. */
  loginConta?: string | null;
};
/** Listas de público (`userLists`, `audienceMembers:*`). Um lote de milhares demora mais que uma conversão. Nunca lança. */
export function pedirDePublico(p: PedidoDePublico, ids: readonly (string | null | undefined)[], deps: DepsDoDataManager): Promise<{ ok: true; json: unknown } | (ResultadoDoEnvio & { ok: false })> {
  return pedir(`${BASE}/${p.caminho}`, {
    ...(p.corpo ? { method: "POST", body: JSON.stringify(p.corpo) } : { method: "GET" }),
    ...(p.loginConta ? { cabecalhos: { "login-account": `accountTypes/GOOGLE_ADS/accounts/${p.loginConta}` } } : {}),
    limiteMs: TEMPO_LIMITE_DO_PUBLICO_MS,
  }, ids, deps);
}

const RAZAO = /^[A-Z][A-Z0-9_]{0,99}$/;
/** O motivo vem em `details`: em `reason` (ErrorInfo) ou em cada `fieldViolations` (BadRequest), o mais específico. */
function razaoDoErro(details: unknown): string | null {
  type Detalhe = { reason?: unknown; fieldViolations?: { reason?: unknown }[] };
  const lista = Array.isArray(details) ? (details as (Detalhe | null)[]) : [];
  const razoes = [
    ...lista.flatMap((d) => (Array.isArray(d?.fieldViolations) ? d.fieldViolations.map((v) => v?.reason) : [])),
    ...lista.map((d) => d?.reason),
  ];
  return razoes.find((r): r is string => typeof r === "string" && RAZAO.test(r)) ?? null;
}

async function pedir(
  url: string,
  { cabecalhos, limiteMs, ...init }: { method: "POST" | "GET"; body?: string; cabecalhos?: Record<string, string>; limiteMs?: number },
  ids: readonly (string | null | undefined)[],
  deps: DepsDoDataManager,
): Promise<{ ok: true; json: unknown } | (ResultadoDoEnvio & { ok: false })> {
  try {
    const token = await deps.token();
    if (!token) return { ok: false, status: 0, erro: "sem credencial do Google", semToken: true };
    const r = await deps.fetch(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...cabecalhos },
      signal: AbortSignal.timeout(limiteMs ?? TEMPO_LIMITE_MS),
    });
    const texto = await r.text();
    let json: { error?: { message?: unknown; details?: unknown } } = {};
    try {
      json = (JSON.parse(texto) as typeof json | null) ?? {};
    } catch {
      /* corpo que não é JSON: vale só o status */
    }
    if (!r.ok) {
      // Só a mensagem do Google (JSON); corpo que não é JSON vira o status. O Google repete ids na
      // mensagem: tiramos clique, conta e conversão ANTES de cortar, para nenhum pedaço escapar.
      const msg = typeof json.error?.message === "string" ? json.error.message : "";
      const limpa = ids.reduce<string>((t, v) => (v ? t.split(v).join("[id]") : t), msg);
      const razao = razaoDoErro(json.error?.details);
      return { ok: false, status: r.status, erro: (limpa || `HTTP ${r.status}`).slice(0, MAX_ERRO), ...(razao ? { razao } : {}) };
    }
    return { ok: true, json };
  } catch (e) {
    return { ok: false, status: 0, erro: (e instanceof Error ? e.message : String(e)).slice(0, MAX_ERRO) };
  }
}
