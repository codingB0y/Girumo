import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { mediaPathBelongsToTenant } from "@/lib/media-path";
import { assertUploadLimit } from "@/lib/billing/entitlements";
import {
  EXT_MIME,
  MEDIA_BUCKET,
  buildMediaStoragePath,
  caminhoDaMidia,
  classifyMediaType,
  resolveUploadLimitBytes,
  isLpMediaAllowed,
  type MediaKind,
} from "@/lib/media-mime";

export type { MediaKind } from "@/lib/media-mime";

const BUCKET = MEDIA_BUCKET;

type LinhaDeUpload = {
  tenantId: string;
  kind: MediaKind;
  storagePath: string;
  mime: string;
  size: number;
  authUserId: string | null;
};

function linhaDeUpload(row: LinhaDeUpload) {
  return {
    tenant_id: row.tenantId,
    kind: row.kind,
    bucket: BUCKET,
    path: `uploads/${row.storagePath}`,
    mime_type: row.mime,
    size: row.size,
    created_by: row.authUserId,
    metadata: { storage_path: row.storagePath },
  };
}

/** Grava a linha de metadata; em erro, desfaz o upload pra não deixar objeto órfão no bucket. */
async function insertUploadRow(supabase: ReturnType<typeof getSupabaseAdmin>, row: LinhaDeUpload): Promise<void> {
  const { error } = await supabase.from("uploads").insert(linhaDeUpload(row));
  if (error) {
    await supabase.storage.from(BUCKET).remove([row.storagePath]).catch(() => {});
    throw new Error(error.message);
  }
}

/** Nunca `upsert`: um caminho já ocupado não troca de bytes. */
function subirObjeto(supabase: ReturnType<typeof getSupabaseAdmin>, storagePath: string, buffer: Buffer, mime: string) {
  return supabase.storage.from(BUCKET).upload(storagePath, buffer, { contentType: mime, upsert: false });
}

export function encodeMediaId(storagePath: string): string {
  return Buffer.from(storagePath, "utf8").toString("base64url");
}

function decodeMediaId(id: string): string | null {
  try {
    const decoded = Buffer.from(id, "base64url").toString("utf8");
    if (!/^[0-9a-f-]{36}\/media\/[0-9a-f-]+\.[a-z0-9]{2,5}$/i.test(decoded)) return null;
    return decoded;
  } catch {
    return null;
  }
}

/**
 * Visibilidade da mídia. `media` é privada (campanhas de WhatsApp etc. — só sai
 * pela rota autenticada). `lp-media`/`lp-logo` são mídia de landing page, servida
 * publicamente por /api/p/media/:id. É este `kind` — e não o id — que autoriza a
 * leitura pública: o id é só o storage path em base64url, então sem esse filtro
 * qualquer upload privado vazaria para quem tivesse o id em mãos.
 */
const PUBLIC_LP_KINDS: readonly MediaKind[] = ["lp-media", "lp-logo"];

export async function saveMedia(
  buffer: Buffer,
  mime: string,
  tenantId: string,
  authUserId: string,
  kind: MediaKind = "media",
): Promise<{ id: string; type: "image" | "video" | "audio" | "file" }> {
  const supabase = getSupabaseAdmin();
  const storagePath = buildMediaStoragePath(tenantId, mime);

  const { error: uploadError } = await subirObjeto(supabase, storagePath, buffer, mime);
  if (uploadError) throw new Error(uploadError.message);

  await insertUploadRow(supabase, { tenantId, kind, storagePath, mime, size: buffer.length, authUserId });

  const ext = storagePath.split(".").pop()?.toLowerCase() ?? "jpg";
  return { id: encodeMediaId(storagePath), type: classifyMediaType(mime, ext) };
}

