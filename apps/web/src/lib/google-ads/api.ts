import "server-only";

import { z } from "zod";

import { lerTextoComTeto, TETO_RESPOSTA_BYTES } from "@/lib/bling/cliente";

import { tokenSeguro } from "./oauth";

/**
 * Cliente da Google Ads API por REST, com o access token da loja. Todo id de conta é conferido antes de
 * entrar em URL ou cabeçalho, e a `query` é sempre montada pelo servidor. O erro leva só o tipo, o status e
 * o código do Google: a `message` dele pode repetir ids e nunca sai daqui.
 */

export const VERSAO_DA_API = "v26";
const BASE = `https://googleads.googleapis.com/${VERSAO_DA_API}`;
const TEMPO_LIMITE_MS = 8_000;
const MAXIMO_DE_PAGINAS = 5;

/** Id de conta do Google Ads: 10 dígitos, sem hífen. */
export const ID_DE_CONTA = /^\d{10}$/;
const ID_DE_ACAO = /^\d{1,20}$/;
const CODIGO_SEGURO = /^[A-Z_]{1,60}$/;
/**
 * Vêm como 401 mas falam do login ou da conta pedida, não da autorização guardada: conectar de novo não
 * resolve, e marcar a loja pararia o envio dela.
 */
const CODIGOS_401_DE_CONTA = new Set([
  "NOT_ADS_USER",
  "CUSTOMER_NOT_FOUND",
  "CLIENT_CUSTOMER_ID_INVALID",
  "TWO_STEP_VERIFICATION_NOT_ENROLLED",
  "ADVANCED_PROTECTION_NOT_ENROLLED",
]);
/** O projeto do Girumo ainda sem acesso liberado: não é erro da loja. */
const CODIGOS_DE_ACESSO_PENDENTE = new Set(["CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION", "DEVELOPER_TOKEN_NOT_APPROVED"]);

export type OpcoesApi = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Teto do corpo da resposta. A página de 10.000 linhas passa do padrão. */
  tetoBytes?: number;
  env?: Record<string, string | undefined>;
};

export type TipoErroGoogleAds = "nao_autenticado" | "sem_permissao" | "acesso_pendente" | "limite" | "transitorio" | "outro";

export class ErroGoogleAds extends Error {
  readonly tipo: TipoErroGoogleAds;
  readonly status: number | null;
  readonly codigo: string | null;

  constructor(tipo: TipoErroGoogleAds, status: number | null, codigo: string | null) {
    super(`Google Ads API: ${tipo}${status === null ? "" : ` (HTTP ${status})`}${codigo ? ` ${codigo}` : ""}`);
    this.name = "ErroGoogleAds";
    this.tipo = tipo;
    this.status = status;
    this.codigo = codigo;
  }
}

type Chamada = { conta?: string; loginConta?: string | null; metodo: "GET" | "POST"; corpo?: unknown };

const recusaLocal = () => new ErroGoogleAds("outro", null, null);

async function chamar(token: string, caminho: string, c: Chamada, opcoes: OpcoesApi): Promise<unknown> {
  if (!tokenSeguro.safeParse(token).success) throw recusaLocal();
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, accept: "application/json" };
  if (c.loginConta) {
    if (!ID_DE_CONTA.test(c.loginConta)) throw recusaLocal();
    headers["login-customer-id"] = c.loginConta;
  }
  // Aposentado pelo Google (o servidor ignora): só vai se o dono configurar.
  const developerToken = (opcoes.env ?? process.env).GOOGLE_ADS_DEVELOPER_TOKEN?.trim();
  if (developerToken && tokenSeguro.safeParse(developerToken).success) headers["developer-token"] = developerToken;
  if (c.corpo !== undefined) headers["content-type"] = "application/json";

  let status: number;
  let texto: string | null;
  try {
    const res = await (opcoes.fetchImpl ?? fetch)(`${BASE}/${caminho}`, {
      method: c.metodo,
      headers,
      body: c.corpo === undefined ? undefined : JSON.stringify(c.corpo),
      redirect: "error",
      signal: AbortSignal.timeout(opcoes.timeoutMs ?? TEMPO_LIMITE_MS),
    });
    status = res.status;
    texto = await lerTextoComTeto(res, opcoes.tetoBytes ?? TETO_RESPOSTA_BYTES);
  } catch {
    // O erro do fetch fica de fora: a validação de cabeçalho do undici cita o valor (o token).
    throw new ErroGoogleAds("transitorio", null, null);
  }
  const json = texto === null ? undefined : lerJson(texto);
  if (status < 200 || status >= 300) throw erroDaResposta(status, json);
  if (json === undefined) throw new ErroGoogleAds("outro", status, null);
  return json;
}

function lerJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return undefined;
  }
}

const corpoDeErro = z.object({
  error: z.object({
    status: z.string().optional().catch(undefined),
    details: z
      .array(z.object({ errors: z.array(z.object({ errorCode: z.record(z.string(), z.unknown()).optional() })).optional() }).catch({}))
      .optional()
      .catch(undefined),
  }),
});

