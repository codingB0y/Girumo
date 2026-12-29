import "server-only";
import type { User } from "@supabase/supabase-js";

import { jaEntrou, lojasDaPessoa } from "@/lib/auth/convite-da-loja";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const POR_PAGINA = 1000;

/** O login deste e-mail (em minúsculas), ou `null`. A API não acha por e-mail: vai página por página até a vazia. Lança se o Auth falhar. */
export async function acharLogin(email: string): Promise<User | null> {
  const { admin } = getSupabaseAdmin().auth;
  for (let page = 1; ; page++) {
    const { data, error } = await admin.listUsers({ page, perPage: POR_PAGINA });
    if (error) throw new Error(`auth: ${error.status} ${error.code}`);
    const achado = data.users.find((u) => u.email?.toLowerCase() === email);
    if (achado) return achado;
    if (data.users.length === 0) return null;
  }
}

/** Nasce sem confirmação: ninguém abriu a caixa ainda. `"ja_existe"`: alguém abriu a conta antes, e quem chama decide o que fazer. */
export async function criarLogin(email: string): Promise<User | "ja_existe" | { error: string }> {
  const { data, error } = await getSupabaseAdmin().auth.admin.createUser({ email, email_confirm: false });
  if (data.user) return data.user;
  return error?.code === "email_exists" ? "ja_existe" : { error: error?.message ?? "unknown" };
}

/** O que o admin vê antes de dar uma loja a uma conta que já existe. `stores`: da mais antiga para a mais nova. */
export type ContaExistente = { id: string; createdAt: string; lastSignInAt: string | null; entered: boolean; stores: string[] };

/** Lança se o banco falhar: sem saber de quem é a conta, não há o que perguntar. */
export async function resumoDaConta(pessoa: User): Promise<ContaExistente> {
  const [entered, lojas] = await Promise.all([jaEntrou(pessoa), lojasDaPessoa(pessoa.id)]);
  const { data, error } = await getSupabaseAdmin().from("organizations").select("id, name").in("id", lojas);
  if (error) throw new Error(`organizations: ${error.code}`);
  const nomes = new Map(data.map((loja) => [String(loja.id), String(loja.name)]));
  return {
    id: pessoa.id,
    createdAt: pessoa.created_at,
    lastSignInAt: pessoa.last_sign_in_at ?? null,
    entered,
    stores: lojas.flatMap((id) => nomes.get(id) ?? []),
  };
}
