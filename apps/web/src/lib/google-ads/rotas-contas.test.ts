import assert from "node:assert/strict";
import { test } from "node:test";

import type { ConexaoGoogleAds } from "@/lib/stores/googleads-conexoes";

import { ErroGoogleAds } from "./api";
import { listarContasDaRota, escolherContaDaRota, type DepsRotasDeContas } from "./rotas-contas";
import { TEXTO_DO_ERRO_DO_GOOGLE_ADS as TEXTO } from "./textos";

const APP = "https://app.girumo.com.br";
const A = "1234567890";
const G = "0987654321";

const CONEXAO: ConexaoGoogleAds = {
  tenantId: "loja-a",
  status: "ativa",
  refreshTokenEnc: "v1.selado-secreto",
  email: "pessoa@exemplo.com.br",
  customerId: null,
  loginCustomerId: null,
  customerName: null,
  ultimoErro: null,
  conectadaPor: "usuario-1",
};

function montar(sobre: Partial<DepsRotasDeContas> = {}) {
  const e = {
    limites: [] as [string, number][],
    listas: [] as string[],
    conferidas: [] as unknown[],
    escolhidas: [] as unknown[],
    marcados: [] as [string, string, string][],
    logs: [] as string[],
  };
  const deps: DepsRotasDeContas = {
    contexto: async () => ({ tenantId: "loja-a", actor: "user", role: "owner", authUserId: "usuario-1", actorUserId: "usuario-1", modules: [] }),
    ligado: async () => true,
    limite: async (chave, max) => (e.limites.push([chave, max]), false),
    token: async () => ({ ok: true, token: "access-secreto", conexao: CONEXAO }),
    contas: async (t) => (e.listas.push(t), { contas: [{ id: A, nome: "Loja Exemplo", viaGerente: null }], truncado: false }),
    conferir: async (_t, p) => (e.conferidas.push(p), { id: p.conta, nome: "Loja Exemplo" }),
    escolher: async (t, c, s) => (e.escolhidas.push([t, c, s]), true),
    marcarReautorizar: async (t, c, s) => void e.marcados.push([t, c, s]),
    ...sobre,
  };
  return { deps, e };
}

const get = () => new Request(`${APP}/api/integracoes/google-ads/contas`);
const put = (corpo: unknown) =>
  new Request(`${APP}/api/integracoes/google-ads/conta`, { method: "PUT", body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) });

/** As duas rotas passam pelas mesmas guardas. */
const ROTAS: [string, (d: DepsRotasDeContas) => Promise<Response>][] = [
  ["contas", (d) => listarContasDaRota(get(), d)],
  ["conta", (d) => escolherContaDaRota(put({ conta: A }), d)],
];

async function sobLog<T>(logs: string[], f: () => Promise<T>): Promise<T> {
  const antes = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = (...a: unknown[]) => void logs.push(a.map(String).join(" "));
  try {
    return await f();
  } finally {
    [console.log, console.warn, console.error] = antes;
  }
}

async function corpoDe(r: Response) {
  const texto = await r.text();
  assert.ok(!texto.includes("secreto"), texto);
  return JSON.parse(texto) as Record<string, unknown>;
}

test("contas e conta: respostas do contrato, no-store, sem token", async () => {
  const m = montar();
  const lista = await listarContasDaRota(get(), m.deps);
  assert.equal(lista.status, 200);
  assert.equal(lista.headers.get("cache-control"), "no-store");
  assert.deepEqual(await corpoDe(lista), { contas: [{ id: A, nome: "Loja Exemplo", viaGerente: null }], truncado: false });
  assert.deepEqual(m.e.listas, ["access-secreto"]);

  const r = await escolherContaDaRota(put({ conta: A, viaGerente: G }), m.deps);
  assert.equal(r.status, 200);
  assert.deepEqual(await corpoDe(r), { conta: { id: A, nome: "Loja Exemplo" } });
  assert.deepEqual(m.e.conferidas, [{ conta: A, viaGerente: G }]);
  assert.deepEqual(m.e.escolhidas, [["loja-a", { customerId: A, loginCustomerId: G, customerName: "Loja Exemplo" }, CONEXAO.refreshTokenEnc]]);
  assert.deepEqual(m.e.limites, [["googleads-contas:loja-a", 6], ["googleads-conta:loja-a", 10]]);
});

test("guardas: sem login, papel sem permissão, loja sem chat, limite", async () => {
  for (const [nome, rota] of ROTAS) {
    const anonimo = montar({
      contexto: async () => {
        throw new Response("Não autenticado.", { status: 401 });
      },
    });
    assert.equal((await rota(anonimo.deps)).status, 401, nome);
    for (const role of ["operator", "seller", null] as const) {
      const m = montar({ contexto: async () => ({ tenantId: "loja-a", actor: "user", role, authUserId: "usuario-1", actorUserId: "usuario-1", modules: [] }) });
      assert.equal((await rota(m.deps)).status, 403, `${nome} ${role}`);
      assert.equal(m.e.listas.length + m.e.escolhidas.length, 0);
    }
    const semChat = await rota(montar({ ligado: async () => false }).deps);
    assert.equal(semChat.status, 403, nome);
    assert.equal((await corpoDe(semChat)).code, "chat_disabled");
    const cheio = montar({ limite: async () => true });
    const r = await rota(cheio.deps);
    assert.equal(r.status, 429, nome);
    assert.deepEqual(await corpoDe(r), { error: "Muitas tentativas. Espere um minuto." });
    assert.equal(cheio.e.listas.length + cheio.e.escolhidas.length, 0);
  }
});

