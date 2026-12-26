import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { concedePlano } from "./entitlements";
import { planByCode, type PlanFeature } from "./plan-catalog";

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

/**
 * O plano da loja dá o Instagram, sem contar o add-on? Quem pergunta é o fim do add-on, para não desligar de quem segue
 * pagando por ele no G. Loja de antes não tem lista: aí responde o plano que está dando acesso a ela, cortesia incluída.
 */
export async function planGivesInstagram(tenantId: string): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  const settings = await supabase.from("tenant_settings").select("plan_features").eq("tenant_id", tenantId).maybeSingle();
  if (settings.error) throw new Error(settings.error.message);
  const features = (settings.data as { plan_features?: string[] | null } | null)?.plan_features ?? null;
  if (features) return features.includes("instagram");

  const { data, error } = await supabase.from("subscriptions").select("status, metadata, current_period_end, plans(code)").eq("tenant_id", tenantId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || !concedePlano(data)) return false;
  const plan = data.plans as unknown as { code?: string } | null;
  return planByCode(plan?.code)?.features.includes("instagram") ?? false;
}
