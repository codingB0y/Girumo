import "server-only";

import { getAppUrl } from "@/lib/environment";
import { lojaDoChatNoPainel } from "@/lib/chat/painel-api";
import { readCookie } from "@/lib/links/deep-link";
import { hasPermission } from "@/lib/permissions";
import { getRouteTenantContext, type RouteTenantContext } from "@/lib/route-tenant-context";
import { COOKIE_DO_ESTADO_GOOGLE, cookieDoEstadoGoogle } from "@/lib/stores/googleads-oauth-states";

import {
  CHAT_DESLIGADO,
  concluirRetorno,
  desconectar,
  estadoDaConexao,
  googleAdsLiberado,
  iniciarConexao,
} from "./conexao";
import type { EstadoDoGoogleAds, MotivoDoRetornoGoogle } from "./contrato";

/**
 * A parte das rotas `api/integracoes/google-ads/*` que tem regra: contexto, papel, corpo e redirecionamento.
 * Os `route.ts` só chamam estas funções (arquivo de rota não pode exportar mais nada), e os testes passam
 * dependências falsas. Molde: `api/integracoes/melhor-envio/*`.
 */

/** Sessão + papel que edita o chat (a guarda do painel do Chat do site), com o chat ou a Jornada liberados. */
export async function lojaDoGoogleAdsNoPainel(
  req: Request,
  deps: { loja: DepsRotas["lojaDoChat"]; liberado: (tenantId: string) => Promise<boolean> } = {
    loja: (r) => lojaDoChatNoPainel(r, "editar", { exigirLigado: false }),
    liberado: googleAdsLiberado,
  },
): Promise<{ tenantId: string; userId: string | null } | Response> {
  const loja = await deps.loja(req);
  if (loja instanceof Response || (await deps.liberado(loja.tenantId))) return loja;
  return resposta(CHAT_DESLIGADO, 403);
}

export const DEPS_ROTAS = {
  contexto: (req: Request): Promise<RouteTenantContext> => getRouteTenantContext(req, { allowEngine: false }),
  lojaDoChat: (req: Request) => lojaDoGoogleAdsNoPainel(req),
  iniciar: iniciarConexao,
  concluir: concluirRetorno,
  desconectar,
  estado: estadoDaConexao,
  appUrl: getAppUrl,
};
export type DepsRotas = {
  contexto: (req: Request) => Promise<RouteTenantContext>;
  lojaDoChat: (req: Request) => Promise<{ tenantId: string; userId: string | null } | Response>;
  iniciar: typeof iniciarConexao;
  concluir: typeof concluirRetorno;
  desconectar: (tenantId: string) => Promise<unknown>;
  estado: (tenantId: string, userId: string | null) => Promise<EstadoDoGoogleAds>;
  appUrl: () => string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function resposta(corpo: unknown, status: number, cookie?: string): Response {
  const headers = new Headers({ "cache-control": "no-store" });
  if (cookie) headers.set("set-cookie", cookie);
  return Response.json(corpo, { status, headers });
}

export const SEM_PERMISSAO = { error: "Sem permissão para esta ação." };

/** Dono ou admin da loja do pedido (`settings:connection`); senão a resposta de recusa. */
export async function lojaDoDono(req: Request, deps: Pick<DepsRotas, "contexto">): Promise<{ tenantId: string; userId: string } | Response> {
  const ctx = await deps.contexto(req);
  if (!ctx.role || !ctx.authUserId || !hasPermission(ctx.role, "settings:connection")) return resposta(SEM_PERMISSAO, 403);
  return { tenantId: ctx.tenantId, userId: ctx.authUserId };
}

/** Corpo opcional `{ chat }`. `undefined` = corpo inválido. */
async function chatDoCorpo(req: Request): Promise<{ chat: string | null } | undefined> {
  const texto = (await req.text()).trim();
  if (!texto) return { chat: null };
  try {
    const corpo: unknown = JSON.parse(texto);
    if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) return undefined;
    const chat = (corpo as { chat?: unknown }).chat;
    if (chat === undefined || chat === null) return { chat: null };
    return typeof chat === "string" ? { chat } : undefined;
  } catch {
    return undefined;
  }
}

