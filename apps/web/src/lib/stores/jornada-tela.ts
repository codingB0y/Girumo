import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/** O que a tela de Resultados precisa saber antes de desenhar: a loja tem a Jornada? Já chegou visita? */
export type EstadoDaJornada = { enabled: false } | { enabled: true; temVisita: boolean };

export async function estadoDaJornada(tenantId: string): Promise<EstadoDaJornada> {
  const supabase = getSupabaseAdmin();
  const flag = await supabase.from("tenant_settings").select("journey_enabled").eq("tenant_id", tenantId).maybeSingle();
  if (flag.error) throw new Error(flag.error.message);
  if ((flag.data as { journey_enabled?: boolean } | null)?.journey_enabled !== true) return { enabled: false };
  // Visita montada depois (`retroativo`) não conta: ninguém mediu aquela página.
  const visitas = await supabase
    .from("journey_visits")
    .select("id")
    .eq("tenant_id", tenantId)
    .in("origin", ["etiqueta", "servidor"])
    .limit(1);
  if (visitas.error) throw new Error(visitas.error.message);
  return { enabled: true, temVisita: (visitas.data?.length ?? 0) > 0 };
}