/**
 * Decide ONDE o browser vai subir o arquivo direto pro Storage — sem receber
 * o binário. Existe porque uma Vercel Function tem um limite fixo de 4.5MB de
 * corpo de requisição (infra, não contornável por código): vídeo/áudio reais
 * estouram isso o tempo todo, então o binário nunca pode passar por uma rota
 * desta app; só o path e o token (JSON minúsculo) saem daqui.
 *
 * O tenant continua 100% resolvido no SERVIDOR (mesma auth de sempre) — o
 * client não precisa saber seu próprio tenant pra montar o path, então isto
 * funciona mesmo se o localStorage do painel estiver vazio/desatualizado.
 *
 * O token é de upload assinado pela service-role (`createSignedUploadUrl`): o
 * browser sobe com `uploadToSignedUrl`, que não passa pela RLS de
 * `storage.objects`. Desde o acesso da vendedora (spec 2026-10-07 §1, "RLS")
 * `app.has_membership()` exclui `seller`, e a policy de INSERT barraria o upload
 * dela no módulo postar. Vale só para ESTE caminho, e por duas horas.
 */
export async function prepareMediaUpload(
  mime: string,
  tenantId: string,
  kind: MediaKind = "media",
): Promise<{ storagePath: string; token: string }> {
  if (!isLpMediaAllowed(kind, mime)) {
    throw Response.json({ error: "Envie uma imagem (PNG, JPEG ou WebP)." }, { status: 415 });
  }
  const storagePath = buildMediaStoragePath(tenantId, mime);
  const { data, error } = await getSupabaseAdmin().storage.from(BUCKET).createSignedUploadUrl(storagePath);
  if (error || !data?.token) {
    // Nunca o `data`: ele carrega o token.
    console.error("[media] createSignedUploadUrl falhou", tenantId, error?.message ?? "sem token na resposta");
    throw Response.json({ error: "Não foi possível preparar o envio." }, { status: 500 });
  }
  return { storagePath, token: data.token };
}

/**
 * Registra a metadata de um arquivo que o PRÓPRIO BROWSER já subiu direto pro
 * Storage (via `uploadToSignedUrl`, com o token de `prepareMediaUpload` — sem
 * passar pela RLS de `storage.objects`). Reaplica as MESMAS regras do
 * upload direto (`saveMedia`): tamanho por kind/tipo, `assertUploadLimit`, e
 * que o path pertence ao tenant do chamador.
 *
 * O `mime`/`size` usados em toda decisão de negócio vêm do OBJETO REAL no
 * Storage (`list()`), nunca do que o client alega — um client não confiável
 * poderia mentir o mime pra outro limite/visibilidade, e o `File.type` do
 * browser é tão forjável quanto o `mime` de um JSON.
 */
