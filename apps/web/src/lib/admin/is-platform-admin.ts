import "server-only";
import { isAdminFromQuery } from "@/lib/admin/platform-admins";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * `true` se este `auth_user_id` é super-admin da plataforma AGORA.
 *
 * Separado de `getAdminContext` porque nem todo caminho tem o admin no cookie de
 * sessão: numa troca a sessão ativa é a do lojista, e o admin só existe como id
 * assinado — que prova quem começou, não que essa pessoa continua autorizada.
 *
 * A autorização é por identidade contra `platform_admins`, nunca por e-mail. O
 * signup cria conta com `email_confirm: true` sem verificar posse do endereço,
 * então uma allowlist de e-mails podia ser reivindicada por quem registrasse o
 * endereço primeiro.
 *
 * Falha fechada: erro de leitura (tabela ausente, rede, permissão) nega o acesso.
 *
 * Arquivo à parte do `admin-guard.ts`, que importa `session-revocation-store.ts`: os dois usam isto.
 */
export async function isPlatformAdmin(authUserId: string): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  const result = await supabase
    .from("platform_admins")
    .select("auth_user_id")
    .eq("auth_user_id", authUserId)
    .maybeSingle();

  return isAdminFromQuery(result);
}
