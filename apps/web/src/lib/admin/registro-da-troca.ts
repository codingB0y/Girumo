import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export const LOJA_DA_PLATAFORMA = "00000000-0000-0000-0000-000000000001";

type LinhaDoFim = {
  tenant_id: string;
  actor_user_id: string | null;
  level: "info" | "warn";
  event: string;
  message: string;
  metadata: Record<string, string>;
};

/**
 * O fim e a recusa, na loja da troca, como o começo. Falhar aqui não prende o admin: só vai para o log do servidor.
 * 23503 = a conta ou a loja foi apagada no meio, e a chave estrangeira recusa a linha inteira. Grava sem o que sumiu, que
 * continua no metadata. A dona da loja lê estas linhas: nada de e-mail do admin.
 */
export async function registrarFim(linha: LinhaDoFim): Promise<void> {
  const gravar = async (l: LinhaDoFim) => (await getSupabaseAdmin().from("logs").insert(l)).error;
  try {
    let atual = linha;
    let error = await gravar(atual);
    for (let i = 0; i < 2 && error?.code === "23503"; i++) {
      atual = error.message.includes("actor_user_id")
        ? { ...atual, actor_user_id: null }
        : { ...atual, tenant_id: LOJA_DA_PLATAFORMA, metadata: { ...atual.metadata, tenant_id: linha.tenant_id } };
      error = await gravar(atual);
    }
    if (error) console.error(`[admin/impersonate] ${linha.event} sem registro:`, error.message);
  } catch (error) {
    console.error(`[admin/impersonate] ${linha.event} sem registro:`, error);
  }
}
