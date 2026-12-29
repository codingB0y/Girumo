import "server-only";
import { isPlatformAdmin } from "@/lib/admin/is-platform-admin";
import type { SessionClaims } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { CLOCK_SKEW_MS, isSessionRevoked } from "./session-revocation";

/**
 * Acesso a `session_revocations`. A regra de comparação vive em
 * `session-revocation.ts`, que é puro e testável; aqui só há I/O.
 */

/**
 * Marca todas as sessões do usuário como inválidas a partir de agora.
 *
 * Usado pelo logout server-side. `upsert` porque o normal é o usuário nunca ter
 * revogado antes — e revogar de novo é só empurrar o corte para frente.
 *
 * `semFolga`: derruba também o cookie do último segundo, que `isSessionRevoked` deixaria passar. O emitido depois continua valendo.
 */
export async function revokeSessions(authUserId: string, { semFolga = false } = {}): Promise<void> {
  const now = new Date().toISOString();
  const corte = semFolga ? new Date(Date.now() + CLOCK_SKEW_MS).toISOString() : now;
  const { error } = await getSupabaseAdmin()
    .from("session_revocations")
    .upsert(
      { auth_user_id: authUserId, revoked_before: corte, updated_at: now },
      { onConflict: "auth_user_id" },
    );

  if (error) throw new Error(`revokeSessions: ${error.message}`);
}

/**
 * Quando a pessoa encerrou as sessões pela última vez (trocar a senha também encerra), em ms, ou `null`. Erro de banco lança:
 * quem chama decide o que fazer sem a resposta.
 */
export async function sessionsRevokedAt(authUserId: string): Promise<number | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("session_revocations")
    .select("revoked_before")
    .eq("auth_user_id", authUserId)
    .maybeSingle();

  if (error) throw new Error(`sessionsRevokedAt: ${error.message}`);
  return data ? Date.parse(data.revoked_before as string) : null;
}

/**
 * O cookie foi revogado?
 *
 * FALHA ABERTO em erro de banco, de propósito: um Supabase intermitente
 * derrubaria todo mundo ao mesmo tempo, e o custo disso é maior que o da
 * janela em que um token revogado ainda passa. A sessão continua limitada pelos
 * 30 dias do `iat` e por toda a checagem de tenant que vem depois.
 */
export async function isRevoked(authUserId: string, issuedAt: number): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("session_revocations")
    .select("revoked_before")
    .eq("auth_user_id", authUserId)
    .maybeSingle();

  if (error) {
    console.error("[auth] falha ao consultar session_revocations:", error.message);
    return false;
  }

  return isSessionRevoked(issuedAt, data?.revoked_before ?? null);
}

/**
 * A sessão deste cookie foi encerrada? Todo leitor do `dz_session` com banco passa por aqui.
 *
 * No lugar de outra pessoa ela é dos dois: cai quando a pessoa encerra as sessões dela e quando o admin encerra as dele. Cai
 * também quando ele deixa de ser admin, e aqui erro de banco recusa: a troca abre a loja de outra pessoa.
 */
export async function isSessionEnded({ authUserId, impersonatedBy, issuedAt }: SessionClaims): Promise<boolean> {
  if (!impersonatedBy) return isRevoked(authUserId, issuedAt);
  const [daPessoa, doAdmin, segueAdmin] = await Promise.all([isRevoked(authUserId, issuedAt), isRevoked(impersonatedBy, issuedAt), isPlatformAdmin(impersonatedBy)]);
  return daPessoa || doAdmin || !segueAdmin;
}
