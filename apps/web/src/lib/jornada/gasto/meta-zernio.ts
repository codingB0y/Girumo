import "server-only";

/**
 * Os anúncios da Meta pela Zernio, SÓ LEITURA. A conexão pede `scopes=ads_read` (a própria Zernio recusa escrita por
 * ela) e daqui só saem GET, a criação do perfil da loja e o apagar de uma conexão. Caminhos e campos tirados do SDK
 * oficial (@zernio/node 0.4.482), ainda não vistos numa resposta de verdade. Erro nenhum leva a mensagem do provedor.
 */
import { ZernioError } from "@/lib/ig/transport/types";
import { createZernioTransport } from "@/lib/ig/transport/zernio";

import { LinhaRuim } from "./meta-linhas";

const BASE = "https://zernio.com/api";
const TIMEOUT_MS = 30_000;
/** 3 mil anúncios em 7 dias dão 42 páginas. */
const MAXIMO_DE_PAGINAS = 200;
const NUMEROS = "spend,impressions,clicks";
const CAMPOS = {
  account: NUMEROS,
  ad: `campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,${NUMEROS},actions`,
  campaign: `campaign_id,campaign_name,${NUMEROS},actions`,
};

export type ConexaoDaMeta = { id: string; sadia: boolean };
export type ContaDaMeta = { id: string; nome: string | null; moeda: string | null; fuso: string | null };
/** `parar`: o prazo duro da rodada, conferido entre as páginas. */
export type PedidoDeInsights = { conexao: string; conta: string; nivel: keyof typeof CAMPOS; de: string; ate: string; parar?: () => boolean };

/** A leitura parou pelo prazo: não é erro da conta, e nada dela pode ser gravado. */
export class Interrompido extends Error {
  constructor() {
    super("leitura interrompida pelo prazo");
  }
}

const texto = (v: unknown) => (typeof v === "string" && v ? v : null);
const falhou = (status: number, codigo: string) => new ZernioError(status, "api_error", codigo, null, `Zernio: ${codigo}`);

function lista(r: unknown): Record<string, unknown>[] {
  const l = (r as { accounts?: unknown } | null)?.accounts;
  if (!Array.isArray(l)) throw falhou(502, "accounts_missing");
  return l.map((x) => (x ?? {}) as Record<string, unknown>);
}

