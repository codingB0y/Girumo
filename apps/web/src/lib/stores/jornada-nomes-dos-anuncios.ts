import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/** Até 4 linhas por número (conjunto e anúncio, em duas plataformas): um lote nunca passa das 1.000 linhas do PostgREST. */
const LOTE = 200;

/**
 * O nome que a conta dá a cada conjunto e anúncio, pelo número. Número que a loja não leu fica de fora. O nome é um extra da
 * aba: se a leitura falhar, ela sai com os números.
 */
export async function nomesDosAnuncios(tenantId: string, numeros: readonly string[]): Promise<Map<string, string>> {
  const lotes = Array.from({ length: Math.ceil(numeros.length / LOTE) }, (_, i) => numeros.slice(i * LOTE, (i + 1) * LOTE));
  const respostas = await Promise.all(lotes.map((lote) =>
    getSupabaseAdmin().from("ad_entities").select("external_id, name").eq("tenant_id", tenantId).in("kind", ["conjunto", "anuncio"])
      .in("external_id", lote),
  ));
  const erro = respostas.find((r) => r.error)?.error;
  if (erro) {
    console.error(`[jornada-nomes-dos-anuncios] ${tenantId}: ${erro.message}`);
    return new Map();
  }
  const lidos = respostas.flatMap((r) => (r.data ?? []) as { external_id: string; name: string | null }[]);
  return new Map(lidos.flatMap((e) => (e.name?.trim() ? [[e.external_id, e.name.trim()] as const] : [])));
}
