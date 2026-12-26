import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { PlanFeature } from "./plan-catalog";

/**
 * O plano desta loja dá o recurso? Loja de antes dos planos P, M e G (lista nula, ou sem linha) pode tudo. Erro de leitura
 * lança: não é "não tem".
 *
 * Jornada, chat e Instagram têm chave própria, e o que o admin ligou à mão fica fora da lista: para esses três, quem
 * responde é a chave.
 */
export async function tenantHasFeature(tenantId: string, feature: PlanFeature): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from("tenant_settings").select("plan_features").eq("tenant_id", tenantId).maybeSingle();
  if (error) throw new Error(error.message);
  const features = (data as { plan_features?: string[] | null } | null)?.plan_features ?? null;
  return features === null || features.includes(feature);
}
