import "server-only";
/**
 * O que apagar uma loja lê e grava no banco, no Storage e no Auth. Quem confere e põe em ordem é
 * lib/encerramento/apagar-loja.ts: nada daqui é chamado por outro caminho.
 */
import { r2Alcancavel, r2Delete, r2Listar, type ArquivoNoR2 } from "@/lib/r2";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { foiSuspensa } from "./encerramentos";
import { esquecerJornada } from "./jornada-sites";

/** O PostgREST corta cada comando em 8 s, e apagar linha de tabela com filhas custa uma busca por filha. */
const LOTE = 2000;
const LOTE_MINIMO = 30;
const TEMPO_ESGOTADO = "57014";
const COLUNA_NAO_EXISTE = "42703";
const JA_EXISTE = "23505";
/** Do trigger store_deletions_guard_active: a loja está ativa, ou já saiu. */
const NAO_COMECA = "EN001";

export type ConteudoDaLoja = { linhas: Record<string, number>; arquivos: number; bytes: number; logins: number };

/** O que cada loja ainda guarda, e o nome de toda tabela com `tenant_id` que o banco tem hoje. */
export async function conteudoDasLojas(ids: string[]): Promise<{ tabelas: string[]; lojas: Map<string, ConteudoDaLoja> }> {
  const { data, error } = await getSupabaseAdmin().rpc("store_contents", { p_tenants: ids });
  if (error) throw new Error(`store_contents: ${error.message}`);
  const lido = data as { tables: string[]; stores: Record<string, { rows: Record<string, number>; files: number; bytes: number; logins: number }> };
  const lojas = await Promise.all(
    Object.entries(lido.stores).map(async ([id, l]): Promise<[string, ConteudoDaLoja]> => {
      const r2 = await arquivosNoR2(id);
      return [id, { linhas: l.rows, arquivos: l.files + r2.length, bytes: r2.reduce((soma, a) => soma + a.bytes, l.bytes), logins: l.logins }];
    }),
  );
  return { tabelas: lido.tables, lojas: new Map(lojas) };
}

export type LojaParaApagar = { nome: string; status: string; suspensa: boolean; encerradaEm: Date | null };

export async function lojaParaApagar(tenantId: string): Promise<LojaParaApagar | null> {
  const { data, error } = await getSupabaseAdmin().from("organizations").select("name, status, closed_at, suspended_at").eq("id", tenantId).eq("tenant_id", tenantId).maybeSingle();
  if (error) throw new Error(`organizations: ${error.message}`);
  return data && {
    nome: data.name as string, status: data.status as string, suspensa: foiSuspensa(data), encerradaEm: data.closed_at ? new Date(data.closed_at as string) : null,
  };
}

/**
 * Para o app inteiro a loja já acabou enquanto é apagada. Suspensa, porque fomos nós que a tiramos do ar: se a exclusão parar
 * por aqui, ela pode voltar, e só outro toque a apaga. O banco grava a data (trigger organizations_closed_at).
 */
export async function marcarEncerrada(tenantId: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("organizations")
    .update({ status: "suspended", suspended_at: new Date().toISOString() })
    .eq("id", tenantId)
    .eq("tenant_id", tenantId)
    .neq("status", "suspended");
  if (error) throw new Error(`organizations: ${error.message}`);
  esquecerJornada(tenantId);
}

// --- O registro ---------------------------------------------------------------------------------------------------

export type ExclusaoAberta = { id: string; linhas: Record<string, number>; arquivos: number; logins: number };

/** A que começou e não terminou. */
export async function exclusaoAberta(tenantId: string): Promise<ExclusaoAberta | null> {
  const { data, error } = await getSupabaseAdmin().from("store_deletions").select("id, row_counts, file_count, login_count").eq("tenant_id", tenantId).is("finished_at", null).maybeSingle();
  if (error) throw new Error(`store_deletions: ${error.message}`);
  return data && { id: data.id as string, linhas: data.row_counts as Record<string, number>, arquivos: data.file_count as number, logins: data.login_count as number };
}

/**
 * Daqui em diante a loja não volta a `active`. Nulo: ela já voltou, ou já saiu, e o banco não deixa começar.
 * `pedidaPor` nulo: foi a rotina, com a chave ligada.
 */
export async function abrirExclusao(i: { tenantId: string; encerradaEm: Date; pedidaPor: string | null; conteudo: ConteudoDaLoja }): Promise<ExclusaoAberta | null> {
  const { linhas, arquivos, bytes, logins } = i.conteudo;
  const { data, error } = await getSupabaseAdmin()
    .from("store_deletions")
    .insert({
      tenant_id: i.tenantId, closed_at: i.encerradaEm.toISOString(), requested_by: i.pedidaPor, automatic: i.pedidaPor === null,
      row_counts: linhas, file_count: arquivos, file_bytes: bytes, login_count: logins,
    })
    .select("id")
    .single();
  if (error?.code === NAO_COMECA) return null;
  // Dois toques ao mesmo tempo: os dois seguem na mesma linha, e cada passo aceita ser repetido.
  const jaAberta = error?.code === JA_EXISTE ? await exclusaoAberta(i.tenantId) : null;
  if (jaAberta) return jaAberta;
  if (error) throw new Error(`store_deletions: ${error.message}`);
  return { id: data.id as string, linhas, arquivos, logins };
}

