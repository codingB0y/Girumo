import "server-only";

import { revalidateTag } from "next/cache";

import { tagDaLoja as tagDaBio } from "@/lib/bio/cache";
import { tagDaLoja as tagDoSite } from "@/lib/modelos/cache";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * As etiquetas de cache das páginas públicas da loja, que mostram nome, endereço e WhatsApp dela. Lidas antes de apagar: o
 * endereço de uma página antiga (`/p/<slug>`) só existe na linha dela.
 */
export async function paginasNoCache(tenantId: string): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin().from("landing_pages").select("slug").eq("tenant_id", tenantId);
  if (error) throw new Error(`landing_pages: ${error.message}`);
  return [tagDaBio(tenantId), tagDoSite(tenantId), ...data.map((p) => `lp:${p.slug as string}`)];
}

/** Sem isto a página da loja apagada ainda abre mais uma vez, para o próximo que tiver o endereço. Nunca derruba quem chama. */
export function tirarDoCache(etiquetas: string[]): void {
  try {
    etiquetas.forEach((e) => revalidateTag(e));
  } catch (e) {
    console.error(`[encerramentos] cache das páginas: ${e instanceof Error ? e.message : String(e)}`);
  }
}