test("outra pessoa (dono que não conectou) não lista nem escolhe", async () => {
  for (const [nome, rota] of ROTAS) {
    for (const conectadaPor of ["usuario-2", null]) {
      const m = montar({ token: async () => ({ ok: true, token: "access-secreto", conexao: { ...CONEXAO, conectadaPor } }) });
      const r = await rota(m.deps);
      assert.equal(r.status, 403, nome);
      assert.deepEqual(await corpoDe(r), { error: TEXTO.outra_pessoa, code: "outra_pessoa" });
      assert.equal(m.e.listas.length + m.e.conferidas.length + m.e.escolhidas.length, 0);
    }
  }
});

test("conta: corpo inválido é 400 e nada é conferido", async () => {
  const ruins = ["", "{x", "[]", "null", {}, { conta: "123" }, { conta: 1234567890 }, { conta: A, viaGerente: "abc" }, { conta: `${A}/x` }, `{"conta":"${A}","x":"${"a".repeat(2000)}"}`];
  for (const corpo of ruins) {
    const m = montar();
    assert.equal((await escolherContaDaRota(put(corpo), m.deps)).status, 400, JSON.stringify(corpo));
    assert.equal(m.e.conferidas.length, 0);
  }
  const m = montar();
  assert.equal((await escolherContaDaRota(put({ conta: A, viaGerente: null }), m.deps)).status, 200);
  assert.deepEqual(m.e.conferidas, [{ conta: A, viaGerente: null }]);
});

test("conta que o login não alcança, ou gerente: 422 e nada é gravado", async () => {
  const m = montar({ conferir: async () => null });
  const r = await escolherContaDaRota(put({ conta: A }), m.deps);
  assert.equal(r.status, 422);
  assert.deepEqual(await corpoDe(r), { error: TEXTO.conta_invalida, code: "conta_invalida" });
  assert.equal(m.e.escolhidas.length, 0);
});

test("reconectaram enquanto o Google conferia: nada vale, 403 outra_pessoa", async () => {
  const r = await escolherContaDaRota(put({ conta: A }), montar({ escolher: async () => false }).deps);
  assert.equal(r.status, 403);
  assert.equal((await corpoDe(r)).code, "outra_pessoa");
});

test("cada motivo sem token vira o erro do contrato", async () => {
  for (const [motivo, status, code] of [
    ["sem_conexao", 409, "sem_conexao"],
    ["reautorizar", 409, "reautorizar"],
    ["indisponivel", 503, "indisponivel"],
    ["falhou", 502, "google"],
  ] as const) {
    for (const [nome, rota] of ROTAS) {
      const r = await rota(montar({ token: async () => ({ ok: false, motivo }) }).deps);
      assert.equal(r.status, status, `${nome} ${motivo}`);
      assert.deepEqual(await corpoDe(r), { error: TEXTO[code], code });
    }
  }
});

test("cada erro do Google vira o erro do contrato; log só com loja, tipo e código", async () => {
  const casos = [
    [new ErroGoogleAds("acesso_pendente", 403, "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION"), 503, "acesso_pendente", undefined],
    [new ErroGoogleAds("nao_autenticado", 401, "UNAUTHENTICATED"), 409, "reautorizar", undefined],
    [new ErroGoogleAds("sem_permissao", 401, "NOT_ADS_USER"), 502, "google", "NOT_ADS_USER"],
    [new ErroGoogleAds("limite", 429, null), 502, "google", "HTTP 429"],
    [new ErroGoogleAds("transitorio", null, null), 502, "google", undefined],
  ] as const;
  for (const [erro, status, code, detalhe] of casos) {
    const falha = async () => {
      throw erro;
    };
    for (const [nome, rota] of [
      ["contas", (d: DepsRotasDeContas) => listarContasDaRota(get(), d)],
      ["conta", (d: DepsRotasDeContas) => escolherContaDaRota(put({ conta: A }), d)],
    ] as const) {
      const m = montar({ contas: falha, conferir: falha });
      const r = await sobLog(m.e.logs, () => rota(m.deps));
      assert.equal(r.status, status, `${nome} ${erro.tipo}`);
      assert.deepEqual(await corpoDe(r), { error: TEXTO[code], code, ...(detalhe ? { detalhe } : {}) });
      assert.deepEqual(m.e.logs, [`[google-ads/contas] loja-a: ${erro.tipo} ${erro.codigo ?? ""}`.trimEnd()]);
      assert.deepEqual(m.e.marcados, erro.tipo === "nao_autenticado" ? [["loja-a", "api_401", CONEXAO.refreshTokenEnc]] : []);
    }
  }
});

test("erro inesperado é 500 com mensagem fixa, sem vazar", async () => {
  const m = montar({
    escolher: async () => {
      throw new Error("access-secreto");
    },
  });
  const r = await sobLog(m.e.logs, () => escolherContaDaRota(put({ conta: A }), m.deps));
  assert.equal(r.status, 500);
  await corpoDe(r);
  assert.ok(!m.e.logs.join(" ").includes("secreto"));
});
