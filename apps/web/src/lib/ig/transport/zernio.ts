import "server-only";

import { ZernioError, type ConversationMessageInput, type EnvioFeito, type MediaMessageInput, type PrivateReplyInput, type PublicReplyInput, type Transport, type ZernioAccount } from "./types";

const BASE_URL = "https://zernio.com/api";
/** A Zernio espera nosso 2xx em 5 s; o envio dela tem que caber antes disso. */
const TIMEOUT_MS = 4_000;
/**
 * Foto e vídeo saem depois do ack: cabe o tempo de a Zernio baixar e o Instagram aceitar o arquivo (até 25 MB).
 * Vídeo de 7 a 9 MB levou até 34 s em dezembro; desistir antes não cancela o envio, só põe a mensagem seguinte na frente dele.
 */
const TIMEOUT_DA_MIDIA_MS = 60_000;
/** Quem apaga de vez é o admin, com o histórico junto: ninguém espera um ack. */
const TIMEOUT_DO_APAGAR_MS = 15_000;

type Chamada = { method: "GET" | "POST" | "DELETE"; path: string; query?: Record<string, string>; body?: unknown; idempotencyKey?: string; timeoutMs?: number };

/** `data.messageId` do envio; qualquer outro formato de resposta vira `null`, nunca erro (a mensagem já saiu). */
function idDaMensagem(r: unknown): EnvioFeito {
  const id = (r as { data?: { messageId?: unknown } } | null)?.data?.messageId;
  return { messageId: typeof id === "string" && id ? id : null };
}

