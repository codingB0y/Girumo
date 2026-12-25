import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const TABLE = "site_photo_imports";

export type FotoDaFila = {
  id: string;
  tenant_id: string;
  url: string;
  kind: "lp-media" | "lp-logo";
  file_id: string;
  ext: "jpg" | "png" | "webp";
  tries: number;
};

export type MudancaDaFoto = {
  status?: "pronta" | "recusada";
  error?: string | null;
  tries?: number;
  next_try_at?: string;
  done_at?: string;
};

/** Reserva as próximas fotos da fila, de qualquer loja. */
export async function pegarLote(limite: number): Promise<FotoDaFila[]> {
  const { data, error } = await getSupabaseAdmin().rpc("site_photo_claim", { p_limite: limite });
  if (error) throw new Error(error.message);
  return (data ?? []) as FotoDaFila[];
}

/** Só grava quem ainda segura a tentativa: se outra rodada pegou a linha depois do prazo, `tries` já é outro. */
export async function fecharFoto(row: Pick<FotoDaFila, "id" | "tenant_id" | "tries">, patch: MudancaDaFoto): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(TABLE)
    .update(patch)
    .eq("tenant_id", row.tenant_id)
    .eq("id", row.id)
    .eq("status", "na_fila")
    .eq("tries", row.tries);
  if (error) throw new Error(error.message);
}
