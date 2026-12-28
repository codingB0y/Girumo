"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { linkDeRecuperacaoFalhou, metodosDoToken, sessaoDeRecuperacao, tipoDaFalhaDeLogin } from "@/lib/auth/erros-do-auth";

let cliente: SupabaseClient | null = null;

/**
 * O cliente só da página de senha nova. Lê a sessão do link no endereço e a mantém na memória da aba: o comum guardaria a conta
 * do link neste navegador, por cima de quem já estivesse nele.
 */
function clienteDaRecuperacao(): SupabaseClient {
  if (cliente) return cliente;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !chave) throw new Error("Variavel publica obrigatoria ausente: NEXT_PUBLIC_SUPABASE_URL ou NEXT_PUBLIC_SUPABASE_ANON_KEY");
  cliente = createClient(url, chave, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: true, storageKey: "girumo-recuperacao" },
  });
  return cliente;
}

export type LinkAberto = { estado: "valido"; token: string } | { estado: "vencido" } | { estado: "tente-de-novo" };

/** O código do link ainda não trocado: sai do endereço na hora, e fica aqui para uma nova tentativa. */
let codigo: string | null = null;
let abrindo: Promise<LinkAberto> | null = null;

/**
 * Abre o link que trouxe a pessoa a esta página. Cada código vale uma vez, então duas chamadas juntas (o React repete o efeito
 * em desenvolvimento) recebem a mesma resposta.
 */
export function abrirLinkDeRecuperacao(): Promise<LinkAberto> {
  abrindo ??= abrir()
    .catch((): LinkAberto => ({ estado: "tente-de-novo" }))
    .then((resposta) => {
      if (resposta.estado === "tente-de-novo") abrindo = null;
      return resposta;
    });
  return abrindo;
}

async function abrir(): Promise<LinkAberto> {
  const { hash, search, pathname } = window.location;
  // Link do próprio Supabase, vencido ou já usado: volta com o erro no endereço.
  if (linkDeRecuperacaoFalhou(hash) || linkDeRecuperacaoFalhou(search)) return { estado: "vencido" };

  const doEmail = new URLSearchParams(hash.slice(1)).get("token_hash");
  if (doEmail) {
    codigo = doEmail;
    window.history.replaceState(window.history.state, "", `${pathname}${search}`);
  }

  const { auth } = clienteDaRecuperacao();
  if (codigo) {
    const { error } = await auth.verifyOtp({ token_hash: codigo, type: "recovery" });
    if (error) return { estado: tipoDaFalhaDeLogin(error) === "credencial" ? "vencido" : "tente-de-novo" };
    codigo = null;
  }
  // Sem código, é o link do próprio Supabase: o cliente já leu a sessão do endereço.
  const token = (await auth.getSession()).data.session?.access_token ?? "";
  return sessaoDeRecuperacao(metodosDoToken(token), Date.now() / 1000) ? { estado: "valido", token } : { estado: "vencido" };
}
