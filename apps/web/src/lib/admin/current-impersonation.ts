import { isImpersonateFresh } from "@/lib/admin/impersonate-session";
import { IMPERSONATE_COOKIE, SESSION_COOKIE, parseSession, verifyImpersonate } from "@/lib/auth";

/** O que o `dz_impersonate` guarda: quem começou a troca, para voltar, e o que o aviso amarelo mostra. */
export type ImpersonateData = { adminAuthUserId: string; adminEmail?: string; tenantId?: string; tenantName?: string; startedAt: string };

/**
 * A troca em andamento neste navegador.
 *
 * O `dz_impersonate` sozinho não prova isso: ele sobra quando outra pessoa entra aqui depois. Vale só ao lado do `dz_session` da
 * troca que o mesmo admin começou, na mesma loja. `invalid`: assinatura ou prazo. `other-session`: a sessão deste navegador não é a dessa troca.
 */
export async function currentImpersonation(cookies: { get(name: string): { value: string } | undefined }): Promise<ImpersonateData | "invalid" | "other-session"> {
  const data = await verifyImpersonate<ImpersonateData>(cookies.get(IMPERSONATE_COOKIE)?.value);
  // A assinatura não carrega prazo: um cookie copiado não pode virar sessão de super-admin meses depois.
  if (!data?.adminAuthUserId || !isImpersonateFresh(data.startedAt)) return "invalid";
  const session = await parseSession(cookies.get(SESSION_COOKIE)?.value);
  return session?.impersonatedBy === data.adminAuthUserId && session.impersonatedTenantId === data.tenantId ? data : "other-session";
}
