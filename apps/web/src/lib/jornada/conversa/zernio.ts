import "server-only";

/**
 * O WhatsApp do atendimento pela Zernio: conectar, conferir, desligar e receber aviso. Só fala com os caminhos de
 * `PERMITIDOS`; nenhum deles manda mensagem, e um caminho novo só passa se entrar na lista (o teste confere). Nomes tirados
 * do SDK oficial (@zernio/node 0.4.483), ainda não vistos numa resposta de verdade. Erro nenhum leva a mensagem do provedor
 * nem o endereço chamado.
 */
import { ZernioError } from "@/lib/ig/transport/types";
import { chaveDoTelefone } from "@/lib/pages/phone";

const V1 = "https://zernio.com/api/v1";
/** A API nova: só para o que a v1 não tem. */
const V2 = "https://api.zernio.com/v2";
const TIMEOUT_MS = 15_000;

type Metodo = "GET" | "POST" | "PUT" | "DELETE";
export const PERMITIDOS: readonly (readonly [Metodo, RegExp])[] = [
  ["POST", /^v1\/profiles$/],
  ["GET", /^v1\/profiles\/[\w-]{1,64}$/],
  ["PUT", /^v1\/profiles\/[\w-]{1,64}$/],
  ["GET", /^v1\/connect\/whatsapp$/],
  ["GET", /^v1\/accounts$/],
  ["GET", /^v1\/accounts\/[\w-]{1,64}\/health$/],
  ["DELETE", /^v1\/accounts\/[\w-]{1,64}$/],
  ["GET", /^v1\/webhooks\/settings$/],
  ["POST", /^v1\/webhooks\/settings$/],
  ["PUT", /^v1\/webhooks\/settings$/],
  ["POST", /^v2\/conversations\/purge$/],
];

export const EVENTOS_DO_AVISO = ["message.received", "message.sent", "account.connected", "account.disconnected"] as const;

export type ContaDoWhatsapp = {
  id: string;
  sadia: boolean;
  /** A chave (DDD + 8 finais) do número que entrou; `null` se a Zernio não disse. */
  chave: string | null;
};
export type SaudeDaConta = {
  /** `null`: a Meta não respondeu à Zernio, e isso não prova nada. */
  conexao: "ligada" | "desligada" | null;
  semAviso: boolean;
  outroProvedor: boolean;
  historicoVeio: boolean;
};
export type EnderecoDeAviso = { id: string; nome: string; url: string; ativo: boolean; eventos: string[]; perfis: string[] };
export type PedidoDeAviso = { nome: string; url: string; segredo: string; perfis: string[] };

type Solto = Record<string, unknown>;
const objeto = (v: unknown): Solto => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Solto) : {});
const texto = (v: unknown) => (typeof v === "string" && v ? v : null);
const textos = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const ehId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,64}$/.test(v);
const falhou = (status: number, codigo: string, detalhes: Solto | null = null) => new ZernioError(status, "api_error", codigo, detalhes, `Zernio: ${codigo}`);

/** A chave volta a ser número: celular (o primeiro dos 8 vai de 6 a 9) ganha o nono dígito. */
export function e164DaChave(chave: string): string {
  const oito = chave.slice(2);
  return `+55${chave.slice(0, 2)}${/^[6-9]/.test(oito) ? "9" : ""}${oito}`;
}

