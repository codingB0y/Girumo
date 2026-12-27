import { cookies } from "next/headers";
import { IMPERSONATE_COOKIE, SESSION_COOKIE, parseSession } from "@/lib/auth";
import { isRevoked, revokeSessions } from "@/lib/auth/session-revocation-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/logout — encerra a sessão de verdade.
 *
 * Apagar o cookie só limpa ESTE navegador: o token continuava válido pelos 30
 * dias do `iat`, e uma cópia dele (outro dispositivo, um log, um backup)
 * seguiria entrando. Agora o logout também marca o corte em
 * `session_revocations`, e todo token emitido antes dele passa a ser recusado.
 *
 * No lugar de outra pessoa, quem tocou em "Sair" foi o admin: o corte é dele, e
 * a pessoa continua dentro. A troca cai junto (`isSessionEnded`).
 *
 * Sempre responde ok: o usuário pediu para sair, e falhar aqui só o deixaria
 * preso numa sessão que ele quer encerrar. Se a revogação falhar, o cookie
 * ainda some deste navegador e o erro fica no log.
 */
export async function POST() {
  const jar = await cookies();
  const claims = await parseSession(jar.get(SESSION_COOKIE)?.value);

  if (claims) {
    const quemSai = claims.impersonatedBy ?? claims.authUserId;
    try {
      // Um cookie já encerrado só some deste navegador: o corte novo derrubaria quem entrou de novo depois.
      if (!(await isRevoked(quemSai, claims.issuedAt))) await revokeSessions(quemSai);
    } catch (error) {
      console.error("[auth] logout: falha ao revogar sessoes:", error);
    }
  }

  jar.delete(SESSION_COOKIE);
  jar.delete(IMPERSONATE_COOKIE);
  return Response.json({ ok: true });
}
