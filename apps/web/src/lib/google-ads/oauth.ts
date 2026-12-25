import "server-only";

import { z } from "zod";

import { lerTextoComTeto, TETO_RESPOSTA_BYTES } from "@/lib/bling/cliente";
import { getAppUrl } from "@/lib/environment";

/**
 * OAuth do Google para o botão "Conectar Google Ads": URL de autorização, troca do code, renovação e
 * revogação. Molde: `lib/melhor-envio/oauth.ts`. Só conversa com o Google; guardar o refresh token (selado) é
 * da store. Diferenças do molde: o refresh token do Google NÃO rotaciona e só vem na troca do code; a troca
 * traz `scope` (o que a pessoa de fato concedeu) e `id_token`. A credencial do app vai no corpo do formulário
 * e, como code e tokens, nunca entra em mensagem de erro, log ou URL.
 */

export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
export const ESCOPOS_GOOGLE =
  "openid email https://www.googleapis.com/auth/adwords https://www.googleapis.com/auth/datamanager";

const ESCOPOS_EXIGIDOS = ["https://www.googleapis.com/auth/adwords", "https://www.googleapis.com/auth/datamanager"];

const TIMEOUT_MS = 15_000;
/** O access token do Google vale 1 h; acima de 2 dias não é resposta dele. */
const VALIDADE_MAXIMA_S = 2 * 24 * 60 * 60;
const CONCESSAO_MORTA = "invalid_grant";

export type OpcoesHttp = { fetchImpl?: typeof fetch; agora?: () => number; timeoutMs?: number };

export type CredenciaisGoogle = { clientId: string; clientSecret: string };

/**
 * Todo ID de cliente OAuth do Google termina assim. Valor fora do formato (a chave secreta no lugar do ID,
 * aspas, texto a mais) faz o Google responder "invalid_client" na tela da loja: melhor contar como ausente.
 */
const ID_DE_CLIENTE = /^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/;

export function credenciaisGoogle(env: NodeJS.ProcessEnv = process.env): CredenciaisGoogle | null {
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  return clientId && clientSecret && ID_DE_CLIENTE.test(clientId) ? { clientId, clientSecret } : null;
}

/** Host do app, não o www: o cookie do state é do app e o Google exige o endereço idêntico ao cadastrado. */
export function urlDoRetorno(): string {
  return `${getAppUrl()}/api/integracoes/google-ads/retorno`;
}

export function urlDeAutorizacao(clientId: string, state: string): string {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: urlDoRetorno(),
    response_type: "code",
    scope: ESCOPOS_GOOGLE,
    state,
    access_type: "offline",
    // Quem tem mais de um login do Google precisa escolher qual; `consent` garante o refresh token.
    prompt: "select_account consent",
  });
  return `${GOOGLE_AUTHORIZE_URL}?${q}`;
}

export type TipoErroOAuthGoogle = "concessao_invalida" | "cliente_invalido" | "limite" | "transitorio" | "outro";

export class ErroOAuthGoogle extends Error {
  readonly tipo: TipoErroOAuthGoogle;
  readonly status: number | null;

  constructor(tipo: TipoErroOAuthGoogle, status: number | null, mensagem: string) {
    super(mensagem);
    this.name = "ErroOAuthGoogle";
    this.tipo = tipo;
    this.status = status;
  }
}

/** Os tokens vão em header (Bearer) e em formulário: só ASCII visível, sem espaço, CR ou LF. */
export const tokenSeguro = z.string().max(4096).regex(/^[\x21-\x7E]+$/);

const respostaDeToken = z.object({
  access_token: tokenSeguro,
  refresh_token: tokenSeguro.optional(),
  expires_in: z
    .union([z.number(), z.string().regex(/^\d+$/).transform(Number)])
    .pipe(z.number().int().positive().max(VALIDADE_MAXIMA_S)),
  scope: z.string().max(2048).optional(),
  id_token: z.string().max(8192).optional(),
});

const corpoDeErro = z.object({ error: z.string() });

/** Só identificador (letras e "_"): descrição fica de fora, pois o servidor pode ecoar segredo. */
const CODIGO_SEGURO = /^[A-Za-z_]{1,40}$/;

export type TokensDeAcesso = { accessToken: string; expiraEm: Date };
export type TokensDaTroca = TokensDeAcesso & { refreshToken: string | null; scope: string | null; idToken: string | null };

export async function trocarCodigo(code: string, cred: CredenciaisGoogle, opcoes: OpcoesHttp = {}): Promise<TokensDaTroca> {
  if (!tokenSeguro.safeParse(code).success) throw new ErroOAuthGoogle("outro", null, "Google OAuth: code em formato inválido");
  const r = await pedirToken({ grant_type: "authorization_code", redirect_uri: urlDoRetorno(), code }, cred, opcoes);
  return { accessToken: r.accessToken, expiraEm: r.expiraEm, refreshToken: r.refreshToken, scope: r.scope, idToken: r.idToken };
}