export async function registerUploadedMedia(
  storagePath: string,
  tenantId: string,
  authUserId: string,
  kind: MediaKind = "media",
): Promise<{ id: string; type: "image" | "video" | "audio" | "file" }> {
  if (!mediaPathBelongsToTenant(storagePath, tenantId)) {
    throw Response.json({ error: "Caminho de mídia inválido." }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  const dir = `${tenantId}/media`;
  const filename = storagePath.slice(dir.length + 1);
  const { data: listing, error: listError } = await supabase.storage.from(BUCKET).list(dir, {
    search: filename,
  });
  const found = listing?.find((item) => item.name === filename);
  if (listError || !found) {
    throw Response.json({ error: "Arquivo não encontrado no storage." }, { status: 404 });
  }

  // `metadata.size` ausente é tratado como falha, não como "0 bytes" — um
  // fallback silencioso furaria o limite por kind/tipo E a cota de plano
  // (que soma `uploads.size`) pra sempre, já que a linha nasceria com 0.
  const rawSize = found.metadata?.size;
  if (rawSize === undefined || rawSize === null) {
    await supabase.storage.from(BUCKET).remove([storagePath]).catch(() => {});
    throw Response.json({ error: "Não foi possível confirmar o arquivo enviado." }, { status: 500 });
  }
  const size = Number(rawSize);
  const mime: string = found.metadata?.mimetype ?? "application/octet-stream";

  try {
    if (!isLpMediaAllowed(kind, mime)) {
      throw Response.json({ error: "Envie uma imagem (PNG, JPEG ou WebP)." }, { status: 415 });
    }

    const limit = resolveUploadLimitBytes(kind, mime);
    if (size > limit) {
      const maxLabel = `${Math.round(limit / 1_000_000)}MB`;
      throw Response.json({ error: `Arquivo grande demais (max ${maxLabel}).` }, { status: 413 });
    }

    await assertUploadLimit(tenantId, size);
    await insertUploadRow(supabase, { tenantId, kind, storagePath, mime, size, authUserId });
  } catch (error) {
    // insertUploadRow já limpa o storage no erro DELE; os outros três throws
    // acima ainda não tocaram no arquivo — sem este catch ele ficava órfão.
    await supabase.storage.from(BUCKET).remove([storagePath]).catch(() => {});
    throw error;
  }

  const ext = storagePath.split(".").pop()?.toLowerCase() ?? "jpg";
  return { id: encodeMediaId(storagePath), type: classifyMediaType(mime, ext) };
}

type FotoDoSite = { tenantId: string; fileId: string; ext: string; kind: MediaKind };

export type Guardada = "guardada" | "ja_estava" | "id_em_uso";

/** A mídia que a foto viraria já existe nesta loja? `id_em_uso` = existe, com outro uso. Erro de leitura sobe. */
export async function fotoJaGuardada({ tenantId, fileId, ext, kind }: FotoDoSite): Promise<"nao" | "ja_estava" | "id_em_uso"> {
  const { data, error } = await getSupabaseAdmin()
    .from("uploads")
    .select("kind")
    .eq("tenant_id", tenantId)
    .eq("bucket", BUCKET)
    .eq("path", `uploads/${caminhoDaMidia(tenantId, fileId, ext)}`)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return "nao";
  return data.kind === kind ? "ja_estava" : "id_em_uso";
}

/**
 * Guarda na biblioteca a foto trazida do site da loja, num id escolhido antes. Repetir é seguro: um objeto que ficou sem
 * linha (a tentativa anterior morreu no meio) é adotado como está, sem trocar os bytes.
 */
export async function guardarFotoDoSite(foto: FotoDoSite & { buffer: Buffer; mime: string }): Promise<Guardada> {
  const { tenantId, fileId, ext, kind, buffer, mime } = foto;
  const supabase = getSupabaseAdmin();
  const storagePath = caminhoDaMidia(tenantId, fileId, ext);
  const guardado = { mime, size: buffer.length };

  const { error: uploadError } = await subirObjeto(supabase, storagePath, buffer, mime);
  if (uploadError) {
    const filename = `${fileId}.${ext}`;
    const { data: listing, error: listError } = await supabase.storage.from(BUCKET).list(`${tenantId}/media`, { search: filename });
    const found = listing?.find((item) => item.name === filename);
    if (listError || !found) throw new Error(uploadError.message);
    // Sem tamanho não há linha: com 0 ela furaria a cota do plano.
    const size = found.metadata?.size;
    if (size === undefined || size === null) throw new Error("objeto sem tamanho");
    guardado.size = Number(size);
    guardado.mime = found.metadata?.mimetype ?? mime;
  }

  const { error } = await supabase.from("uploads").insert(linhaDeUpload({ tenantId, kind, storagePath, authUserId: null, ...guardado }));
  if (!error) return "guardada";
  // Só apaga o objeto com a linha confirmadamente ausente. Se a releitura falhar ela sobe, e o objeto fica para a próxima.
  const estado = await fotoJaGuardada(foto);
  if (estado !== "nao") return estado;
  await supabase.storage.from(BUCKET).remove([storagePath]).catch(() => {});
  throw new Error(error.message);
}

/**
 * Leitura PÚBLICA de mídia de landing page (sem sessão). A autorização é o `kind`
 * gravado no upload: só `lp-media`/`lp-logo` saem por aqui. Mídia privada (kind
 * `media`, de campanhas) retorna null mesmo que o chamador tenha o id — o id é
 * apenas o storage path codificado, não um segredo.
 */
export async function readPublicLpMedia(
  id: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const storagePath = decodeMediaId(id);
  if (!storagePath) return null;

  const supabase = getSupabaseAdmin();
  const { data: row, error: rowError } = await supabase
    .from("uploads")
    .select("kind")
    .eq("bucket", BUCKET)
    .eq("path", `uploads/${storagePath}`)
    .maybeSingle();

  if (rowError || !row) return null;
  if (!PUBLIC_LP_KINDS.includes(row.kind as MediaKind)) return null;

  const { data, error } = await supabase.storage.from(BUCKET).download(storagePath);
  if (error || !data) return null;

  const arrayBuffer = await data.arrayBuffer();
  const ext = storagePath.split(".").pop()?.toLowerCase() ?? "jpg";
  return {
    buffer: Buffer.from(arrayBuffer),
    contentType: EXT_MIME[ext] ?? "application/octet-stream",
  };
}

/**
 * Dos ids recebidos, os que são imagem PÚBLICA de LP (`lp-media`/`lp-logo`) desta loja — o
 * link da bio só salva documento cuja mídia passa aqui (spec 2026-10-19-link-da-bio §4). O id é
 * o caminho em base64url: vale só o canônico (`encode(decode(id)) === id`), dentro da pasta da
 * loja, e com a linha da loja em `uploads`. Sem essa linha `/api/p/media/<id>` dá 404.
 */
export async function midiasPublicasDaLoja(tenantId: string, ids: readonly string[]): Promise<Set<string>> {
  const idPorCaminho = new Map<string, string>();
  for (const id of new Set(ids)) {
    const caminho = decodeMediaId(id);
    if (caminho && encodeMediaId(caminho) === id && mediaPathBelongsToTenant(caminho, tenantId)) {
      idPorCaminho.set(`uploads/${caminho}`, id);
    }
  }
  if (idPorCaminho.size === 0) return new Set();
  const { data, error } = await getSupabaseAdmin()
    .from("uploads")
    .select("path")
    .eq("tenant_id", tenantId)
    .eq("bucket", BUCKET)
    .in("kind", [...PUBLIC_LP_KINDS])
    .in("path", [...idPorCaminho.keys()]);
  if (error) throw new Error(error.message);
  const daLoja = new Set<string>();
  for (const linha of (data ?? []) as { path: string }[]) {
    const id = idPorCaminho.get(linha.path);
    if (id) daLoja.add(id);
  }
  return daLoja;
}

export async function readMedia(id: string, tenantId: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  const storagePath = decodeMediaId(id);
  if (!storagePath || !mediaPathBelongsToTenant(storagePath, tenantId)) return null;

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage.from(BUCKET).download(storagePath);

  if (error || !data) return null;

  const arrayBuffer = await data.arrayBuffer();
  const ext = storagePath.split(".").pop()?.toLowerCase() ?? "jpg";
  return {
    buffer: Buffer.from(arrayBuffer),
    contentType: EXT_MIME[ext] ?? "application/octet-stream",
  };
}


/**
 * Mídia da loja pronta para um envio por link (Instagram, spec §7.10): o tipo e o tamanho vêm da linha de `uploads`
 * da loja (gravada no registro a partir do OBJETO real no Storage, não do que o navegador alegou) e o link assinado
 * de leitura vale só `ttlSegundos`. Id de outra loja, de outro `kind` ou sem linha = `null`. O link nunca é logado.
 */
export async function midiaParaEnvio(id: string, tenantId: string, ttlSegundos: number): Promise<{ url: string; mime: string; size: number } | null> {
  const storagePath = decodeMediaId(id);
  if (!storagePath || !mediaPathBelongsToTenant(storagePath, tenantId)) return null;
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("uploads")
    .select("mime_type, size")
    .eq("tenant_id", tenantId)
    .eq("kind", "media")
    .eq("path", `uploads/${storagePath}`)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const size = Number(data?.size);
  if (!data || typeof data.mime_type !== "string" || !Number.isFinite(size)) return null;
  const assinado = await supabase.storage.from(BUCKET).createSignedUrl(storagePath, ttlSegundos);
  if (assinado.error || !assinado.data?.signedUrl) throw new Error("midia_sem_link");
  return { url: assinado.data.signedUrl, mime: data.mime_type, size };
}
