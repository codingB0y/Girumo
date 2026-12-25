import { createHash, createHmac } from "node:crypto";

/**
 * Cloudflare R2 (API S3) sem SDK: só URL pré-assinada (SigV4 em query string) e `fetch`.
 * Toda operação do servidor também vai por URL pré-assinada de vida curta, para ter um único
 * caminho de assinatura — o mesmo que o browser e o worker usam. Menos a listagem: o R2 só
 * promete URL pré-assinada para arquivo, então ela leva a assinatura no cabeçalho.
 *
 * Ligado só com MEDIA_STORAGE=r2. Sem isso, a mídia continua no Supabase Storage.
 * Por que existe: o projeto de prod do Supabase está no plano Free (1 GB de Storage, 5 GB de
 * saída por mês) e o worker baixa cada mídia a cada envio. O R2 tem 10 GB e saída sem custo.
 */

export type R2Config = { accountId: string; bucket: string; accessKeyId: string; secretAccessKey: string };

const ligado = (env: Record<string, string | undefined>) => (env.MEDIA_STORAGE ?? "").trim().toLowerCase() === "r2";

/**
 * O R2 que a Girumo alcança, mesmo com `MEDIA_STORAGE` de volta no Supabase: arquivo de loja guardado enquanto esteve ligado
 * continua lá. É o que a exclusão da loja usa; quem grava e lê mídia usa `r2Config`. `null` = nunca houve R2. Pela metade é
 * erro: melhor falhar alto do que gravar no lugar errado, ou dizer que não há arquivo nenhum.
 */
export function r2Alcancavel(env: Record<string, string | undefined> = process.env): R2Config | null {
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const bucket = env.R2_BUCKET?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  if (accountId && bucket && accessKeyId && secretAccessKey) return { accountId, bucket, accessKeyId, secretAccessKey };
  if (!ligado(env) && !accountId && !bucket && !accessKeyId && !secretAccessKey) return null;
  throw new Error("O R2 exige R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID e R2_SECRET_ACCESS_KEY");
}

/** `null` = a mídia não está no R2. */
export function r2Config(env: Record<string, string | undefined> = process.env): R2Config | null {
  return ligado(env) ? r2Alcancavel(env) : null;
}

