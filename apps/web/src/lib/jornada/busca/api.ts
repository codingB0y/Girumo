import "server-only";

import { z } from "zod";

/**
 * A API do Search Console, com o token da conta de serviço. Nunca `sites.list`: ela listaria as propriedades de todas as
 * lojas. O corpo de erro do Google não sai daqui: o erro leva só o tipo.
 */

const BASE = "https://www.googleapis.com/webmasters/v3/sites";
const TEMPO_LIMITE_MS = 20_000;
const LINHAS_POR_PAGINA = 25_000;
const MAXIMO_DE_PAGINAS = 8;
const DE_COTA = ["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "dailyLimitExceeded"];

export type TipoDeErroDaBusca = "sem_acesso" | "api_desligada" | "limite" | "transitorio" | "outro";

export class ErroDaBusca extends Error {
  constructor(readonly tipo: TipoDeErroDaBusca) {
    super(`busca: ${tipo}`);
    this.name = "ErroDaBusca";
  }
}

/** `host` sem "www.". Nunca o domínio acima: ele pode ser de outra loja. */
export function candidatas(host: string): string[] {
  return [`sc-domain:${host}`, `https://www.${host}/`, `https://${host}/`, `http://www.${host}/`, `http://${host}/`];
}

const motivos = z.array(z.object({ reason: z.string().optional() })).optional();
const corpoDeErro = z.object({ error: z.object({ errors: motivos, details: motivos }) });

function tipoDoErro(status: number, corpo: unknown): TipoDeErroDaBusca {
  if (status === 429) return "limite";
  if (status >= 500) return "transitorio";
  if (status === 404) return "sem_acesso";
  if (status !== 403) return "outro";
  const lido = corpoDeErro.safeParse(corpo);
  const erro = lido.success ? lido.data.error : {};
  if (erro.errors?.some((e) => DE_COTA.includes(e.reason ?? ""))) return "limite";
  const desligada =
    erro.errors?.some((e) => e.reason === "accessNotConfigured") || erro.details?.some((e) => e.reason === "SERVICE_DISABLED");
  return desligada ? "api_desligada" : "sem_acesso";
}

async function pedir(token: string, url: string, init: RequestInit, f: typeof fetch): Promise<unknown> {
  let r: Response;
  try {
    r = await f(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch {
    throw new ErroDaBusca("transitorio");
  }
  const corpo: unknown = await r.json().catch(() => null);
  if (!r.ok) throw new ErroDaBusca(tipoDoErro(r.status, corpo));
  if (!corpo || typeof corpo !== "object") throw new ErroDaBusca("outro");
  return corpo;
}

/** A conta de serviço consegue ler esta propriedade? */
export async function lerPropriedade(token: string, propriedade: string, f: typeof fetch = fetch): Promise<boolean> {
  try {
    const r = (await pedir(token, `${BASE}/${encodeURIComponent(propriedade)}`, {}, f)) as { permissionLevel?: unknown };
    return typeof r.permissionLevel === "string" && r.permissionLevel !== "siteUnverifiedUser";
  } catch (e) {
    if (e instanceof ErroDaBusca && e.tipo === "sem_acesso") return false;
    throw e;
  }
}

const linha = z.object({ keys: z.array(z.string()), clicks: z.number(), impressions: z.number(), position: z.number() });
const resposta = z.object({ rows: z.array(linha).optional() });
export type LinhaDoGoogle = z.output<typeof linha>;

/** Um dia inteiro, só o dado final (sem `dataState`). Passou do teto de páginas, lança: cortar esconderia busca. */
export async function consultar(
  token: string,
  propriedade: string,
  dia: string,
  dimensoes: readonly ("page" | "query")[],
  f: typeof fetch = fetch,
): Promise<LinhaDoGoogle[]> {
  const url = `${BASE}/${encodeURIComponent(propriedade)}/searchAnalytics/query`;
  const linhas: LinhaDoGoogle[] = [];
  for (let pagina = 0; pagina < MAXIMO_DE_PAGINAS; pagina++) {
    const pedido = {
      startDate: dia, endDate: dia, dimensions: dimensoes, type: "web", rowLimit: LINHAS_POR_PAGINA, startRow: pagina * LINHAS_POR_PAGINA,
    };
    const lida = resposta.safeParse(await pedir(token, url, { method: "POST", body: JSON.stringify(pedido) }, f));
    const novas = lida.success ? (lida.data.rows ?? []) : null;
    if (!novas || novas.some((l) => l.keys.length !== dimensoes.length)) throw new ErroDaBusca("outro");
    for (const l of novas) linhas.push(l);
    if (novas.length < LINHAS_POR_PAGINA) return linhas;
  }
  throw new ErroDaBusca("outro");
}
