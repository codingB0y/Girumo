import { cookies } from "next/headers";
import { LOJA_DA_PLATAFORMA, registrarFim } from "@/lib/admin/registro-da-troca";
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
 * a pessoa continua dentro. A troca cai junto (`isSessionEnded`), e o fim dela
 * fica em `logs` na loja da troca, como no "Voltar ao Admin". Sai uma linha por
 * troca: a que já estava encerrada não grava de novo.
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
    let jaEncerrada = false;
    try {
      // Um cookie já encerrado só some deste navegador: o corte novo derrubaria quem entrou de novo depois.
      jaEncerrada = await isRevoked(quemSai, claims.issuedAt);
      if (!jaEncerrada) await revokeSessions(quemSai);
    } catch (error) {
      console.error("[auth] logout: falha ao revogar sessoes:", error);
    }
    // Mesmo se o corte falhou: a troca saiu deste navegador.
    if (claims.impersonatedBy && !jaEncerrada) {
      await registrarFim({
        tenant_id: claims.impersonatedTenantId ?? LOJA_DA_PLATAFORMA,
        actor_user_id: claims.impersonatedBy,
        level: "info",
        event: "admin.impersonate.end",
        message: "Admin saiu da conta no lugar da loja",
        metadata: { admin_user_id: claims.impersonatedBy, via: "sair" },
      });
    }
  }

  jar.delete(SESSION_COOKIE);
  jar.delete(IMPERSONATE_COOKIE);
  return Response.json({ ok: true });
}
