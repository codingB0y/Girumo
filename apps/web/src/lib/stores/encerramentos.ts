import "server-only";
/**
 * As lojas encerradas, para o admin da plataforma e para o cron: é das poucas stores que olham todas as lojas de propósito.
 * Quem grava `closed_at` é o banco (trigger organizations_closed_at).
 */
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { esquecerJornada } from "./jornada-sites";

const PAGINA = 1000;
/** Do trigger organizations_guard_deletion. */
const EM_EXCLUSAO = "EN002";

/** `suspensa`: fomos nós que a tiramos do ar, e ela pode voltar. As outras, quem encerrou foi o dono. */
export type LojaEncerrada = { id: string; nome: string; suspensa: boolean; encerradaEm: Date };

/** O dono que apagou a conta depois da suspensão pode ter gravado `canceled` por cima. `suspended_at` fica, e só reativar o limpa. */
export const foiSuspensa = (l: { status: unknown; suspended_at: unknown }): boolean => l.status !== "canceled" || !!l.suspended_at;

/** As encerradas até a data, a mais antiga primeiro. */
export async function lojasEncerradasAte(limite: Date): Promise<LojaEncerrada[]> {
  const lojas: LojaEncerrada[] = [];
  for (;;) {
    const { data, error } = await getSupabaseAdmin()
      .from("organizations")
      .select("id, name, status, closed_at, suspended_at")
      .lte("closed_at", limite.toISOString())
      .order("closed_at")
      .order("id")
      .range(lojas.length, lojas.length + PAGINA - 1);
    if (error) throw new Error(`organizations: ${error.message}`);
    lojas.push(...data.map((l) => ({
      id: l.id as string, nome: l.name as string, suspensa: foiSuspensa(l), encerradaEm: new Date(l.closed_at as string),
    })));
    if (data.length < PAGINA) return lojas;
  }
}

/** Nulo: voltou. Senão, o que dizer ao admin. A que começou a ser apagada o banco não deixa voltar. */
export async function reativarLoja(tenantId: string): Promise<{ status: 404 | 409 | 500; mensagem: string } | null> {
  const { data, error } = await getSupabaseAdmin().from("organizations").update({ status: "active", suspended_at: null }).eq("id", tenantId).eq("tenant_id", tenantId).select("id");
  if (error?.code === EM_EXCLUSAO) {
    return { status: 409, mensagem: "Esta loja começou a ser apagada, e o que saiu não volta. Exclua de novo para terminar." };
  }
  if (error) return { status: 500, mensagem: error.message };
  if (!data.length) return { status: 404, mensagem: "Loja não encontrada." };
  esquecerJornada(tenantId);
  return null;
}

export type AvisoAoAdmin = {
  /** Sempre o mesmo para o mesmo aviso: é a chave primária que impede a repetição. */
  id: string;
  type: "info";
  severity: "warning" | "critical";
  title: string;
  message: string;
  tenant_id: string | null;
};

/** Grava no sino do admin e devolve quantos eram novos. */
export async function gravarAvisosAoAdmin(avisos: AvisoAoAdmin[]): Promise<number> {
  if (!avisos.length) return 0;
  const { data, error } = await getSupabaseAdmin().from("admin_alerts").upsert(avisos, { onConflict: "id", ignoreDuplicates: true }).select("id");
  if (error) throw new Error(`admin_alerts: ${error.message}`);
  return data.length;
}

/**
 * Copia IP, data e hora dos acessos dos últimos 6 meses destes logins (Marco Civil, art. 15): o que as sessões abertas e o
 * aceite dos termos têm e ainda não estava gravado. Sempre ANTES de apagar o login, que leva os dois. `ip`: o de quem pede a
 * exclusão agora. O registro de cada entrada é de `lib/auth/registro-de-acesso.ts`.
 */
export async function guardarAcessos(tenantId: string, logins: string[], ip: string | null = null): Promise<number> {
  const { data, error } = await getSupabaseAdmin().rpc("keep_access_records", { p_tenant: tenantId, p_users: logins, p_ip: ip });
  if (error) throw new Error(`keep_access_records: ${error.message}`);
  return data as number;
}

// --- Os registros de acesso que passaram dos 6 meses ----------------------------------------------------------------

/** Seis meses nunca passam de 184 dias: nenhum registro sai antes da hora. */
const DIAS_DO_ACESSO = 184;
/** A rotina apaga uma vez por dia. Passou disto além do prazo, ela falhou mais de uma manhã. */
const DIAS_DE_ATRASO = 2;
const haDias = (dias: number, agora: Date) => new Date(agora.getTime() - dias * 86_400_000).toISOString();

/** Os que a rotina já devia ter apagado. O normal é nenhum. */
export async function contarAcessosVencidos(agora: Date = new Date()): Promise<number> {
  const { count, error } = await getSupabaseAdmin()
    .from("access_records").select("id", { count: "exact", head: true }).lt("accessed_at", haDias(DIAS_DO_ACESSO + DIAS_DE_ATRASO, agora));
  if (error) throw new Error(`access_records: ${error.message}`);
  return count ?? 0;
}

