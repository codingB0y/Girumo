import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

export type Vistos = { agora: number; hoje: number };

/** Visitantes diferentes que viram o produto. `chaves` é o que a etiqueta grava por ele: SKUs e nome. */
export async function contarQuemViu(tenantId: string, chaves: readonly string[], agora: Date): Promise<Vistos> {
  const { data, error } = await getSupabaseAdmin().rpc("journey_product_viewers", {
    p_tenant: tenantId,
    p_skus: [...chaves],
    p_agora: agora.toISOString(),
  });
  if (error) throw new Error(error.message);
  const lido = data as Partial<Vistos> | null;
  return { agora: Number(lido?.agora) || 0, hoje: Number(lido?.hoje) || 0 };
}
