import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * state do OAuth do Google Ads: cópia de `melhorenvio-oauth-states.ts` com outra tabela, outro cookie e o
 * `flow_id` (o chat para onde voltar). O state inteiro só vive no cookie; aqui fica o sha256
 * (`hashDoEstado`, de `bling-oauth-states.ts`), preso à loja e a quem pediu, por 10 minutos e para um uso só.
 */

const TABLE = "googleads_oauth_states";

export const COOKIE_DO_ESTADO_GOOGLE = "googleads_oauth_state";
/** Só as rotas do Google Ads recebem o cookie. */
const CAMINHO_DO_COOKIE = "/api/integracoes/google-ads";

/** Lax e não Strict: o retorno é uma navegação vinda do accounts.google.com. Mesmo Path nos dois lados. */
export function cookieDoEstadoGoogle(valor: string, maxAgeS: number): string {
  return `${COOKIE_DO_ESTADO_GOOGLE}=${valor}; Path=${CAMINHO_DO_COOKIE}; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeS}`;
}

export type PedidoDeEstado = { tenantId: string; userId: string; flowId: string | null };

export async function criarEstadoOAuthGoogle(e: PedidoDeEstado & { stateHash: string; expiraEm: Date }): Promise<void> {
  const supabase = getSupabaseAdmin();
  // Faxina dos cliques em "Conectar" abandonados desta loja; o retorno só apaga o que consome.
  const { error: erroFaxina } = await supabase
    .from(TABLE)
    .delete()
    .eq("tenant_id", e.tenantId)
    .lte("expires_at", new Date().toISOString());
  if (erroFaxina) throw new Error(erroFaxina.message);

  const { error } = await supabase.from(TABLE).insert({
    state_hash: e.stateHash,
    tenant_id: e.tenantId,
    user_id: e.userId,
    flow_id: e.flowId,
    expires_at: e.expiraEm.toISOString(),
  });
  if (error) throw new Error(error.message);
}

/**
 * Sem filtro de loja, de propósito: é o hash que diz de que loja é o pedido. `delete … returning` é a trava
 * de uso único: dois retornos com o mesmo state, só um recebe a linha e o code nunca é trocado duas vezes.
 */
export async function consumirEstadoOAuthGoogle(stateHash: string, agora: Date): Promise<PedidoDeEstado | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .delete()
    .eq("state_hash", stateHash)
    .gt("expires_at", agora.toISOString())
    .select("tenant_id, user_id, flow_id");
  if (error) throw new Error(error.message);
  const linha = (data as Array<{ tenant_id: string; user_id: string; flow_id: string | null }> | null)?.[0];
  return linha ? { tenantId: linha.tenant_id, userId: linha.user_id, flowId: linha.flow_id } : null;
}