/** RFC 3986, como o SigV4 exige (encodeURIComponent deixa passar !'()*). */
function enc(valor: string): string {
  return encodeURIComponent(valor).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

const sha256 = (valor: string) => createHash("sha256").update(valor, "utf8").digest("hex");
const hmac = (chave: string | Buffer, valor: string) => createHmac("sha256", chave).update(valor, "utf8").digest();

export type Presign = {
  method: "GET" | "HEAD" | "PUT" | "DELETE";
  host: string;
  /** Já codificado, começando com `/`. */
  path: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  expiresIn: number;
  now?: Date;
  /** Cabeçalhos que entram na assinatura (além de `host`): quem usar a URL tem que mandá-los iguais. */
  headers?: Record<string, string>;
};

const paraAmzDate = (data = new Date()) => data.toISOString().replace(/[:-]|\.\d{3}/g, "");
const escopoDe = (amzDate: string, regiao: string) => `${amzDate.slice(0, 8)}/${regiao}/s3/aws4_request`;
const nomesDe = (cabecalhos: Record<string, string>) => Object.keys(cabecalhos).sort().join(";");
const busca = (params: Record<string, string>) =>
  Object.keys(params)
    .sort()
    .map((k) => `${enc(k)}=${enc(params[k])}`)
    .join("&");

/** A conta do SigV4, igual para a assinatura que vai na URL e para a que vai no cabeçalho. `corpo` é o hash dele. */
function assinar(
  p: Pick<Presign, "method" | "path" | "region" | "secretAccessKey">,
  amzDate: string,
  query: string,
  cabecalhos: Record<string, string>,
  corpo: string,
): string {
  const nomes = nomesDe(cabecalhos);
  const pedidoCanonico = [
    p.method,
    p.path,
    query,
    nomes.split(";").map((n) => `${n}:${cabecalhos[n]}\n`).join(""),
    nomes,
    corpo,
  ].join("\n");
  const paraAssinar = ["AWS4-HMAC-SHA256", amzDate, escopoDe(amzDate, p.region), sha256(pedidoCanonico)].join("\n");
  const chave = hmac(hmac(hmac(hmac(`AWS4${p.secretAccessKey}`, amzDate.slice(0, 8)), p.region), "s3"), "aws4_request");
  return createHmac("sha256", chave).update(paraAssinar, "utf8").digest("hex");
}

/** URL pré-assinada SigV4 (AWS "Authenticating Requests: Using Query Parameters"). */
export function presignS3(p: Presign): string {
  const amzDate = paraAmzDate(p.now);
  const cabecalhos: Record<string, string> = { host: p.host };
  for (const [nome, valor] of Object.entries(p.headers ?? {})) cabecalhos[nome.toLowerCase()] = valor.trim();
  const query = busca({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${p.accessKeyId}/${escopoDe(amzDate, p.region)}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(p.expiresIn),
    "X-Amz-SignedHeaders": nomesDe(cabecalhos),
  });
  return `https://${p.host}${p.path}?${query}&X-Amz-Signature=${assinar(p, amzDate, query, cabecalhos, "UNSIGNED-PAYLOAD")}`;
}

/** Um GET com a assinatura no cabeçalho (AWS "Using the Authorization Header"). */
export function getAssinado(p: Omit<Presign, "method" | "expiresIn" | "headers"> & { query: Record<string, string> }): { url: string; headers: Record<string, string> } {
  const amzDate = paraAmzDate(p.now);
  const query = busca(p.query);
  const semCorpo = sha256("");
  const cabecalhos = { host: p.host, "x-amz-content-sha256": semCorpo, "x-amz-date": amzDate };
  const assinatura = assinar({ ...p, method: "GET" }, amzDate, query, cabecalhos, semCorpo);
  return {
    url: `https://${p.host}${p.path}?${query}`,
    headers: {
      "x-amz-content-sha256": semCorpo,
      "x-amz-date": amzDate,
      authorization: `AWS4-HMAC-SHA256 Credential=${p.accessKeyId}/${escopoDe(amzDate, p.region)},SignedHeaders=${nomesDe(cabecalhos)},Signature=${assinatura}`,
    },
  };
}

const noR2 = (cfg: R2Config) => ({
  host: `${cfg.accountId}.r2.cloudflarestorage.com`,
  region: "auto",
  accessKeyId: cfg.accessKeyId,
  secretAccessKey: cfg.secretAccessKey,
});

export function r2Url(
  cfg: R2Config,
  method: Presign["method"],
  chave: string,
  expiresIn: number,
  headers?: Record<string, string>,
): string {
  return presignS3({ ...noR2(cfg), method, path: `/${enc(cfg.bucket)}/${chave.split("/").map(enc).join("/")}`, expiresIn, headers });
}

/** Vida das URLs que o próprio servidor usa e descarta na hora. */
const TTL_INTERNO = 300;

export class R2Erro extends Error {}

/** `false` = a chave já existia (If-None-Match: *); os bytes de um caminho ocupado nunca são trocados. */
export async function r2Put(cfg: R2Config, chave: string, corpo: Buffer, mime: string): Promise<boolean> {
  const r = await fetch(r2Url(cfg, "PUT", chave, TTL_INTERNO), {
    method: "PUT",
    headers: { "content-type": mime, "if-none-match": "*" },
    body: new Uint8Array(corpo),
  });
  if (r.status === 412) return false;
  if (!r.ok) throw new R2Erro(`R2 PUT respondeu ${r.status}`);
  return true;
}

export async function r2Get(cfg: R2Config, chave: string): Promise<Buffer | null> {
  const r = await fetch(r2Url(cfg, "GET", chave, TTL_INTERNO));
  if (r.status === 404) return null;
  if (!r.ok) throw new R2Erro(`R2 GET respondeu ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

export async function r2Head(cfg: R2Config, chave: string): Promise<{ size: number; mime: string } | null> {
  const r = await fetch(r2Url(cfg, "HEAD", chave, TTL_INTERNO), { method: "HEAD" });
  if (r.status === 404) return null;
  if (!r.ok) throw new R2Erro(`R2 HEAD respondeu ${r.status}`);
  const size = Number(r.headers.get("content-length"));
  return {
    size: Number.isFinite(size) ? size : Number.NaN,
    mime: r.headers.get("content-type") ?? "application/octet-stream",
  };
}

export async function r2Delete(cfg: R2Config, chave: string): Promise<void> {
  const r = await fetch(r2Url(cfg, "DELETE", chave, TTL_INTERNO), { method: "DELETE" });
  if (!r.ok && r.status !== 404) throw new R2Erro(`R2 DELETE respondeu ${r.status}`);
}

export type ArquivoNoR2 = { chave: string; bytes: number };

/** Sem prazo, um R2 mudo prenderia quem conta os arquivos até a função inteira ser cortada, sem dizer por quê. */
const PRAZO_DA_LISTAGEM_MS = 30_000;

/** Todos os arquivos cuja chave começa com `prefixo` (ListObjectsV2, até 1.000 por página). */
export async function r2Listar(cfg: R2Config, prefixo: string): Promise<ArquivoNoR2[]> {
  const arquivos: ArquivoNoR2[] = [];
  const campo = (xml: string, nome: string) => xml.match(new RegExp(`<${nome}>([^<]*)</${nome}>`))?.[1] ?? "";
  let continua: Record<string, string> = {};
  for (;;) {
    // `encoding-type=url`: a chave volta codificada, sem escape de XML para desfazer.
    const query = { "list-type": "2", "encoding-type": "url", prefix: prefixo, ...continua };
    const { url, headers } = getAssinado({ ...noR2(cfg), path: `/${enc(cfg.bucket)}`, query });
    const r = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(PRAZO_DA_LISTAGEM_MS) });
    if (!r.ok) throw new R2Erro(`R2 LIST respondeu ${r.status}`);
    const xml = await r.text();
    for (const [item] of xml.matchAll(/<Contents>[\s\S]*?<\/Contents>/g)) {
      const chave = decodeURIComponent(campo(item, "Key").replace(/\+/g, "%20"));
      // Quem lista vai apagar: arquivo de outra loja não pode passar por aqui.
      if (!chave.startsWith(prefixo)) throw new R2Erro("R2 LIST devolveu arquivo de fora do prefixo pedido");
      arquivos.push({ chave, bytes: Number(campo(item, "Size")) });
    }
    if (campo(xml, "IsTruncated") === "false") return arquivos;
    const proxima = campo(xml, "NextContinuationToken");
    // Resposta que não é a listagem não pode virar "nenhum arquivo".
    if (!proxima) throw new R2Erro("R2 LIST devolveu outra coisa");
    continua = { "continuation-token": proxima };
  }
}
