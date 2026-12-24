import "server-only";

import type { LinhaDaTela } from "@/lib/jornada/conversoes/painel";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** O que a tela dos avisos de venda lê. Service-role passa por cima do RLS: o `tenant_id` é a proteção real. */

const PAGINA = 1000;
const MAX_PAGINAS = 20;

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}

/** Da mais nova para a mais velha. `parcial`: parou no teto. */
export async function linhasDaTela(tenantId: string, desde: Date): Promise<{ linhas: LinhaDaTela[]; parcial: boolean }> {
  const linhas: LinhaDaTela[] = [];
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const { data, error } = await getSupabaseAdmin()
      .from("conversion_outbox")
      .select("event, platform, status, reason, value, last_error, occurred_at")
      .eq("tenant_id", tenantId)
      .gte("occurred_at", desde.toISOString())
      .order("occurred_at", { ascending: false })
      .order("id")
      .range(pagina * PAGINA, (pagina + 1) * PAGINA - 1);
    if (error) throw falha("conversion_outbox", error);
    const lidas = (data ?? []) as unknown as LinhaDaTela[];
    linhas.push(...lidas);
    if (lidas.length < PAGINA) return { linhas, parcial: false };
  }
  return { linhas, parcial: true };
}

export async function ultimoErroDoEnvio(tenantId: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin().from("journey_sources").select("last_error").eq("tenant_id", tenantId).eq("source", "conversoes").limit(1);
  if (error) throw falha("journey_sources", error);
  return (data as { last_error: string | null }[] | null)?.[0]?.last_error ?? null;
}
