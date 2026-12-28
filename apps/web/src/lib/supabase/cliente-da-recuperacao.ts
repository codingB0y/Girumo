"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let cliente: SupabaseClient | null = null;

/**
 * O cliente só da página de senha nova. Lê a sessão do link no endereço e a mantém na memória da aba: o comum guardaria a conta
 * do link neste navegador, por cima de quem já estivesse nele.
 */
export function getClienteDaRecuperacao(): SupabaseClient {
  if (cliente) return cliente;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !chave) throw new Error("Variavel publica obrigatoria ausente: NEXT_PUBLIC_SUPABASE_URL ou NEXT_PUBLIC_SUPABASE_ANON_KEY");
  cliente = createClient(url, chave, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: true, storageKey: "girumo-recuperacao" },
  });
  return cliente;
}
