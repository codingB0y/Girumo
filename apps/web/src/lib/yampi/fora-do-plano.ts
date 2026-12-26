import "server-only";

import { tamanhoQueFalta } from "@/lib/billing/fora-do-plano";
import type { TamanhoQueFalta } from "@/lib/billing/fora-do-plano-texto";
import { lerConexaoYampi } from "@/lib/stores/yampi-conexoes";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * A trava da Yampi: só para quem o plano não dá E não a usa. Quem já tem conexão, Recuperar ou Rastreio conecta como
 * antes. Todo erro de leitura lança (por isso não usa os getters de `tenant-settings`, que engolem).
 */
export async function yampiForaDoPlano(tenantId: string): Promise<TamanhoQueFalta | null> {
  const falta = await tamanhoQueFalta(tenantId, "yampi");
  return falta && !(await yampiEmUso(tenantId)) ? falta : null;
}

/** A loja tem conexão, Recuperar ou Rastreio? */
export async function yampiEmUso(tenantId: string): Promise<boolean> {
  const conexao = await lerConexaoYampi(tenantId);
  if (conexao && conexao.status !== "desconectada") return true;
  const { data, error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .select("recuperar_enabled, rastreio_enabled")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const modulos = data as { recuperar_enabled?: boolean | null; rastreio_enabled?: boolean | null } | null;
  return !!(modulos?.recuperar_enabled || modulos?.rastreio_enabled);
}
