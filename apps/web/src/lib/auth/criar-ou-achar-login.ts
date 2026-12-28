import "server-only";
import type { User } from "@supabase/supabase-js";

import { getSupabaseAdmin } from "@/lib/supabase/server";

const POR_PAGINA = 1000;

/**
 * O login deste e-mail, criado se ainda não existe. Tenta criar primeiro: quem diz se o e-mail já tem dono é o Auth, e não uma lista.
 * Só aí procura, página por página até a vazia, porque a API não acha por e-mail. Nasce sem confirmação: ninguém abriu a caixa ainda.
 */
export async function criarOuAcharLogin(email: string): Promise<User | { error: string }> {
  const { admin } = getSupabaseAdmin().auth;
  const criado = await admin.createUser({ email, email_confirm: false });
  if (criado.data.user) return criado.data.user;
  if (criado.error?.code !== "email_exists") return { error: criado.error?.message ?? "unknown" };

  for (let page = 1; ; page++) {
    const { data, error } = await admin.listUsers({ page, perPage: POR_PAGINA });
    if (error) return { error: error.message };
    const achado = data.users.find((u) => u.email?.toLowerCase() === email);
    if (achado) return achado;
    if (data.users.length === 0) return { error: "o Auth diz que o e-mail já existe, mas ele não está na lista" };
  }
}
