import "server-only";

/**
 * Os públicos da Meta pela Zernio: o único arquivo que ESCREVE nos anúncios da loja (o do gasto, `gasto/meta-zernio.ts`, só lê,
 * e assim continua). Caminhos e campos do SDK oficial (@zernio/node 0.4.485), ainda não vistos numa resposta de verdade.
 * Nenhum erro leva a mensagem do provedor, que pode repetir o que foi mandado: só códigos.
 */
import { clienteDeAnuncios } from "@/lib/jornada/gasto/meta-zernio";
import { ZernioError } from "@/lib/ig/transport/types";

import type { LinhaDaZernio } from "./meta-forma";

const BASE = "https://zernio.com/api";
/** Curto o bastante para o pedido no ar no fim da rodada, e a leitura depois dele, caberem na folga do cron. */
const TIMEOUT_MS = 25_000;

/** `meta`: o código e o subcódigo da Meta, quando foi ela que recusou. */
export type FalhaDaZernio = { ok: false; status: number; codigo: string; meta: { codigo: number | null; sub: number | null } | null };
export type RespostaDaZernio = { ok: true; json: unknown } | FalhaDaZernio;

const CODIGO = /^[\w.-]{1,60}$/;
const inteiro = (v: unknown): number | null => (/^\d{1,10}$/.test(String(v ?? "")) ? Number(v) : null);

export function clienteDePublicos(deps: { apiKey: string; fetchImpl?: typeof fetch }) {
  const doFetch = deps.fetchImpl ?? fetch;
  const leitura = clienteDeAnuncios(deps);

  async function chamar(method: "GET" | "POST" | "DELETE", path: string, p: { query?: Record<string, string>; corpo?: object } = {}): Promise<RespostaDaZernio> {
    if (!deps.apiKey) return { ok: false, status: 0, codigo: "config_error", meta: null };
    const url = new URL(`${BASE}/${path}`);
    for (const [k, v] of Object.entries(p.query ?? {})) url.searchParams.set(k, v);
    let res: Response;
    let texto: string;
    try {
      res = await doFetch(url, {
        method,
        headers: { Authorization: `Bearer ${deps.apiKey}`, Accept: "application/json", ...(p.corpo ? { "Content-Type": "application/json" } : {}) },
        ...(p.corpo ? { body: JSON.stringify(p.corpo) } : {}),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      texto = await res.text();
    } catch {
      return { ok: false, status: 0, codigo: "network_error", meta: null };
    }
    let json: unknown = null;
    try {
      json = texto ? JSON.parse(texto) : null;
    } catch {
      json = null;
    }
    if (res.ok) return { ok: true, json };
    const e = json as { code?: unknown; platformError?: unknown } | null;
    const daMeta = typeof e?.platformError === "object" && e.platformError !== null ? (e.platformError as { code?: unknown; error_subcode?: unknown }) : null;
    return {
      ok: false,
      status: res.status,
      codigo: typeof e?.code === "string" && CODIGO.test(e.code) ? e.code : `http_${res.status}`,
      meta: daMeta ? { codigo: inteiro(daMeta.code), sub: inteiro(daMeta.error_subcode) } : null,
    };
  }

  const publico = (lista: string) => `v1/ads/audiences/${encodeURIComponent(lista)}`;

  return {
    conexoes: leitura.conexoes,
    contas: leitura.contas,

    /**
     * Conectar de novo, agora com escrita, no mesmo perfil. `ads_only` pede só as permissões de anúncio; a Zernio o recusa (409)
     * quando o Facebook deste perfil já faz mais que isso, e aí vale `ads`, que aproveita o acesso que já existe.
     */
    async urlDeConexao(perfil: string, volta: string): Promise<{ authUrl: string } | { jaConectada: true }> {
      const base = { profileId: perfil, redirect_url: volta, welcome: "true", brandName: "Girumo" };
      let r = await chamar("GET", "v1/connect/facebook/ads", { query: { ...base, scopes: "ads_only", force: "true" } });
      if (!r.ok && r.status === 409) r = await chamar("GET", "v1/connect/facebook/ads", { query: { ...base, scopes: "ads" } });
      if (!r.ok) throw new ZernioError(r.status, "api_error", r.codigo, null, `Zernio: ${r.codigo}`);
      const { authUrl, alreadyConnected } = (r.json ?? {}) as { authUrl?: unknown; alreadyConnected?: unknown };
      // O painel faz `location.assign` com isto: só https.
      if (typeof authUrl === "string" && URL.canParse(authUrl) && new URL(authUrl).protocol === "https:") return { authUrl };
      if (alreadyConnected === true) return { jaConectada: true };
      throw new ZernioError(502, "api_error", "auth_url_missing", null, "Zernio: auth_url_missing");
    },

    listar: (conexao: string, conta: string) => chamar("GET", "v1/ads/audiences", { query: { accountId: conexao, adAccountId: conta, type: "customer_list" } }),
    criar: (conexao: string, conta: string, nome: string) =>
      chamar("POST", "v1/ads/audiences", {
        corpo: { accountId: conexao, adAccountId: conta, name: nome, description: "Mantida pela Girumo. Atualizada todo dia.", type: "customer_list", customerFileSource: "USER_PROVIDED_ONLY" },
      }),
    ler: (lista: string) => chamar("GET", publico(lista)),
    incluir: (lista: string, users: readonly LinhaDaZernio[]) => chamar("POST", `${publico(lista)}/users`, { corpo: { users } }),
    /** A Meta aplica depois: o tamanho não cai na hora. */
    tirar: (lista: string, users: readonly LinhaDaZernio[]) => chamar("DELETE", `${publico(lista)}/users`, { corpo: { users } }),
  };
}
export type ClienteDePublicos = ReturnType<typeof clienteDePublicos>;
