import "server-only";

import { depsComToken, pedirDePublico, type PedidoDePublico, type ResultadoDoEnvio } from "@/lib/google/data-manager";
import { ErroGoogleAds, pesquisar } from "@/lib/google-ads/api";
import { tokenDaLoja } from "@/lib/google-ads/token";
import { telefonesParaGoogle } from "@/lib/jornada/conversoes/google";
import { marcarReautorizar } from "@/lib/stores/googleads-conexoes";

import type { Acesso, Destino, FalhaDoDestino, ResultadoDoPedido } from "./destino";
import type { Liberada } from "./regra";

/**
 * Listas de clientes no Google Ads, pelo Data Manager, com a conexão que a loja já fez. "Aceito" não é "processado": o
 * resultado sai depois, em `requestStatus:retrieve`.
 */

const DIA_MS = 24 * 3_600_000;
/** O teto do Google é 540 dias. Menos que isso de propósito: se a Girumo parar de mandar, a lista se esvazia sozinha. */
const PERMANENCIA_DIAS = 180;
const RENOVAR_DIAS = 150;
const MAX_IDENTIFICADORES = 10;
/** A cota (300 por minuto, 100 mil por dia) é do projeto inteiro, e as conversões também a gastam. */
const PEDIDOS_POR_RODADA = 200;
const ID_DA_LISTA = /^\d{1,20}$/;
const RECONECTAR = new Set(["sem_conexao", "reautorizar"]);

/** Um por rodada, de todas as lojas: o 429 de uma vale para as outras. */
export type Freio = { pedidos: number; parado: boolean };
export type AcessoAoGoogle = Acesso & { tenantId: string; token: string; loginConta: string | null; selo: string };

export const DEPS_DO_GOOGLE = {
  token: (tenantId: string) => tokenDaLoja(tenantId),
  pedir: (p: PedidoDePublico, ids: readonly string[], token: string) => pedirDePublico(p, ids, depsComToken(token)),
  pesquisar,
  marcarReautorizar,
  agora: () => new Date(),
};
export type DepsDoGoogle = typeof DEPS_DO_GOOGLE;

const falha = (tipo: FalhaDoDestino["tipo"], codigo: string): FalhaDoDestino => ({ ok: false, tipo, codigo });

/** `ph:<hash>` → como o Google o recebe. */
function identificador(h: string): { emailAddress: string } | { phoneNumber: string } {
  const valor = h.slice(3);
  return h.startsWith("em:") ? { emailAddress: valor } : { phoneNumber: valor };
}

/** O telefone primeiro: é por ele que quem está no grupo é reconhecido, e só dez cabem. */
export function hashesParaGoogle(p: Pick<Liberada, "telefones" | "emails">): { vao: string[]; dela: string[] } {
  const dela = [...telefonesParaGoogle(p.telefones).map((h) => `ph:${h}`), ...[...new Set(p.emails)].map((h) => `em:${h}`)];
  return { vao: dela.slice(0, MAX_IDENTIFICADORES), dela };
}

