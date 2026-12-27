import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { beforeEach, test } from "node:test";

/** O cliente do navegador de verdade, com o auth-js instalado, num navegador de mentira: só a rede e o `window` são trocados. */

const CHAVE = "hubflow_oauth_started_at";
const PESSOA = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "dona@loja.test", aud: "authenticated", app_metadata: {}, user_metadata: {} };
const FRAGMENTO = "#access_token=a.b.c&refresh_token=r&token_type=bearer&expires_in=3600";

function armazem(): Storage {
  const dados = new Map<string, string>();
  return {
    get length() {
      return dados.size;
    },
    key: (i: number) => [...dados.keys()][i] ?? null,
    getItem: (k: string) => dados.get(k) ?? null,
    setItem: (k: string, v: string) => void dados.set(k, String(v)),
    removeItem: (k: string) => void dados.delete(k),
    clear: () => dados.clear(),
  };
}

const rede: string[] = [];
const carregar = createRequire(import.meta.url);

/** Abre um endereço: página nova, módulo novo. O armazenamento fica, como no navegador. */
function abrir(endereco: string): typeof import("./client") {
  const url = new URL(endereco, "https://app.exemplo.test");
  const location = { href: url.href, origin: url.origin, hash: url.hash, pathname: url.pathname, search: url.search, assign: (ida: string) => void rede.push(ida) };
  Object.assign(globalThis.window, { location });
  delete carregar.cache[carregar.resolve("./client.ts")];
  return carregar("./client.ts") as typeof import("./client");
}
const guardada = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k) => k?.startsWith("sb-"));

// O canal entre abas seguraria o processo do teste aberto: fica sem.
beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://projeto.supabase.test";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  rede.length = 0;
  const [local, sessao] = [armazem(), armazem()];
  const nada = () => undefined;
  const janela = { localStorage: local, sessionStorage: sessao, addEventListener: nada, removeEventListener: nada };
  const documento = { visibilityState: "hidden", addEventListener: nada, removeEventListener: nada };
  for (const [nome, value] of Object.entries({ window: janela, document: documento, localStorage: local, sessionStorage: sessao, BroadcastChannel: undefined })) {
    Object.defineProperty(globalThis, nome, { value, configurable: true, writable: true });
  }
  globalThis.fetch = async (alvo) => {
    rede.push(String(alvo instanceof Request ? alvo.url : alvo));
    return Response.json(PESSOA);
  };
});

test("sem a marca, a sessão do endereço não é lida nem guardada", async () => {
  const cliente = abrir(`/auth/callback${FRAGMENTO}`);
  assert.equal(cliente.googleReturnExpected(), false);
  const { data } = await cliente.getSupabaseBrowserClient().auth.getSession();
  assert.equal(data.session, null);
  assert.deepEqual([rede, guardada()], [[], []]);
});

test("quem saiu para o Google por aqui volta com a sessão, e a marca vale uma vez só", async () => {
  await (abrir("/login")).startGoogleOAuth("/painel/grupos");
  assert.match(rede[0], /\/auth\/v1\/authorize\?provider=google/);
  assert.ok(Math.abs(Date.now() - Number(localStorage.getItem(CHAVE))) < 5_000);

  const volta = abrir(`/auth/callback${FRAGMENTO}`);
  assert.equal(volta.googleReturnExpected(), true);
  const { data } = await volta.getSupabaseBrowserClient().auth.getSession();
  assert.equal(data.session?.user.id, PESSOA.id);
  assert.equal(guardada().length, 1);
  assert.equal(volta.takeOAuthNext(), "/painel/grupos");
  assert.deepEqual([localStorage.getItem(CHAVE), volta.takeOAuthNext(), volta.googleReturnExpected()], [null, null, false]);
});

test("quem desistiu do Google e entrou por senha não deixa a marca para trás", async () => {
  const cliente = abrir("/login");
  await cliente.startGoogleOAuth("/painel");
  await cliente.persistSupabaseSession({ tenantId: "loja" });
  assert.equal(cliente.googleReturnExpected(), false);
});

test("fora da volta do Google, a sessão de quem está logado não é trocada pela do endereço", async () => {
  localStorage.setItem(CHAVE, String(Date.now()));
  const minha = { access_token: "minha", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: PESSOA };
  localStorage.setItem("sb-projeto-auth-token", JSON.stringify(minha));
  const { data } = await (abrir(`/painel${FRAGMENTO}`)).getSupabaseBrowserClient().auth.getSession();
  assert.equal(data.session?.access_token, "minha");
  assert.deepEqual(rede, []);
});
