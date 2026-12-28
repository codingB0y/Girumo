"use client";

import { createClient } from "@supabase/supabase-js";

import { aceitaSessaoDoEndereco, OAUTH_CALLBACK_PATH, voltaNoPrazo } from "./sessao-no-endereco";
import { isImpersonating, setImpersonating } from "./troca-no-navegador";

let browserClient: ReturnType<typeof createClient> | null = null;
const ACTIVE_TENANT_KEY = "hubflow_active_tenant_id";
const OAUTH_NEXT_KEY = "hubflow_oauth_next";
/**
 * A hora em que este navegador saiu para o Google. No `localStorage`, onde a volta guarda a sessão: a aba da volta pode ser
 * outra, e o `sessionStorage` é de cada aba.
 */
const OAUTH_STARTED_KEY = "hubflow_oauth_started_at";

export function getSupabaseBrowserClient() {
  if (browserClient) return browserClient;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl) throw new Error("Variavel publica obrigatoria ausente: NEXT_PUBLIC_SUPABASE_URL");
  if (!supabaseAnonKey) throw new Error("Variavel publica obrigatoria ausente: NEXT_PUBLIC_SUPABASE_ANON_KEY");

  // O padrão da biblioteca guarda a sessão que vier em qualquer endereço.
  browserClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      detectSessionInUrl: (url, params) =>
        aceitaSessaoDoEndereco(url, params, window.localStorage.getItem(OAUTH_STARTED_KEY), Date.now()),
    },
  });

  return browserClient;
}

function getActiveTenantId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(ACTIVE_TENANT_KEY);
}

export function setActiveTenantId(tenantId: string | null | undefined) {
  if (typeof window === "undefined") return;
  if (tenantId) window.localStorage.setItem(ACTIVE_TENANT_KEY, tenantId);
  else window.localStorage.removeItem(ACTIVE_TENANT_KEY);
}

/** Chaves da sessão do supabase-js: `sb-<host>-auth-token` (+ `-code-verifier`, `-user`). Ver SupabaseClient: `sb-${hostname.split(".")[0]}-auth-token`. */
const CHAVE_DE_SESSAO = /^sb-.+-auth-token(?:-code-verifier|-user)?$/;

/**
 * Apaga do armazenamento do navegador toda a sessão do supabase-js, sem rede e sem passar pelo
 * cliente, e devolve o access_token que estava lá (ou null). Existe porque `auth.signOut()` faz
 * `POST /logout` antes de apagar e, se a rede falhar, deixa a sessão no aparelho.
 */
export function tirarSessaoSupabase(
  storage: Pick<Storage, "length" | "key" | "getItem" | "removeItem">,
): string | null {
  const chaves: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const chave = storage.key(i);
    if (chave && CHAVE_DE_SESSAO.test(chave)) chaves.push(chave);
  }
  let token: string | null = null;
  for (const chave of chaves) {
    if (chave.endsWith("-auth-token")) {
      try {
        const lido = (JSON.parse(storage.getItem(chave) ?? "null") as { access_token?: unknown } | null)?.access_token;
        if (typeof lido === "string") token = lido;
      } catch {
        // valor ilegível: só apaga
      }
    }
    storage.removeItem(chave);
  }
  return token;
}

export async function persistSupabaseSession(data: {
  accessToken?: string | null;
  refreshToken?: string | null;
  tenantId?: string | null;
}) {
  setActiveTenantId(data.tenantId);
  // Entrou por senha: se antes saiu para o Google e desistiu, aquela volta não é mais esperada.
  window.localStorage.removeItem(OAUTH_STARTED_KEY);

  try {
    if (!data.accessToken || !data.refreshToken) return;
    await getSupabaseBrowserClient().auth.setSession({
      access_token: data.accessToken,
      refresh_token: data.refreshToken,
    });
  } catch (error) {
    console.error("Nao foi possivel persistir sessao Supabase no navegador.", error);
  } finally {
    // Por último: até aqui o token guardado ainda era o do admin.
    setImpersonating(false);
  }
}

/**
 * Guarda o destino pos-login no `sessionStorage` em vez de na URL de retorno.
 *
 * O `redirectTo` precisa estar na allowlist de Redirect URLs do Supabase; manter
 * a URL constante (sem query) torna a allowlist trivial e evita depender de o
 * Supabase preservar query params na volta.
 */
export async function startGoogleOAuth(next: string): Promise<void> {
  window.sessionStorage.setItem(OAUTH_NEXT_KEY, next);
  window.localStorage.setItem(OAUTH_STARTED_KEY, String(Date.now()));

  const { error } = await getSupabaseBrowserClient().auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}${OAUTH_CALLBACK_PATH}` },
  });

  if (error) {
    takeOAuthNext();
    throw error;
  }
}

/** Este navegador saiu para o Google agora há pouco e ainda não voltou? */
export function googleReturnExpected(): boolean {
  return voltaNoPrazo(window.localStorage.getItem(OAUTH_STARTED_KEY), Date.now());
}

/** Le e descarta o destino guardado antes do redirect para o Google, e a marca da ida: cada ida vale uma volta. */
export function takeOAuthNext(): string | null {
  if (typeof window === "undefined") return null;
  const value = window.sessionStorage.getItem(OAUTH_NEXT_KEY);
  window.sessionStorage.removeItem(OAUTH_NEXT_KEY);
  window.localStorage.removeItem(OAUTH_STARTED_KEY);
  return value;
}

export async function authenticatedFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  // Na troca, o token e a loja guardados aqui são os do admin. Só o cookie vale: vencido, dá 401, e nada vai para a loja dele.
  if (isImpersonating()) return fetch(input, init);

  const { data } = await getSupabaseBrowserClient().auth.getSession();
  const headers = new Headers(init.headers);
  const accessToken = data.session?.access_token;
  const tenantId = getActiveTenantId();

  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (tenantId) headers.set("x-tenant-id", tenantId);

  return fetch(input, { ...init, headers });
}