export function clienteDeAnuncios(deps: { apiKey: string; fetchImpl?: typeof fetch }) {
  const doFetch = deps.fetchImpl ?? fetch;

  async function chamar(method: "GET" | "DELETE", path: string, query: Record<string, string>): Promise<unknown> {
    if (!deps.apiKey) throw falhou(0, "config_error");
    const url = new URL(`${BASE}/${path}`);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    let res: Response;
    let corpo: string;
    try {
      res = await doFetch(url, { method, headers: { Authorization: `Bearer ${deps.apiKey}`, Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      corpo = await res.text();
    } catch {
      throw falhou(0, "network_error");
    }
    let json: unknown = null;
    try {
      json = corpo ? JSON.parse(corpo) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const codigo = (json as { code?: unknown } | null)?.code;
      throw falhou(res.status, typeof codigo === "string" && /^[\w.-]{1,60}$/.test(codigo) ? codigo : `http_${res.status}`);
    }
    return json;
  }

  /**
   * As conexões do perfil numa plataforma. Toda linha tem de ser da plataforma pedida e do perfil da loja: se o filtro
   * não valer lá, lê-se ou apaga-se o que é de outra loja. Uma fora disso derruba tudo, antes de qualquer apagar.
   */
  async function linhasDoPerfil(perfil: string, platform: string): Promise<Record<string, unknown>[]> {
    const linhas = lista(await chamar("GET", "v1/accounts", { profileId: perfil, platform, adAccountRows: "true" }));
    for (const c of linhas) {
      const dono = typeof c.profileId === "string" ? c.profileId : (c.profileId as { _id?: unknown } | null | undefined)?._id;
      if (c.platform !== platform || dono !== perfil) throw falhou(502, "account_out_of_scope");
    }
    return linhas;
  }

  return {
    /** O perfil da loja na Zernio: o mesmo do Instagram. */
    perfil: (tenantId: string): Promise<string> => createZernioTransport(deps).ensureProfile(tenantId),

    async urlDeConexao(perfil: string, volta: string, reconectar = false): Promise<{ authUrl: string } | { jaConectada: true }> {
      const r = (await chamar("GET", "v1/connect/facebook/ads", {
        profileId: perfil, redirect_url: volta, scopes: "ads_read", welcome: "true", brandName: "Girumo",
        ...(reconectar ? { force: "true" } : {}),
      })) as { authUrl?: unknown; alreadyConnected?: unknown } | null;
      const authUrl = texto(r?.authUrl);
      // O painel faz `location.assign` com isto: só https.
      if (authUrl && URL.canParse(authUrl) && new URL(authUrl).protocol === "https:") return { authUrl };
      if (r?.alreadyConnected === true) return { jaConectada: true };
      throw falhou(502, "auth_url_missing");
    },

    async conexoes(perfil: string): Promise<ConexaoDaMeta[]> {
      return (await linhasDoPerfil(perfil, "metaads")).flatMap((c) => {
        const id = texto(c._id);
        return id ? [{ id, sadia: c.isActive !== false && c.needsReconnection !== true }] : [];
      });
    },

    async contas(conexao: string): Promise<ContaDaMeta[]> {
      return lista(await chamar("GET", "v1/ads/accounts", { accountId: conexao })).flatMap((c) => {
        const id = texto(c.id);
        if (!id || !/^[\w-]{1,64}$/.test(id) || c.selected === false) return [];
        return [{ id, nome: texto(c.name)?.slice(0, 200) ?? null, moeda: texto(c.currency), fuso: texto(c.timezoneName) }];
      });
    },

    /** Todas as linhas do período, uma por dia. Página que sobra lança: a janela é trocada inteira. */
    async insights(p: PedidoDeInsights): Promise<unknown[]> {
      const linhas: unknown[] = [];
      const vistos = new Set<string>();
      let after: string | null = null;
      for (let pagina = 0; pagina < MAXIMO_DE_PAGINAS; pagina++) {
        if (p.parar?.()) throw new Interrompido();
        const r = (await chamar("GET", "v1/ads/insights", {
          accountId: p.conexao, objectId: p.conta, level: p.nivel, fields: CAMPOS[p.nivel], timeIncrement: "1",
          fromDate: p.de, toDate: p.ate, limit: "500", ...(after ? { after } : {}),
        })) as { data?: unknown; paging?: { after?: unknown } } | null;
        if (!Array.isArray(r?.data)) throw new LinhaRuim(Object.keys(r ?? {}).sort());
        linhas.push(...r.data);
        after = texto(r.paging?.after);
        if (!after) return linhas;
        if (vistos.has(after)) break;
        vistos.add(after);
      }
      throw falhou(200, "too_many_pages");
    },

    /** Apaga na Zernio o que este recurso criou no perfil. `purge`: conexão parada na carência ainda é cobrada. */
    async desconectar(perfil: string): Promise<void> {
      // `facebook`: a conexão clássica pode criar essa linha junto, e só este recurso a cria. O Instagram fica.
      const linhas = [...(await linhasDoPerfil(perfil, "metaads")), ...(await linhasDoPerfil(perfil, "facebook"))];
      const ids = linhas.flatMap((c) => texto(c._id) ?? []);
      for (const id of ids) {
        try {
          await chamar("DELETE", `v1/accounts/${encodeURIComponent(id)}`, { purge: "true" });
        } catch (e) {
          if (!(e instanceof ZernioError) || e.status !== 404) throw e;
        }
      }
    },
  };
}
export type ClienteDeAnuncios = ReturnType<typeof clienteDeAnuncios>;