export async function renovarToken(refreshToken: string, cred: CredenciaisGoogle, opcoes: OpcoesHttp = {}): Promise<TokensDeAcesso> {
  if (!tokenSeguro.safeParse(refreshToken).success) {
    throw new ErroOAuthGoogle("concessao_invalida", null, "Google OAuth: refresh token em formato inválido");
  }
  const r = await pedirToken({ grant_type: "refresh_token", refresh_token: refreshToken }, cred, opcoes);
  return { accessToken: r.accessToken, expiraEm: r.expiraEm };
}

async function pedirToken(campos: Record<string, string>, cred: CredenciaisGoogle, opcoes: OpcoesHttp) {
  // Conta a validade do INÍCIO do pedido: o token nasceu depois, então a estimativa erra para menos.
  const inicio = (opcoes.agora ?? Date.now)();
  const r = await postar(GOOGLE_TOKEN_URL, { ...campos, client_id: cred.clientId, client_secret: cred.clientSecret }, opcoes);
  if (!r) throw new ErroOAuthGoogle("transitorio", null, "Google OAuth: sem resposta inteira (rede, tempo esgotado, redirecionamento ou corpo grande demais)");
  if (r.status < 200 || r.status >= 300) throw new ErroOAuthGoogle(tipoDoErro(r), r.status, `Google OAuth recusou: ${descricao(r)}`);
  const tokens = respostaDeToken.safeParse(r.json);
  if (!tokens.success) throw new ErroOAuthGoogle("outro", r.status, "Google OAuth: resposta sem access_token ou expires_in válidos");
  return {
    accessToken: tokens.data.access_token,
    refreshToken: tokens.data.refresh_token ?? null,
    expiraEm: new Date(inicio + tokens.data.expires_in * 1000),
    scope: tokens.data.scope ?? null,
    idToken: tokens.data.id_token ?? null,
  };
}

/** A pessoa pode desmarcar uma permissão na tela do Google: exigimos `adwords` E `datamanager`, inteiros. */
export function faltaEscopo(scope: string | null | undefined): boolean {
  const concedidos = new Set((scope ?? "").split(/\s+/).filter(Boolean));
  return !ESCOPOS_EXIGIDOS.every((e) => concedidos.has(e));
}

const EMISSORES = new Set(["accounts.google.com", "https://accounts.google.com"]);
const FORMATO_EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

/**
 * Para exibir ("Conectado como") e para decidir se a conta de anúncios escolhida continua valendo na reconexão (o e-mail
 * igual mantém). Sem conferir assinatura: o token veio direto do endpoint de token, por TLS.
 * Confere `aud` e `iss`; qualquer coisa fora do esperado devolve null.
 */
export function emailDoIdToken(idToken: string | null | undefined, clientId: string): string | null {
  if (!idToken) return null;
  const partes = idToken.split(".");
  if (partes.length !== 3) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(partes[1], "base64url").toString("utf8"));
    if (typeof claims !== "object" || claims === null) return null;
    const { aud, iss, email } = claims as Record<string, unknown>;
    if (aud !== clientId || typeof iss !== "string" || !EMISSORES.has(iss)) return null;
    if (typeof email !== "string" || email.length > 254 || !FORMATO_EMAIL.test(email)) return null;
    return email;
  } catch {
    return null;
  }
}

/** Melhor esforço: nunca lança. `true` = o acesso não existe mais: o Google revogou agora, ou diz que o token já não valia. */
export async function revogarToken(token: string, opcoes: OpcoesHttp = {}): Promise<boolean> {
  if (!tokenSeguro.safeParse(token).success) return false;
  const r = await postar(GOOGLE_REVOKE_URL, { token }, opcoes);
  return r !== null && ((r.status >= 200 && r.status < 300) || codigoDoErro(r) === "invalid_token");
}

type Resposta = { status: number; json: unknown };

/** null = não chegou resposta inteira (rede, timeout, redirecionamento, corpo cortado ou acima do teto). */
async function postar(url: string, campos: Record<string, string>, opcoes: OpcoesHttp): Promise<Resposta | null> {
  const fetchImpl = opcoes.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams(campos).toString(),
      // Num 307/308 o fetch reenviaria o corpo (com code, refresh token e segredo) para outro endereço.
      redirect: "error",
      signal: AbortSignal.timeout(opcoes.timeoutMs ?? TIMEOUT_MS),
    });
    const texto = await lerTextoComTeto(res, TETO_RESPOSTA_BYTES);
    return texto === null ? null : { status: res.status, json: lerJson(texto) };
  } catch {
    return null;
  }
}

function lerJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

function tipoDoErro(r: Resposta): TipoErroOAuthGoogle {
  if (r.status === 429) return "limite";
  if (r.status >= 500) return "transitorio";
  const codigo = codigoDoErro(r)?.toLowerCase();
  if (codigo === "invalid_client") return "cliente_invalido";
  if (codigo === CONCESSAO_MORTA) return "concessao_invalida";
  return "outro";
}

function codigoDoErro(r: Resposta): string | null {
  const corpo = corpoDeErro.safeParse(r.json);
  return corpo.success && CODIGO_SEGURO.test(corpo.data.error) ? corpo.data.error : null;
}

function descricao(r: Resposta): string {
  const codigo = codigoDoErro(r);
  return codigo ? `HTTP ${r.status} (${codigo})` : `HTTP ${r.status}`;
}
