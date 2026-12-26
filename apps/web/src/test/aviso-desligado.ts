import { randomBytes } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * A linha de `journey_sites` com o aviso de cookies desligado, de propósito. A linha que o app cria nasce com ele ligado:
 * o teste que conta com o aviso desligado grava o dele aqui antes.
 */
export async function gravarAvisoDesligado(banco: SupabaseClient, tenantId: string): Promise<void> {
  const consent = { modo: "sem_aviso", versao: 1, texto: null, link: null, sem_visita: true, declarado_em: null, declarado_por: null };
  const mudada = await banco.from("journey_sites").update({ consent }).eq("tenant_id", tenantId).select("tenant_id");
  if (mudada.error) throw new Error(mudada.error.message);
  if (mudada.data.length) return;
  const { error } = await banco.from("journey_sites").insert({ tenant_id: tenantId, site_key: `gs_${randomBytes(8).toString("hex")}`, consent });
  if (error) throw new Error(error.message);
}