const membro = (hashes: readonly string[], consentiu = false) => ({
  // `compositeData` é o que o Google recomenda no lugar de `userData`.
  compositeData: { userData: { userIdentifiers: hashes.map(identificador) } },
  ...(consentiu ? { consent: { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" } } : {}),
});

const destinations = (a: AcessoAoGoogle, lista: string) => [
  {
    operatingAccount: { accountType: "GOOGLE_ADS", accountId: a.conta },
    ...(a.loginConta ? { loginAccount: { accountType: "GOOGLE_ADS", accountId: a.loginConta } } : {}),
    productDestinationId: lista,
  },
];

export const corpoDaInclusao = (a: AcessoAoGoogle, lista: string, pessoas: readonly Liberada[]) => ({
  destinations: destinations(a, lista),
  audienceMembers: pessoas.map((p) => membro(hashesParaGoogle(p).vao, p.consentiu)),
  encoding: "HEX",
  // A loja aceitou (`consent.termos_google_em`): sem isso a rodada não chega aqui.
  termsOfService: { customerMatchTermsOfServiceStatus: "ACCEPTED" },
  validateOnly: false,
});

export const corpoDaSaida = (a: AcessoAoGoogle, lista: string, hashes: readonly (readonly string[])[]) => ({
  destinations: destinations(a, lista),
  audienceMembers: hashes.map((h) => membro(h)),
  encoding: "HEX",
  validateOnly: false,
});

export const corpoDaLista = (nome: string) => ({
  displayName: nome,
  description: "Mantida pela Girumo. Atualizada todo dia.",
  membershipStatus: "OPEN",
  membershipDuration: `${PERMANENCIA_DIAS * 86_400}s`,
  ingestedUserListInfo: { uploadKeyTypes: ["CONTACT_ID"], contactIdInfo: { dataSourceType: "DATA_SOURCE_TYPE_FIRST_PARTY" } },
});

const RAZAO = /^[A-Z][A-Z0-9_]{0,99}$/;
const FAIXA = /^MATCH_RATE_RANGE_(\d{1,3})_TO_\d{1,3}$/;

/** A faixa mora num objeto cujo nome depende do tipo de dado mandado. */
function acharFaixa(v: unknown, fundo = 0): number | null {
  if (typeof v !== "object" || v === null || fundo > 6) return null;
  for (const [chave, valor] of Object.entries(v)) {
    if (chave === "uploadMatchRateRange" && typeof valor === "string") {
      if (valor === "MATCH_RATE_RANGE_LESS_THAN_20") return 0;
      const piso = Number(FAIXA.exec(valor)?.[1] ?? NaN);
      return piso >= 0 && piso <= 100 ? piso : null;
    }
    const dentro = acharFaixa(valor, fundo + 1);
    if (dentro !== null) return dentro;
  }
  return null;
}

/** O corpo de `requestStatus:retrieve`. Um destino por pedido: só o primeiro interessa. */
export function lerResultadoDoPublico(bruto: unknown): ResultadoDoPedido {
  type Conta = { reason?: unknown; recordIndices?: unknown };
  const destino = (bruto as { requestStatusPerDestination?: { requestStatus?: unknown; errorInfo?: { errorCounts?: Conta[] } }[] } | null)?.requestStatusPerDestination?.[0];
  const situacao = destino?.requestStatus;
  if (situacao !== "SUCCESS" && situacao !== "FAILED" && situacao !== "PARTIAL_SUCCESS") return { pronto: false };
  const faixa = acharFaixa(destino);
  if (situacao === "SUCCESS") return { pronto: true, valeu: true, recusados: [], motivo: null, faixa };
  const contas = Array.isArray(destino?.errorInfo?.errorCounts) ? destino.errorInfo.errorCounts : [];
  const recusados = contas.flatMap((c) => (Array.isArray(c?.recordIndices) ? c.recordIndices : [])).map(Number).filter((i) => Number.isInteger(i) && i >= 0);
  const razao = contas.map((c) => c?.reason).find((r): r is string => typeof r === "string" && RAZAO.test(r))?.replace(/^PROCESSING_ERROR_REASON_/, "") ?? "SEM_MOTIVO";
  return { pronto: true, valeu: situacao === "PARTIAL_SUCCESS", recusados: [...new Set(recusados)], motivo: `google ${razao}`, faixa };
}

/** US$ 50 mil na vida da conta, com histórico de mais de 90 dias. Em real, com folga para o câmbio: no meio, não sabemos. */
const GASTO_MINIMO: Record<string, { menos: number; mais: number }> = { USD: { menos: 50_000, mais: 50_000 }, BRL: { menos: 200_000, mais: 350_000 } };
export function usoDaConta(p: { moeda: string; total: number; antesDe90Dias: number }): "so_excluir" | "completo" | null {
  if (p.antesDe90Dias <= 0) return "so_excluir";
  const minimo = GASTO_MINIMO[p.moeda];
  if (!minimo) return null;
  return p.total < minimo.menos ? "so_excluir" : p.total >= minimo.mais ? "completo" : null;
}

type LinhaDoGasto = { customer?: { currencyCode?: string }; metrics?: { costMicros?: string | number } };
const somar = (linhas: readonly unknown[]): number => linhas.reduce<number>((s, l) => s + Number((l as LinhaDoGasto).metrics?.costMicros ?? 0), 0) / 1_000_000;
const dia = (d: Date): string => d.toISOString().slice(0, 10);

export function destinoGoogle(freio: Freio, deps: DepsDoGoogle = DEPS_DO_GOOGLE): Destino<AcessoAoGoogle> {
  async function pedir(a: AcessoAoGoogle, p: PedidoDePublico, ids: readonly string[]): Promise<{ ok: true; json: unknown } | (FalhaDoDestino & { status: number })> {
    if (freio.parado || freio.pedidos >= PEDIDOS_POR_RODADA) return { ...falha("espera", "google limite"), status: 0 };
    freio.pedidos += 1;
    const r: { ok: true; json: unknown } | (ResultadoDoEnvio & { ok: false }) = await deps.pedir(p, [a.conta, a.loginConta ?? "", ...ids], a.token);
    if (r.ok) return r;
    if (r.status === 429) freio.parado = true;
    const codigo = r.status === 0 ? "google sem resposta" : `google ${r.razao ?? r.status}`;
    console.warn(`[jornada/publicos] loja ${a.tenantId}: ${codigo}`);
    if (r.status === 401) {
      await deps.marcarReautorizar(a.tenantId, "api_401", a.selo).catch(() => console.warn(`[jornada/publicos] loja ${a.tenantId}: não marcou reautorizar`));
      return { ...falha("conexao", codigo), status: 401 };
    }
    const passa = r.status === 0 || r.status === 408 || r.status === 429 || r.status >= 500;
    return { ...falha(passa ? "espera" : "recusa", codigo), status: r.status };
  }

  /** Sem o id do pedido não há como saber o que aconteceu: vale como não mandado, e repetir não muda nada lá. */
  async function mandar(a: AcessoAoGoogle, caminho: string, corpo: object, lista: string): Promise<{ ok: true; pedido: string } | FalhaDoDestino> {
    const r = await pedir(a, { caminho, corpo }, [lista]);
    if (!r.ok) return falha(r.tipo, r.codigo);
    const { requestId } = r.json as { requestId?: unknown };
    return typeof requestId === "string" && requestId.length > 0 && requestId.length <= 200 ? { ok: true, pedido: requestId } : falha("espera", "google sem pedido");
  }

  const conta = (a: AcessoAoGoogle) => ({ conta: a.conta, loginConta: a.loginConta });
  const caminhoDasListas = (a: AcessoAoGoogle) => `accountTypes/GOOGLE_ADS/accounts/${a.conta}/userLists`;

  return {
    plataforma: "google",
    minimo: 100,
    renovarDepoisDeMs: RENOVAR_DIAS * DIA_MS,
    lote: 10_000,
    hashes: hashesParaGoogle,

    async abrir(tenantId) {
      if (freio.parado) return falha("espera", "google limite");
      const t = await deps.token(tenantId);
      if (!t.ok) return RECONECTAR.has(t.motivo) ? falha("conexao", "google sem conexao") : falha("espera", "google sem token");
      const { customerId, loginCustomerId, refreshTokenEnc } = t.conexao;
      if (!customerId) return falha("conexao", "google sem conta");
      return { ok: true, tenantId, conta: customerId, token: t.token, loginConta: loginCustomerId, selo: refreshTokenEnc };
    },

    async criar(a, { nome, chave }) {
      const marca = chave.replace(/[^0-9a-f]/g, "").slice(0, 12);
      const inteiro = `Girumo · ${nome} (${marca})`;
      try {
        const achadas = await deps.pesquisar(a.token, { ...conta(a), query: `SELECT user_list.id, user_list.name FROM user_list WHERE user_list.name LIKE '%${marca}%'` });
        for (const l of achadas) {
          const id = String((l as { userList?: { id?: unknown } }).userList?.id ?? "");
          if (ID_DA_LISTA.test(id)) return { ok: true, lista: id };
        }
      } catch (e) {
        if (!(e instanceof ErroGoogleAds)) throw e;
        if (e.tipo === "limite" || e.tipo === "transitorio") return falha("espera", "google sem resposta");
        // Sem poder procurar, cria: na pior hipótese sobra uma lista vazia.
      }
      const r = await pedir(a, { caminho: caminhoDasListas(a), corpo: corpoDaLista(inteiro), loginConta: a.loginConta }, [inteiro]);
      if (!r.ok) return falha(r.tipo, r.codigo);
      const { id, name } = r.json as { id?: unknown; name?: unknown };
      const lista = String(id ?? (typeof name === "string" ? name.split("/").pop() : ""));
      return ID_DA_LISTA.test(lista) ? { ok: true, lista } : falha("recusa", "google sem lista");
    },

    incluir: (a, lista, pessoas) => mandar(a, "audienceMembers:ingest", corpoDaInclusao(a, lista, pessoas), lista),
    tirar: (a, lista, hashes) => mandar(a, "audienceMembers:remove", corpoDaSaida(a, lista, hashes), lista),

    async conferir(a, pedido) {
      const r = await pedir(a, { caminho: `requestStatus:retrieve?requestId=${encodeURIComponent(pedido)}` }, [pedido]);
      if (r.ok) return { ok: true, ...lerResultadoDoPublico(r.json) };
      // Pedido que o Google não conhece (ainda): quem chama desiste pelo tempo.
      return r.tipo === "recusa" ? { ok: true, pronto: false } : falha(r.tipo, r.codigo);
    },

    async existe(a, lista) {
      const r = await pedir(a, { caminho: `${caminhoDasListas(a)}/${lista}`, loginConta: a.loginConta }, [lista]);
      return r.ok || r.status !== 404;
    },

    async uso(a) {
      const agora = deps.agora().getTime();
      try {
        const [tudo, antes] = await Promise.all([
          deps.pesquisar(a.token, { ...conta(a), query: "SELECT customer.currency_code, metrics.cost_micros FROM customer" }),
          deps.pesquisar(a.token, {
            ...conta(a),
            query: `SELECT metrics.cost_micros FROM customer WHERE segments.date BETWEEN '${dia(new Date(agora - 1000 * DIA_MS))}' AND '${dia(new Date(agora - 91 * DIA_MS))}'`,
          }),
        ]);
        return usoDaConta({ moeda: (tudo[0] as LinhaDoGasto | undefined)?.customer?.currencyCode ?? "", total: somar(tudo), antesDe90Dias: somar(antes) });
      } catch (e) {
        if (e instanceof ErroGoogleAds) return null;
        throw e;
      }
    },
  };
}
