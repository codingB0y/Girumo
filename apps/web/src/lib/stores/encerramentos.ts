import "server-only";
/**
 * As lojas encerradas, para o admin da plataforma e para o cron: é das poucas stores que olham todas as lojas de propósito.
 * Quem grava `closed_at` é o banco (trigger organizations_closed_at).
 */
import { getSupabaseAdmin } from "@/lib/supabase/server";

const PAGINA = 1000;

/** `suspensa`: fomos nós que a tiramos do ar, e ela pode voltar. As outras, quem encerrou foi o dono. */
export type LojaEncerrada = { id: string; nome: string; suspensa: boolean; encerradaEm: Date };

/** As encerradas até a data, a mais antiga primeiro. */
export async function lojasEncerradasAte(limite: Date): Promise<LojaEncerrada[]> {
  const lojas: LojaEncerrada[] = [];
  for (;;) {
    const { data, error } = await getSupabaseAdmin()
      .from("organizations")
      .select("id, name, status, closed_at")
      .lte("closed_at", limite.toISOString())
      .order("closed_at")
      .order("id")
      .range(lojas.length, lojas.length + PAGINA - 1);
    if (error) throw new Error(`organizations: ${error.message}`);
    lojas.push(...data.map((l) => ({
      id: l.id as string, nome: l.name as string, suspensa: l.status === "suspended", encerradaEm: new Date(l.closed_at as string),
    })));
    if (data.length < PAGINA) return lojas;
  }
}

export type AvisoAoAdmin = {
  /** Sempre o mesmo para o mesmo aviso: é a chave primária que impede a repetição. */
  id: string;
  type: "info";
  severity: "warning" | "critical";
  title: string;
  message: string;
  tenant_id: string;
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
 * aceite dos termos ainda têm. Sempre ANTES de apagar o login, que leva os dois. `ip`: o de quem pede a exclusão agora.
 */
export async function guardarAcessos(tenantId: string, logins: string[], ip: string | null = null): Promise<number> {
  const { data, error } = await getSupabaseAdmin().rpc("keep_access_records", { p_tenant: tenantId, p_users: logins, p_ip: ip });
  if (error) throw new Error(`keep_access_records: ${error.message}`);
  return data as number;
}