export async function fecharExclusao(id: string, acessosGuardados: number): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("store_deletions")
    .update({ finished_at: new Date().toISOString(), access_record_count: acessosGuardados })
    .eq("id", id)
    .is("finished_at", null);
  if (error) throw new Error(`store_deletions: ${error.message}`);
}

// --- O que sai ----------------------------------------------------------------------------------------------------

/** Os que só servem a esta loja. Quem participa de outra e quem administra a plataforma ficam de fora. */
export async function loginsSoDaLoja(tenantId: string): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin().rpc("store_only_logins", { p_tenant: tenantId });
  if (error) throw new Error(`store_only_logins: ${error.message}`);
  return data as string[];
}

export async function apagarLogin(id: string): Promise<void> {
  const { error: doAuth } = await getSupabaseAdmin().auth.admin.deleteUser(id);
  if (doAuth && doAuth.status !== 404) throw new Error(`login: ${doAuth.message}`);
  // Só depois do login: sem esta linha, uma sessão já encerrada dele voltaria a valer se ele não saísse.
  const { error } = await getSupabaseAdmin().from("session_revocations").delete().eq("auth_user_id", id);
  if (error) throw new Error(`session_revocations: ${error.message}`);
}

/** O caminho é o mesmo do Storage, `<loja>/…`: com o R2 ligado, a mídia nova vai para lá. */
async function arquivosNoR2(tenantId: string): Promise<ArquivoNoR2[]> {
  const r2 = r2Alcancavel();
  return r2 ? r2Listar(r2, `${tenantId}/`) : [];
}

const POR_VEZ_NO_R2 = 20;

export async function apagarArquivos(tenantId: string): Promise<void> {
  await apagarDoStorage(tenantId);
  const noR2 = await arquivosNoR2(tenantId);
  while (noR2.length) await Promise.all(noR2.splice(0, POR_VEZ_NO_R2).map((a) => r2Delete(r2Alcancavel()!, a.chave)));
}

/** Pelo começo do caminho, em qualquer bucket, e pela API do Storage: apagar a linha no banco deixaria o arquivo. */
async function apagarDoStorage(tenantId: string): Promise<void> {
  let primeiroDeAntes: string | undefined;
  for (;;) {
    const { data, error } = await getSupabaseAdmin().rpc("store_file_paths", { p_tenant: tenantId });
    if (error) throw new Error(`store_file_paths: ${error.message}`);
    const arquivos = data as { bucket_id: string; name: string }[];
    if (!arquivos.length) return;
    const primeiro = `${arquivos[0].bucket_id}/${arquivos[0].name}`;
    if (primeiro === primeiroDeAntes) throw new Error("Storage: respondeu que apagou, e o arquivo continua lá");
    primeiroDeAntes = primeiro;
    for (const bucket of new Set(arquivos.map((a) => a.bucket_id))) {
      const { error: erro } = await getSupabaseAdmin().storage.from(bucket).remove(arquivos.filter((a) => a.bucket_id === bucket).map((a) => a.name));
      if (erro) throw new Error(`Storage: ${erro.message}`);
    }
  }
}

/** O `id` da última linha do lote. `null`: o resto cabe num comando só, ou a tabela não tem `id`, e aí vai inteira. */
async function fimDoLote(tabela: string, tenantId: string, lote: number): Promise<string | number | null> {
  const { data, error } = await getSupabaseAdmin().from(tabela).select("id").eq("tenant_id", tenantId).order("id").range(lote - 1, lote - 1);
  if (error && error.code !== COLUNA_NAO_EXISTE) throw new Error(`${tabela}: ${error.message}`);
  return (data as { id: string | number }[] | null)?.[0]?.id ?? null;
}

/** Tudo o que a loja tem na tabela. `linhas` é quantas ela tinha na contagem: até um lote, vai direto. */
export async function apagarLinhas(tabela: string, tenantId: string, linhas: number): Promise<void> {
  let lote = LOTE;
  let fimDeAntes: string | number | null = null;
  for (;;) {
    const fim = linhas > lote ? await fimDoLote(tabela, tenantId, lote) : null;
    const comando = getSupabaseAdmin().from(tabela).delete().eq("tenant_id", tenantId);
    const { error } = await (fim === null ? comando : comando.lte("id", fim));
    if (error?.code === TEMPO_ESGOTADO && lote > LOTE_MINIMO) {
      lote = Math.floor(lote / 4);
      continue;
    }
    if (error) throw new Error(`${tabela}: ${error.message}`);
    if (fim === null) return;
    if (fim === fimDeAntes) throw new Error(`${tabela}: respondeu que apagou, e a linha continua lá`);
    fimDeAntes = fim;
  }
}
