import "server-only";
import type { getSupabaseAdmin } from "@/lib/supabase/server";
import { MEDIA_BUCKET } from "@/lib/media-mime";
import { r2Config, r2Delete, r2Get, r2Head, r2Put, r2Url } from "@/lib/r2";

/**
 * Onde mora o arquivo de mídia: Supabase Storage (padrão) ou Cloudflare R2 (MEDIA_STORAGE=r2).
 * O caminho (`<loja>/media/<uuid>.<ext>`) e o id da mídia são os mesmos nos dois.
 *
 * Com o R2 ligado, tudo que é novo vai para o R2, mas LER cai no Supabase quando o arquivo
 * ainda não está no R2. Assim a troca não depende de a cópia dos arquivos antigos já ter
 * terminado, nem de a Vercel e o worker trocarem no mesmo minuto. Apagar apaga nos dois.
 */

type Supabase = ReturnType<typeof getSupabaseAdmin>;
type Erro = { message: string } | null;

/** Validade do link de envio direto do browser — igual ao token do Supabase (2 h). */
const TTL_ENVIO_DIRETO = 7200;

/** Nunca sobrescreve: um caminho já ocupado não troca de bytes (vira erro, como no Supabase). */
export async function subirObjeto(supabase: Supabase, caminho: string, buffer: Buffer, mime: string): Promise<{ error: Erro }> {
  const r2 = r2Config();
  if (!r2) {
    const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(caminho, buffer, { contentType: mime, upsert: false });
    return { error: error ? { message: error.message } : null };
  }
  try {
    const gravou = await r2Put(r2, caminho, buffer, mime);
    return { error: gravou ? null : { message: "The resource already exists" } };
  } catch (e) {
    return { error: { message: (e as Error).message } };
  }
}

export async function baixarObjeto(supabase: Supabase, caminho: string): Promise<Buffer | null> {
  const r2 = r2Config();
  if (r2) {
    const doR2 = await r2Get(r2, caminho).catch(() => null);
    if (doR2) return doR2;
  }
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).download(caminho);
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}

/** Nunca lança: é limpeza. */
export async function removerObjeto(supabase: Supabase, caminho: string): Promise<void> {
  const r2 = r2Config();
  if (r2) await r2Delete(r2, caminho).catch(() => {});
  await supabase.storage.from(MEDIA_BUCKET).remove([caminho]).catch(() => {});
}

/**
 * Tamanho e tipo do objeto que o browser acabou de subir. `null` = não está lá; `size` NaN =
 * o armazenamento não disse o tamanho (quem chama trata como falha, nunca como 0 bytes).
 * Sem fallback: o envio direto foi preparado por este mesmo deploy, no mesmo lugar.
 */
export async function infoDoObjeto(supabase: Supabase, caminho: string): Promise<{ size: number; mime: string } | null> {
  const r2 = r2Config();
  if (r2) return r2Head(r2, caminho).catch(() => null);
  const barra = caminho.lastIndexOf("/");
  const pasta = caminho.slice(0, barra);
  const arquivo = caminho.slice(barra + 1);
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).list(pasta, { search: arquivo });
  const achado = data?.find((item) => item.name === arquivo);
  if (error || !achado) return null;
  const bruto = achado.metadata?.size;
  return {
    size: bruto === undefined || bruto === null ? Number.NaN : Number(bruto),
    mime: achado.metadata?.mimetype ?? "application/octet-stream",
  };
}

/** Link de leitura com validade. No R2 confere antes se o arquivo está lá; senão assina no Supabase. */
export async function linkDeLeitura(supabase: Supabase, caminho: string, ttlSegundos: number): Promise<string | null> {
  const r2 = r2Config();
  if (r2 && (await r2Head(r2, caminho).catch(() => null))) return r2Url(r2, "GET", caminho, ttlSegundos);
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(caminho, ttlSegundos);
  return error || !data?.signedUrl ? null : data.signedUrl;
}

/**
 * Para onde o browser sobe o arquivo. Supabase: `token` para `uploadToSignedUrl`. R2: `uploadUrl`
 * para um PUT com `Content-Type` igual ao `mime` (assinado: o browser não troca o tipo depois).
 */
export async function prepararEnvioDireto(
  supabase: Supabase,
  caminho: string,
  mime: string,
): Promise<{ token: string; uploadUrl?: string } | { erro: string }> {
  const r2 = r2Config();
  if (r2) return { token: "", uploadUrl: r2Url(r2, "PUT", caminho, TTL_ENVIO_DIRETO, { "content-type": mime }) };
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).createSignedUploadUrl(caminho);
  if (error || !data?.token) return { erro: error?.message ?? "sem token na resposta" };
  return { token: data.token };
}
