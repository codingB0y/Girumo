import { createHash, createHmac } from "node:crypto";

/**
 * Cloudflare R2 (API S3) sem SDK: só URL pré-assinada (SigV4 em query string) e `fetch`.
 * Toda operação do servidor também vai por URL pré-assinada de vida curta, para ter um único
 * caminho de assinatura — o mesmo que o browser e o worker usam.
 *
 * Ligado só com MEDIA_STORAGE=r2. Sem isso, a mídia continua no Supabase Storage.
 * Por que existe: o projeto de prod do Supabase está no plano Free (1 GB de Storage, 5 GB de
 * saída por mês) e o worker baixa cada mídia a cada envio. O R2 tem 10 GB e saída sem custo.
 */

export type R2Config = { accountId: string; bucket: string; accessKeyId: string; secretAccessKey: string };

/** `null` = R2 desligado. Ligado e incompleto é erro: melhor falhar alto do que gravar no lugar errado. */
export function r2Config(env: Record<string, string | undefined> = process.env): R2Config | null {
  if ((env.MEDIA_STORAGE ?? "").trim().toLowerCase() !== "r2") return null;
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const bucket = env.R2_BUCKET?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  if (!accountId || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error("MEDIA_STORAGE=r2 exige R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID e R2_SECRET_ACCESS_KEY");
  }
  return { accountId, bucket, accessKeyId, secretAccessKey };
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

/** URL pré-assinada SigV4 (AWS "Authenticating Requests: Using Query Parameters"). */
export function presignS3(p: Presign): string {
  const amzDate = (p.now ?? new Date()).toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dia = amzDate.slice(0, 8);
  const escopo = `${dia}/${p.region}/s3/aws4_request`;
  const cabecalhos: Record<string, string> = { host: p.host };
  for (const [nome, valor] of Object.entries(p.headers ?? {})) cabecalhos[nome.toLowerCase()] = valor.trim();
  const nomes = Object.keys(cabecalhos).sort();
  const params: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${p.accessKeyId}/${escopo}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(p.expiresIn),
    "X-Amz-SignedHeaders": nomes.join(";"),
  };
  const query = Object.keys(params)
    .sort()
    .map((k) => `${enc(k)}=${enc(params[k])}`)
    .join("&");
  const pedidoCanonico = [
    p.method,
    p.path,
    query,
    nomes.map((n) => `${n}:${cabecalhos[n]}\n`).join(""),
    nomes.join(";"),
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const paraAssinar = ["AWS4-HMAC-SHA256", amzDate, escopo, sha256(pedidoCanonico)].join("\n");
  const chave = hmac(hmac(hmac(hmac(`AWS4${p.secretAccessKey}`, dia), p.region), "s3"), "aws4_request");
  const assinatura = createHmac("sha256", chave).update(paraAssinar, "utf8").digest("hex");
  return `https://${p.host}${p.path}?${query}&X-Amz-Signature=${assinatura}`;
}

export function r2Url(
  cfg: R2Config,
  method: Presign["method"],
  chave: string,
  expiresIn: number,
  headers?: Record<string, string>,
): string {
  return presignS3({
    method,
    host: `${cfg.accountId}.r2.cloudflarestorage.com`,
    path: `/${enc(cfg.bucket)}/${chave.split("/").map(enc).join("/")}`,
    region: "auto",
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    expiresIn,
    headers,
  });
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