/** De todas as pessoas e todas as lojas: é prazo da política, e não decisão por loja. */
export async function apagarAcessosVencidos(agora: Date = new Date()): Promise<number> {
  const { count, error } = await getSupabaseAdmin().from("access_records").delete({ count: "exact" }).lt("accessed_at", haDias(DIAS_DO_ACESSO, agora));
  if (error) throw new Error(`access_records: ${error.message}`);
  return count ?? 0;
}

// --- A chave "apagar sem o toque" -----------------------------------------------------------------------------------

export type Chave = { ligada: boolean; por: string | null; em: Date | null };

/** Sem linha vale desligada. Não conseguir ler é erro: quem age sozinho para, e o cron acusa. */
export async function lerChave(): Promise<Chave> {
  const { data, error } = await getSupabaseAdmin().from("store_deletion_settings").select("automatic, changed_by, changed_at").maybeSingle();
  if (error) throw new Error(`store_deletion_settings: ${error.message}`);
  return { ligada: data?.automatic === true, por: (data?.changed_by as string | null) ?? null, em: data ? new Date(data.changed_at as string) : null };
}

export const chaveLigada = async (): Promise<boolean> => (await lerChave()).ligada;

export async function gravarChave(ligada: boolean, admin: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("store_deletion_settings")
    .upsert({ only_row: true, automatic: ligada, changed_by: admin, changed_at: new Date().toISOString() }, { onConflict: "only_row" });
  if (error) throw new Error(`store_deletion_settings: ${error.message}`);
}

// --- O que a tela mostra --------------------------------------------------------------------------------------------

export type LojaSemDono = { id: string; nome: string; criadaEm: Date };

/** No ar, mas sem ninguém que tenha aceitado ser dono. Não têm data de encerramento, e a rotina nunca as apaga. */
export async function lojasSemDono(): Promise<LojaSemDono[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("organizations")
    .select("id, name, created_at, memberships()")
    .eq("status", "active")
    .eq("memberships.role", "owner")
    .not("memberships.user_id", "is", null)
    .not("memberships.accepted_at", "is", null)
    .is("memberships", null)
    .order("created_at");
  if (error) throw new Error(`organizations: ${error.message}`);
  return (data as unknown as { id: string; name: string; created_at: string }[]).map((l) => ({ id: l.id, nome: l.name, criadaEm: new Date(l.created_at) }));
}

/** Uma linha do registro. `terminou` nulo: parou no meio. */
export type ExclusaoRegistrada = {
  id: string; loja: string; automatica: boolean; comecou: Date; terminou: Date | null; linhas: Record<string, number>; arquivos: number; bytes: number;
  logins: number; acessos: number;
};

const DO_REGISTRO = "id, tenant_id, automatic, started_at, finished_at, row_counts, file_count, file_bytes, login_count, access_record_count";

async function lerRegistro(comecadas: boolean, limite: number): Promise<ExclusaoRegistrada[]> {
  const todas = getSupabaseAdmin().from("store_deletions").select(DO_REGISTRO);
  const { data, error } = await (comecadas ? todas.is("finished_at", null) : todas.not("finished_at", "is", null)).order("started_at", { ascending: false }).limit(limite);
  if (error) throw new Error(`store_deletions: ${error.message}`);
  return data.map((d) => ({
    id: d.id as string, loja: d.tenant_id as string, automatica: d.automatic as boolean,
    comecou: new Date(d.started_at as string), terminou: d.finished_at ? new Date(d.finished_at as string) : null,
    linhas: d.row_counts as Record<string, number>, arquivos: d.file_count as number, bytes: d.file_bytes as number,
    logins: d.login_count as number, acessos: d.access_record_count as number,
  }));
}

/** As que terminaram, da mais nova para a mais velha. */
export const ultimasExclusoes = (quantas = 20): Promise<ExclusaoRegistrada[]> => lerRegistro(false, quantas);

/** Apareceu dado depois de ela terminar: volta para a lista das que pararam, e terminar de novo tira o resto. */
export async function reabrirExclusao(id: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from("store_deletions").update({ finished_at: null }).eq("id", id);
  if (error) throw new Error(`store_deletions: ${error.message}`);
}

/** As que pararam no meio. `nome` nulo: a loja já saiu, e só falta terminar o resto. */
export async function exclusoesParadas(): Promise<(ExclusaoRegistrada & { nome: string | null })[]> {
  const paradas = await lerRegistro(true, 200);
  if (!paradas.length) return [];
  const { data, error } = await getSupabaseAdmin().from("organizations").select("id, name").in("id", paradas.map((p) => p.loja));
  if (error) throw new Error(`organizations: ${error.message}`);
  const nomes = new Map(data.map((l) => [l.id as string, l.name as string]));
  return paradas.map((p) => ({ ...p, nome: nomes.get(p.loja) ?? null }));
}
