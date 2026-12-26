import "server-only";
import { cookies } from "next/headers";
import { SESSION_COOKIE, parseSession, type SessionClaims } from "@/lib/auth";
import { isRevoked } from "@/lib/auth/session-revocation-store";

// Le a sessao do cookie legado dentro de route handlers Node.
// Rotas novas devem preferir Supabase Auth + tenant_id explicito.
export async function getSessionClaims(): Promise<SessionClaims | null> {
  return claimsFromSessionToken((await cookies()).get(SESSION_COOKIE)?.value);
}

/**
 * Mesma regra do `getTenantContext`: assinatura + prazo e, depois, revogação.
 * Sem esta checagem um cookie encerrado no logout continuava valendo nas rotas
 * de caminho de cookie até os 30 dias do `iat`. Separada do `cookies()` para
 * ser testável fora de um request do Next.
 */
export async function claimsFromSessionToken(token: string | undefined | null): Promise<SessionClaims | null> {
  const claims = await parseSession(token);
  if (!claims) return null;
  if (await isRevoked(claims.authUserId, claims.issuedAt)) return null;
  return claims;
}