function erroDaResposta(status: number, json: unknown): ErroGoogleAds {
  const lido = corpoDeErro.safeParse(json);
  const erro = lido.success ? lido.data.error : null;
  const codigos = (erro?.details ?? [])
    .flatMap((d) => d.errors ?? [])
    .flatMap((e) => Object.values(e.errorCode ?? {}))
    .filter((v): v is string => typeof v === "string" && CODIGO_SEGURO.test(v));
  const pendente = codigos.find((c) => CODIGOS_DE_ACESSO_PENDENTE.has(c));
  const codigo = pendente ?? codigos[0] ?? (erro?.status && CODIGO_SEGURO.test(erro.status) ? erro.status : null);
  return new ErroGoogleAds(tipoDoErro(status, codigo), status, codigo);
}

function tipoDoErro(status: number, codigo: string | null): TipoErroGoogleAds {
  if (codigo && CODIGOS_DE_ACESSO_PENDENTE.has(codigo)) return "acesso_pendente";
  if (codigo && CODIGOS_401_DE_CONTA.has(codigo)) return "sem_permissao";
  if (status === 401) return "nao_autenticado";
  if (status === 429) return "limite";
  if (status >= 500) return "transitorio";
  return status === 403 ? "sem_permissao" : "outro";
}

function lerCorpo<T>(schema: z.ZodType<T>, json: unknown): T {
  const lido = schema.safeParse(json);
  if (!lido.success) throw new ErroGoogleAds("outro", 200, null);
  return lido.data;
}

const corpoDasAcessiveis = z.object({ resourceNames: z.array(z.string()).default([]) });

export async function listarAcessiveis(token: string, opcoes: OpcoesApi = {}): Promise<string[]> {
  const json = await chamar(token, "customers:listAccessibleCustomers", { metodo: "GET" }, opcoes);
  return lerCorpo(corpoDasAcessiveis, json).resourceNames.flatMap((nome) => {
    const id = /^customers\/(\d{10})$/.exec(nome)?.[1];
    return id ? [id] : [];
  });
}

const corpoDaBusca = z.object({ results: z.array(z.unknown()).default([]), nextPageToken: z.string().optional() });

/**
 * Sem `maximoDePaginas`, para em 5 páginas e devolve o que leu. Com ele, sobrar página (ou o Google repetir a mesma)
 * lança `PAGINAS_DEMAIS`: quem soma não pode receber lista cortada.
 */
export async function pesquisar(
  token: string,
  p: { conta: string; loginConta: string | null; query: string; maximoDePaginas?: number },
  opcoes: OpcoesApi = {},
): Promise<unknown[]> {
  if (!ID_DE_CONTA.test(p.conta)) throw recusaLocal();
  const linhas: unknown[] = [];
  let pageToken: string | undefined;
  for (let pagina = 0; pagina < (p.maximoDePaginas ?? MAXIMO_DE_PAGINAS); pagina++) {
    const json = await chamar(
      token,
      `customers/${p.conta}/googleAds:search`,
      { metodo: "POST", loginConta: p.loginConta, corpo: pageToken ? { query: p.query, pageToken } : { query: p.query } },
      opcoes,
    );
    const lido = lerCorpo(corpoDaBusca, json);
    linhas.push(...lido.results);
    if (!lido.nextPageToken) return linhas;
    if (lido.nextPageToken === pageToken && p.maximoDePaginas) break;
    pageToken = lido.nextPageToken;
  }
  if (p.maximoDePaginas) throw new ErroGoogleAds("outro", 200, "PAGINAS_DEMAIS");
  return linhas;
}

const corpoDaCriacao = z.object({ results: z.array(z.object({ resourceName: z.string() })).min(1) });

/** Cria a ação de importação por clique, secundária (não muda os lances da loja). Devolve o id. */
export async function criarAcaoDeConversao(
  token: string,
  p: { conta: string; loginConta: string | null; nome: string },
  opcoes: OpcoesApi = {},
): Promise<string> {
  if (!ID_DE_CONTA.test(p.conta)) throw recusaLocal();
  const create = { name: p.nome, type: "UPLOAD_CLICKS", category: "QUALIFIED_LEAD", status: "ENABLED", primaryForGoal: false };
  const json = await chamar(
    token,
    `customers/${p.conta}/conversionActions:mutate`,
    { metodo: "POST", loginConta: p.loginConta, corpo: { operations: [{ create }] } },
    opcoes,
  );
  const [, conta, id] = /^customers\/(\d{10})\/conversionActions\/(\d+)$/.exec(lerCorpo(corpoDaCriacao, json).results[0].resourceName) ?? [];
  if (conta !== p.conta || !ID_DE_ACAO.test(id)) throw new ErroGoogleAds("outro", 200, null);
  return id;
}
