import "server-only";

import { chavesDaLoja } from "@/lib/stores/jornada-whatsapp";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** O que a tela de Resultados precisa saber antes de desenhar: a loja tem a Jornada? Já chegou visita? O WhatsApp pela API oficial está liberado? */
export type EstadoDaJornada = { enabled: false } | { enabled: true; temVisita: boolean; whatsapp?: true };

export async function estadoDaJornada(tenantId: string): Promise<EstadoDaJornada> {
  const chaves = await chavesDaLoja(tenantId);
  if (!chaves.jornada) return { enabled: false };
  // Visita montada depois (`retroativo`) não conta: ninguém mediu aquela página.
  const visitas = await getSupabaseAdmin()
    .from("journey_visits")
    .select("id")
    .eq("tenant_id", tenantId)
    .in("origin", ["etiqueta", "servidor"])
    .limit(1);
  if (visitas.error) throw new Error(visitas.error.message);
  return { enabled: true, temVisita: (visitas.data?.length ?? 0) > 0, ...(chaves.whatsapp ? { whatsapp: true as const } : {}) };
}