/** POST …/conectar — começa o OAuth. POST e não link: o painel autentica por Bearer, que uma navegação não carrega. */
export async function iniciarDaRota(req: Request, deps: DepsRotas = DEPS_ROTAS): Promise<Response> {
  try {
    const loja = await lojaDoDono(req, deps);
    if (loja instanceof Response) return loja;
    const corpo = await chatDoCorpo(req);
    if (!corpo) return resposta({ error: "Pedido inválido." }, 400);
    const r = await deps.iniciar({ tenantId: loja.tenantId, userId: loja.userId, flowId: corpo.chat });
    return resposta(r.corpo, r.status, r.cookie);
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(`[google-ads/conectar] ${e instanceof Error ? e.name : "erro"}`);
    return resposta({ error: "Não foi possível começar a conexão com o Google Ads." }, 500);
  }
}

/**
 * GET …/retorno — volta do Google. Sem sessão: é uma navegação vinda do accounts.google.com, que não carrega o
 * Bearer. Quem autentica é o par state + cookie. Toda saída é 302 e apaga o cookie. O destino é só caminho
 * fixo mais um id que veio do banco (e é conferido de novo): nada da query vira destino.
 */
export async function retornoDaRota(req: Request, deps: DepsRotas = DEPS_ROTAS): Promise<Response> {
  let motivo: MotivoDoRetornoGoogle = "erro";
  let flowId: string | null = null;
  try {
    const r = await deps.concluir(new URL(req.url), readCookie(req.headers.get("cookie"), COOKIE_DO_ESTADO_GOOGLE));
    motivo = r.motivo;
    flowId = r.flowId;
  } catch (e) {
    // Só o tipo do erro: a mensagem de store ou de fornecedor não é auditada contra vazamento.
    console.error(`[google-ads/retorno] ${e instanceof Error ? e.name : "erro"}`);
  }
  const caminho =
    flowId !== null && UUID.test(flowId)
      ? `/painel/chat-do-site/${flowId}?aba=instalar&googleads=${motivo}`
      : `/painel/configuracoes?secao=integracoes&googleads=${motivo}`;
  let destino: URL;
  try {
    destino = new URL(caminho, deps.appUrl());
  } catch {
    destino = new URL(caminho, req.url);
  }
  return new Response(null, {
    status: 302,
    headers: { location: destino.toString(), "set-cookie": cookieDoEstadoGoogle("", 0), "cache-control": "no-store" },
  });
}

/** GET … — o estado da conexão. Quem pode editar o chat no painel pode ler. Nunca token. */
export async function estadoDaRota(req: Request, deps: DepsRotas = DEPS_ROTAS): Promise<Response> {
  try {
    const loja = await deps.lojaDoChat(req);
    if (loja instanceof Response) return loja;
    return resposta(await deps.estado(loja.tenantId, loja.userId), 200);
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(`[google-ads/estado] ${e instanceof Error ? e.name : "erro"}`);
    return resposta({ error: "Não foi possível carregar o Google Ads." }, 500);
  }
}

/** DELETE … — desconecta. Não depende do chat liberado: loja com o módulo desligado precisa poder revogar. */
export async function apagarConexaoDaRota(req: Request, deps: DepsRotas = DEPS_ROTAS): Promise<Response> {
  try {
    const loja = await lojaDoDono(req, deps);
    if (loja instanceof Response) return loja;
    await deps.desconectar(loja.tenantId);
    return resposta({ ok: true }, 200);
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(`[google-ads/desconectar] ${e instanceof Error ? e.name : "erro"}`);
    return resposta({ error: "Não foi possível desconectar o Google Ads." }, 500);
  }
}
