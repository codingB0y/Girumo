import "server-only";
import { cookies } from "next/headers";
import { IMPERSONATE_COOKIE, SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/auth";
import { registrarEntrada } from "@/lib/auth/registro-de-acesso";

/**
 * A pessoa entrou neste navegador (senha, cadastro ou Google): o cookie de sessão e o registro de acesso. O aviso de uma troca de
 * antes sai junto: ele é do admin que esteve aqui, e não dela.
 */
export async function abrirSessao(req: Request, authUserId: string, tenantId: string | null): Promise<void> {
  const token = await signSession(authUserId);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, sessionCookieOptions);
  jar.delete(IMPERSONATE_COOKIE);
  await registrarEntrada({ authUserId, tenantId, headers: req.headers });
}