export function clienteDoWhatsapp(deps: { apiKey: string; fetchImpl?: typeof fetch }) {
  const doFetch = deps.fetchImpl ?? fetch;

  async function chamar(metodo: Metodo, caminho: string, o: { query?: Record<string, string>; corpo?: unknown; chave?: string } = {}): Promise<unknown> {
    if (!PERMITIDOS.some(([m, c]) => m === metodo && c.test(caminho))) throw falhou(0, "path_not_allowed");
    if (!deps.apiKey) throw falhou(0, "config_error");
    const url = new URL(caminho.startsWith("v2/") ? `${V2}/${caminho.slice(3)}` : `${V1}/${caminho.slice(3)}`);
    for (const [k, v] of Object.entries(o.query ?? {})) url.searchParams.set(k, v);
    const headers: Record<string, string> = { Authorization: `Bearer ${deps.apiKey}`, Accept: "application/json" };
    if (o.corpo !== undefined) headers["Content-Type"] = "application/json";
    if (o.chave) headers["Idempotency-Key"] = o.chave;
    let res: Response;
    let cru: string;
    try {
      res = await doFetch(url, { method: metodo, headers, body: o.corpo === undefined ? undefined : JSON.stringify(o.corpo), signal: AbortSignal.timeout(TIMEOUT_MS) });
      cru = await res.text();
    } catch {
      throw falhou(0, "network_error");
    }
    let json: unknown = null;
    try {
      json = cru ? JSON.parse(cru) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const { code, details } = objeto(json);
      const existente = objeto(details).existingProfileId;
      throw falhou(
        res.status,
        typeof code === "string" && /^[\w.-]{1,60}$/.test(code) ? code : `http_${res.status}`,
        ehId(existente) ? { existingProfileId: existente } : null,
      );
    }
    return json;
  }

  const soIdentificadores = (perfil: unknown) => objeto(perfil).contentRetention === "none";
  /** GET e PUT devolvem o perfil solto ou dentro de `profile`. */
  const perfilDe = (r: unknown) => objeto(r).profile ?? r;

  /** O perfil já existe: confere o modo e acerta. Se a Zernio não aceitar, a conexão não segue. */
  async function garantirRetencao(perfil: string): Promise<void> {
    if (soIdentificadores(perfilDe(await chamar("GET", `v1/profiles/${perfil}`)))) return;
    await chamar("PUT", `v1/profiles/${perfil}`, { corpo: { contentRetention: "none" } });
    if (!soIdentificadores(perfilDe(await chamar("GET", `v1/profiles/${perfil}`)))) throw falhou(502, "retention_refused");
  }

  /** Falso só com a Zernio dizendo que o perfil não existe (alguém o apagou no painel dela). */
  async function perfilExiste(perfil: string): Promise<boolean> {
    try {
      await chamar("GET", `v1/profiles/${perfil}`);
      return true;
    } catch (e) {
      if (e instanceof ZernioError && e.status === 404) return false;
      throw e;
    }
  }

  /**
   * Toda linha tem de ser do WhatsApp e do perfil pedido: uma fora disso derruba tudo, antes de qualquer apagar. Perfil que
   * não existe mais não tem conta: sem isto, o número dele nunca mais sairia da tela.
   */
  async function contas(perfil: string): Promise<ContaDoWhatsapp[]> {
    let r: unknown;
    try {
      r = await chamar("GET", "v1/accounts", { query: { profileId: perfil, platform: "whatsapp" } });
    } catch (e) {
      if (!(e instanceof ZernioError) || e.status < 400 || e.status >= 500 || (await perfilExiste(perfil))) throw e;
      return [];
    }
    const lista = objeto(r).accounts;
    if (!Array.isArray(lista)) throw falhou(502, "accounts_missing");
    return lista.map((x) => {
      const c = objeto(x);
      const dono = typeof c.profileId === "string" ? c.profileId : objeto(c.profileId)._id;
      if (c.platform !== "whatsapp" || dono !== perfil || !ehId(c._id)) throw falhou(502, "account_out_of_scope");
      return {
        id: c._id,
        sadia: c.isActive === true && c.needsReconnection !== true,
        chave: chaveDoTelefone(texto(objeto(c.metadata).displayPhoneNumber)) ?? chaveDoTelefone(texto(c.username)),
      };
    });
  }

  async function apagarConta(conta: string): Promise<void> {
    try {
      // `purge`: conta parada na carência ainda é cobrada, e o histórico ficaria 30 dias lá.
      const r = objeto(await chamar("DELETE", `v1/accounts/${conta}`, { query: { purge: "true" } }));
      // Religada entre o pedido e o apagar: continua viva e cobrada.
      if (r.purged === false) throw falhou(409, "account_not_purged");
    } catch (e) {
      if (!(e instanceof ZernioError) || e.status !== 404) throw e;
    }
  }

  return {
    /** O perfil DESTE número (a Zernio aceita um WhatsApp por perfil), que nasce guardando só identificadores. */
    async perfil(tenantId: string, chave: string): Promise<string> {
      let perfil: unknown;
      try {
        const criado = perfilDe(await chamar("POST", "v1/profiles", { corpo: { name: `whatsapp-${tenantId}-${chave}`, contentRetention: "none" } }));
        perfil = objeto(criado)._id;
        if (ehId(perfil) && soIdentificadores(criado)) return perfil;
      } catch (e) {
        perfil = e instanceof ZernioError && e.status === 409 ? e.details?.existingProfileId : undefined;
        if (!ehId(perfil)) throw e;
      }
      if (!ehId(perfil)) throw falhou(502, "profile_without_id");
      await garantirRetencao(perfil);
      return perfil;
    },

    /** `jaLigada`: a Zernio reativou a conta que existia, sem mandar ninguém para a página. */
    async urlDeConexao(perfil: string, volta: string, chave: string, loja: string): Promise<{ authUrl: string } | { jaLigada: true }> {
      const r = objeto(
        await chamar("GET", "v1/connect/whatsapp", {
          query: {
            profileId: perfil, redirect_url: volta, onboarding: "business_app", signup: "hosted", language: "pt-BR",
            brandName: (loja ? `Girumo · ${loja}` : "Girumo").slice(0, 60).trim(), expectedPhoneNumber: e164DaChave(chave),
          },
        }),
      );
      const authUrl = texto(r.authUrl);
      if (!authUrl) return { jaLigada: true };
      // O painel faz `location.assign` com isto: só https.
      if (!URL.canParse(authUrl) || new URL(authUrl).protocol !== "https:") throw falhou(502, "auth_url_invalid");
      return { authUrl };
    },

    contas,
    apagarConta,
    perfilExiste,

    async saude(conta: string): Promise<SaudeDaConta> {
      const r = objeto(await chamar("GET", `v1/accounts/${conta}/health`));
      const p = objeto(r.platformConnection);
      return {
        conexao: p.status === "connected" ? "ligada" : p.status === "disconnected" ? "desligada" : null,
        semAviso: p.inboundWebhookSubscribed === false,
        outroProvedor: p.movedToAnotherProvider === true,
        historicoVeio: objeto(r.coexistenceHistorySync).status === "imported",
      };
    },

    /** Apaga na Zernio as conversas guardadas desta conta, e só dela. Nada é apagado no aplicativo. */
    async apagarHistorico(conta: string, repeticao: string): Promise<void> {
      if (!ehId(conta)) throw falhou(0, "account_missing");
      await chamar("POST", "v2/conversations/purge", { corpo: { confirm: true, accountId: conta }, chave: repeticao });
    },

    /** Apaga tudo o que este número criou. */
    async desligar(perfil: string): Promise<void> {
      for (const c of await contas(perfil)) await apagarConta(c.id);
    },

    async enderecosDeAviso(): Promise<EnderecoDeAviso[]> {
      const lista = objeto(await chamar("GET", "v1/webhooks/settings")).webhooks;
      if (!Array.isArray(lista)) throw falhou(502, "webhooks_missing");
      return lista.flatMap((x) => {
        const w = objeto(x);
        const url = texto(w.url);
        if (!ehId(w._id) || !url) return [];
        return [{ id: w._id, nome: texto(w.name) ?? "", url, ativo: w.isActive === true, eventos: textos(w.events), perfis: textos(w.profileIds) }];
      });
    },

    async criarEnderecoDeAviso(p: PedidoDeAviso): Promise<void> {
      await chamar("POST", "v1/webhooks/settings", { corpo: corpoDoAviso(p) });
    },

    async acertarEnderecoDeAviso(id: string, p: PedidoDeAviso): Promise<void> {
      await chamar("PUT", "v1/webhooks/settings", { corpo: { webhookId: id, ...corpoDoAviso(p) } });
    },
  };
}
export type ClienteDoWhatsapp = ReturnType<typeof clienteDoWhatsapp>;

function corpoDoAviso(p: PedidoDeAviso) {
  // Lista vazia, na Zernio, quer dizer "todos": viriam os directs do Instagram de todas as lojas.
  if (p.perfis.length === 0) throw falhou(0, "webhook_without_profiles");
  return { name: p.nome, url: p.url, secret: p.segredo, events: EVENTOS_DO_AVISO, isActive: true, profileIds: p.perfis };
}