export function createZernioTransport(deps: { apiKey: string; fetchImpl?: typeof fetch; baseUrl?: string }): Transport {
  const doFetch = deps.fetchImpl ?? fetch;
  const base = (deps.baseUrl ?? BASE_URL).replace(/\/+$/, "");

  async function call<T>(c: Chamada): Promise<T> {
    if (!deps.apiKey) throw new ZernioError(0, "config_error", "zernio_api_key_missing", null, "ZERNIO_API_KEY ausente.");
    const url = new URL(`${base}/${c.path}`);
    for (const [k, v] of Object.entries(c.query ?? {})) url.searchParams.set(k, v);
    const headers: Record<string, string> = { Authorization: `Bearer ${deps.apiKey}`, Accept: "application/json" };
    if (c.body !== undefined) headers["Content-Type"] = "application/json";
    if (c.idempotencyKey) headers["Idempotency-Key"] = c.idempotencyKey;
    let res: Response;
    let texto: string;
    try {
      res = await doFetch(url, { method: c.method, headers, body: c.body === undefined ? undefined : JSON.stringify(c.body), signal: AbortSignal.timeout(c.timeoutMs ?? TIMEOUT_MS) });
      // Dentro do try: o prazo também pode estourar no meio do corpo.
      texto = await res.text();
    } catch (e) {
      // Nunca inclui a URL nem a chave na mensagem.
      throw new ZernioError(0, "network_error", "network_error", null, e instanceof Error ? e.message : "rede");
    }
    let json: unknown = null;
    try {
      json = texto ? JSON.parse(texto) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const env = (json ?? {}) as { error?: string; type?: string; code?: string; details?: Record<string, unknown> };
      throw new ZernioError(res.status, env.type ?? "api_error", env.code ?? `http_${res.status}`, env.details ?? null, env.error ?? `Zernio respondeu ${res.status}.`);
    }
    return json as T;
  }

  const seg = encodeURIComponent;

  return {
    async ensureProfile(name) {
      try {
        const r = await call<{ profile?: { _id?: string } }>({ method: "POST", path: "v1/profiles", body: { name } });
        if (!r.profile?._id) throw new ZernioError(502, "api_error", "profile_without_id", null, "Perfil sem id.");
        return r.profile._id;
      } catch (e) {
        const existente = e instanceof ZernioError && e.status === 409 ? e.details?.existingProfileId : undefined;
        if (typeof existente === "string" && existente) return existente;
        throw e;
      }
    },
    async connectUrl(profileId, redirectUrl) {
      const r = await call<{ authUrl?: string }>({ method: "GET", path: "v1/connect/instagram", query: { profileId, redirect_url: redirectUrl, scopes: "comments,messaging" } });
      // O painel faz `location.assign` com isto: só https, nunca `javascript:` e afins.
      if (!r.authUrl || !URL.canParse(r.authUrl) || new URL(r.authUrl).protocol !== "https:") throw new ZernioError(502, "api_error", "auth_url_missing", null, "Resposta sem authUrl https.");
      return r.authUrl;
    },
    async listAccounts(profileId) {
      const r = await call<{ accounts?: Array<{ _id: string; username?: string; isActive?: boolean; needsReconnection?: boolean }> }>({ method: "GET", path: "v1/accounts", query: { profileId, platform: "instagram" } });
      return (r.accounts ?? []).map<ZernioAccount>((a) => ({ id: a._id, username: a.username ?? "", isActive: a.isActive === true, needsReconnection: a.needsReconnection === true }));
    },
    async deleteAccount(accountId, deVez = false) {
      try {
        const r = await call<{ purged?: boolean } | null>({
          method: "DELETE",
          path: `v1/accounts/${seg(accountId)}`,
          ...(deVez && { query: { purge: "true" }, timeoutMs: TIMEOUT_DO_APAGAR_MS }),
        });
        // Religada entre o pedido e o apagar: continua viva.
        if (deVez && r?.purged === false) throw new ZernioError(409, "api_error", "account_not_purged", null, "A conta continua na Zernio.");
      } catch (e) {
        if (!(e instanceof ZernioError) || e.status !== 404) throw e;
      }
    },
    async privateReply(i: PrivateReplyInput) {
      return idDaMensagem(await call({ method: "POST", path: `v1/inbox/comments/${seg(i.platformPostId)}/${seg(i.commentId)}/private-reply`, body: { accountId: i.accountId, message: i.message, ...(i.quickReplies?.length ? { quickReplies: i.quickReplies } : {}) }, idempotencyKey: i.idempotencyKey }));
    },
    async publicReply(i: PublicReplyInput) {
      await call({ method: "POST", path: `v1/inbox/comments/${seg(i.platformPostId)}`, body: { accountId: i.accountId, message: i.message, commentId: i.commentId }, idempotencyKey: i.idempotencyKey });
    },
    async sendMessage(i: ConversationMessageInput) {
      // quickReplies: o formato do item não é documentado pela Zernio; { title, payload } é o mais provável (Meta quick_replies).
      return idDaMensagem(await call({ method: "POST", path: `v1/inbox/conversations/${seg(i.conversationId)}/messages`, body: { accountId: i.accountId, message: i.message, ...(i.buttons?.length ? { buttons: i.buttons } : {}), ...(i.quickReplies?.length ? { quickReplies: i.quickReplies } : {}) }, idempotencyKey: i.idempotencyKey }));
    },
    async sendMedia(i: MediaMessageInput) {
      return idDaMensagem(await call({ method: "POST", path: `v1/inbox/conversations/${seg(i.conversationId)}/messages`, body: { accountId: i.accountId, attachmentUrl: i.attachmentUrl, attachmentType: i.attachmentType }, idempotencyKey: i.idempotencyKey, timeoutMs: TIMEOUT_DA_MIDIA_MS }));
    },
    async followStatus(accountId, userId) {
      // refresh: sem ele a resposta atrasa cerca de 1 minuto, e quem acabou de seguir sairia como "não segue".
      const r = await call<{ isFollower?: boolean | null } | null>({ method: "GET", path: `v1/accounts/${seg(accountId)}/follow-status/${seg(userId)}`, query: { refresh: "true" } });
      return typeof r?.isFollower === "boolean" ? r.isFollower : null;
    },
  };
}
