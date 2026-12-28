import assert from "node:assert/strict";
import { test } from "node:test";

import { AJUSTES_PADRAO } from "@/lib/chat/schema";
import { ErroGoogleAds } from "@/lib/google-ads/api";
import { TEXTO_DO_ERRO_DO_GOOGLE_ADS as TEXTO } from "@/lib/google-ads/textos";
import type { ConexaoGoogleAds } from "@/lib/stores/googleads-conexoes";

import { ativarGoogleAdsDaRota, type DepsDeAtivar } from "./google-ads-ativar";
import type { ChatDoPainel } from "./painel";

const CHAT = "11111111-1111-4111-8111-111111111111";
const A = "1234567890";
const G = "0987654321";

const CONEXAO: ConexaoGoogleAds = {
  tenantId: "loja-a",
  status: "ativa",
  refreshTokenEnc: "v1.selado-secreto",
  email: "pessoa@exemplo.com.br",
  customerId: A,
  loginCustomerId: G,
  customerName: "Loja Exemplo",
  ultimoErro: null,
  conectadaPor: "outra-pessoa",
};

const chat = (rev: number, horario = "") =>
  ({ id: CHAT, publicId: "gw_exemplo", rev, ajustes: { ...AJUSTES_PADRAO, horario } }) as unknown as ChatDoPainel;

function montar(sobre: Partial<DepsDeAtivar> = {}) {
  const e = {
    acoes: [] as unknown[],
    salvos: [] as { loja: string; id: string; rev: number; ajustes: unknown }[],
    esquecidos: [] as string[],
    marcados: [] as [string, string, string][],
    logs: [] as string[],
  };
  const deps: DepsDeAtivar = {
    lojaDoChat: async () => ({ tenantId: "loja-a", userId: "usuario-1", actorUserId: "usuario-1" }),
    limite: async () => null,
    chatDaLoja: async (t, id) => (t === "loja-a" && id === CHAT ? chat(7) : null),
    token: async () => ({ ok: true, token: "access-secreto", conexao: CONEXAO }),
    acharOuCriar: async (t, p) => (e.acoes.push([t, p]), { id: "987654321", nome: "Girumo: conversa do chat", criada: true }),
    salvar: async (loja, id, rev, m) => (e.salvos.push({ loja, id, rev, ajustes: m.ajustes }), { ok: true, rev: rev + 1 }),
    esquecer: (p) => void e.esquecidos.push(p),
    marcarReautorizar: async (t, c, s) => void e.marcados.push([t, c, s]),
    ...sobre,
  };
  return { deps, e };
}

const post = () => new Request("https://app.girumo.com.br/api/x", { method: "POST" });
const ativar = (m: ReturnType<typeof montar>, id = CHAT) => ativarGoogleAdsDaRota(post(), id, m.deps);

async function corpoDe(r: Response) {
  const texto = await r.text();
  assert.ok(!texto.includes("secreto"), texto);
  return JSON.parse(texto) as Record<string, unknown>;
}

test("cria a ação na conta escolhida, grava no chat da loja e devolve o rev novo", async () => {
  const m = montar();
  const r = await ativar(m);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await corpoDe(r), {
    googleAds: { conta: A, conversao: "987654321" },
    rev: 8,
    acao: { id: "987654321", nome: "Girumo: conversa do chat", criada: true },
  });
  assert.deepEqual(m.e.acoes, [["access-secreto", { conta: A, loginConta: G }]]);
  assert.deepEqual(m.e.salvos, [
    { loja: "loja-a", id: CHAT, rev: 7, ajustes: { ...AJUSTES_PADRAO, googleAds: { conta: A, conversao: "987654321" } } },
  ]);
  assert.deepEqual(m.e.esquecidos, ["gw_exemplo"]);
});

test("guarda do painel, id malformado, limite e chat de outra loja", async () => {
  const recusa = montar({ lojaDoChat: async () => new Response("{}", { status: 403 }) });
  assert.equal((await ativar(recusa)).status, 403);
  assert.equal((await ativar(montar(), "nao-e-uuid")).status, 404);
  const cheio = montar({ limite: async () => new Response("{}", { status: 429 }) });
  assert.equal((await ativar(cheio)).status, 429);
  const outra = montar({ lojaDoChat: async () => ({ tenantId: "loja-b", userId: "u", actorUserId: "u" }) });
  assert.equal((await ativar(outra)).status, 404);
  for (const m of [recusa, cheio, outra]) assert.equal(m.e.acoes.length + m.e.salvos.length, 0);
});

test("sem conexão, a reconectar, sem credencial e sem conta escolhida", async () => {
  for (const [motivo, status, code] of [
    ["sem_conexao", 409, "sem_conexao"],
    ["reautorizar", 409, "reautorizar"],
    ["indisponivel", 503, "indisponivel"],
    ["falhou", 502, "google"],
  ] as const) {
    const m = montar({ token: async () => ({ ok: false, motivo }) });
    const r = await ativar(m);
    assert.equal(r.status, status, motivo);
    assert.deepEqual(await corpoDe(r), { error: TEXTO[code], code });
    assert.equal(m.e.salvos.length, 0);
  }
  const semConta = montar({ token: async () => ({ ok: true, token: "t", conexao: { ...CONEXAO, customerId: null } }) });
  const r = await ativar(semConta);
  assert.equal(r.status, 409);
  assert.deepEqual(await corpoDe(r), { error: TEXTO.sem_conta, code: "sem_conta" });
  assert.equal(semConta.e.acoes.length, 0);
});

test("erro do Google vira o do contrato e nada é gravado", async () => {
  const m = montar({
    acharOuCriar: async () => {
      throw new ErroGoogleAds("nao_autenticado", 401, "UNAUTHENTICATED");
    },
  });
  const antes = console.error;
  console.error = (...a: unknown[]) => void m.e.logs.push(a.join(" "));
  try {
    const r = await ativar(m);
    assert.equal(r.status, 409);
    assert.equal((await corpoDe(r)).code, "reautorizar");
  } finally {
    console.error = antes;
  }
  assert.deepEqual(m.e.marcados, [["loja-a", "api_401", CONEXAO.refreshTokenEnc]]);
  assert.equal(m.e.salvos.length, 0);
});

test("conflito de rev: relê o chat e tenta uma vez; persistindo, 409 rev", async () => {
  let leituras = 0;
  const salvos: unknown[] = [];
  const m = montar({
    chatDaLoja: async () => (++leituras === 1 ? chat(7) : chat(9, "novo")),
    salvar: async (_t, _i, rev, mudanca) => (salvos.push([rev, mudanca.ajustes?.horario]), rev === 7 ? { ok: false } : { ok: true, rev: 10 }),
  });
  const r = await ativar(m);
  assert.equal(r.status, 200);
  assert.equal((await corpoDe(r)).rev, 10);
  // A segunda gravação parte dos ajustes relidos: não desfaz o que a outra pessoa salvou.
  assert.deepEqual(salvos, [[7, ""], [9, "novo"]]);

  let tentativas = 0;
  const teimoso = montar({ salvar: async () => (tentativas++, { ok: false }) });
  const c = await ativar(teimoso);
  assert.equal(c.status, 409);
  assert.equal((await corpoDe(c)).code, "rev");
  assert.equal(tentativas, 2);
  assert.equal(teimoso.e.esquecidos.length, 0);
});
