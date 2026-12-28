import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { authenticatedFetch, persistSupabaseSession, setActiveTenantId } from "./client";
import { encerrarSessaoDoAparelho } from "./encerrar-sessao";
import { isImpersonating, setImpersonating } from "./troca-no-navegador";

/** O cliente do navegador de verdade, com a sessão do admin guardada: o que sai em cada pedido, com e sem a troca. */

const pedidos: { alvo: string; headers: Headers }[] = [];
const dados = new Map<string, string>();

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://projeto.supabase.test";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  pedidos.length = 0;
  dados.clear();
  const localStorage = {
    get length() {
      return dados.size;
    },
    key: (i: number) => [...dados.keys()][i] ?? null,
    getItem: (k: string) => dados.get(k) ?? null,
    setItem: (k: string, v: string) => void dados.set(k, String(v)),
    removeItem: (k: string) => void dados.delete(k),
  };
  const nada = () => undefined;
  const janela = { localStorage, addEventListener: nada, removeEventListener: nada, location: { href: "https://app.exemplo.test/painel" } };
  const documento = { visibilityState: "hidden", addEventListener: nada, removeEventListener: nada };
  // O canal entre abas seguraria o processo do teste aberto: fica sem.
  for (const [nome, value] of Object.entries({ window: janela, document: documento, localStorage, BroadcastChannel: undefined })) {
    Object.defineProperty(globalThis, nome, { value, configurable: true, writable: true });
  }
  globalThis.fetch = async (alvo, init) => {
    pedidos.push({ alvo: String(alvo), headers: new Headers(init?.headers) });
    return Response.json({});
  };
  dados.set("sb-projeto-auth-token", JSON.stringify({
    access_token: "token-do-admin", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: "admin" },
  }));
  setActiveTenantId("loja-do-admin");
});

async function enviado() {
  await authenticatedFetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" } });
  const { headers } = pedidos.at(-1)!;
  return [headers.get("authorization"), headers.get("x-tenant-id"), headers.get("content-type")];
}

test("na troca não saem o token nem a loja do admin; na volta, saem de novo", async () => {
  assert.deepEqual(await enviado(), ["Bearer token-do-admin", "loja-do-admin", "application/json"]);
  setImpersonating(true);
  assert.deepEqual(await enviado(), [null, null, "application/json"]);
  setImpersonating(false);
  assert.deepEqual(await enviado(), ["Bearer token-do-admin", "loja-do-admin", "application/json"]);
});

test("entrar por senha ou cadastro tira a marca, venha ou não a sessão do Supabase", async () => {
  for (const sessao of [{}, { accessToken: "nao-e-um-jwt", refreshToken: "r" }]) {
    setImpersonating(true);
    await persistSupabaseSession({ tenantId: "outra-loja", ...sessao });
    assert.equal(isImpersonating(), false);
  }
});

test("sair tira a marca", async () => {
  setImpersonating(true);
  await encerrarSessaoDoAparelho();
  assert.equal(isImpersonating(), false);
});
