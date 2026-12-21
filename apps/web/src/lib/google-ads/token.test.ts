import assert from "node:assert/strict";
import { test } from "node:test";

import { selar } from "@/lib/security/secret-box";
import { contextoDoRefreshGoogle, type ConexaoGoogleAds } from "@/lib/stores/googleads-conexoes";

import { ErroOAuthGoogle } from "./oauth";
import { tokenDaLoja, type DepsDoTokenDaLoja } from "./token";

const CHAVE = Buffer.alloc(32, 7);
const selo = (refresh: string, loja = "loja-a") => selar(refresh, contextoDoRefreshGoogle(loja), CHAVE);

const CONEXAO: ConexaoGoogleAds = {
  tenantId: "loja-a",
  status: "ativa",
  refreshTokenEnc: selo("refresh-secreto"),
  email: "pessoa@exemplo.com.br",
  customerId: "1234567890",
  loginCustomerId: null,
  customerName: "Loja Exemplo",
  ultimoErro: null,
  conectadaPor: "usuario-1",
};

function montar(sobre: Partial<DepsDoTokenDaLoja> = {}, conexao: () => ConexaoGoogleAds | null = () => CONEXAO) {
  const renovados: string[] = [];
  const marcados: [string, string, string][] = [];
  let agora = 0;
  const deps: DepsDoTokenDaLoja = {
    credenciais: () => ({ clientId: "c", clientSecret: "s" }),
    chave: () => CHAVE,
    ler: async () => conexao(),
    renovar: async (r) => {
      renovados.push(r);
      return { accessToken: `access-${renovados.length}`, expiraEm: new Date(agora + 3_600_000) };
    },
    marcarReautorizar: async (t, c, s) => void marcados.push([t, c, s]),
    agora: () => agora,
    cache: new Map(),
    ...sobre,
  };
  return { deps, renovados, marcados, passar: (ms: number) => (agora += ms) };
}

test("renova com o refresh aberto e devolve a conexão", async () => {
  const m = montar();
  assert.deepEqual(await tokenDaLoja("loja-a", m.deps), { ok: true, token: "access-1", conexao: CONEXAO });
  assert.deepEqual(m.renovados, ["refresh-secreto"]);
});

test("guarda o access token até 60 s antes de vencer", async () => {
  const m = montar();
  await tokenDaLoja("loja-a", m.deps);
  m.passar(3_539_000);
  await tokenDaLoja("loja-a", m.deps);
  assert.equal(m.renovados.length, 1);
  m.passar(2_000);
  const r = await tokenDaLoja("loja-a", m.deps);
  assert.equal(r.ok && r.token, "access-2");
});

test("reconectar não reaproveita o token velho; desconectar também não", async () => {
  let atual: ConexaoGoogleAds | null = CONEXAO;
  const m = montar({}, () => atual);
  await tokenDaLoja("loja-a", m.deps);
  atual = { ...CONEXAO, refreshTokenEnc: selo("refresh-novo") };
  const r = await tokenDaLoja("loja-a", m.deps);
  assert.equal(r.ok && r.token, "access-2");
  assert.deepEqual(m.renovados, ["refresh-secreto", "refresh-novo"]);
  atual = null;
  assert.deepEqual(await tokenDaLoja("loja-a", m.deps), { ok: false, motivo: "sem_conexao" });
});

test("o cache é por loja", async () => {
  const m = montar({ ler: async (t) => ({ ...CONEXAO, tenantId: t, refreshTokenEnc: selo(`refresh-${t}`, t) }) });
  await tokenDaLoja("loja-a", m.deps);
  const b = await tokenDaLoja("loja-b", m.deps);
  assert.equal(b.ok && b.token, "access-2");
});

test("indisponível sem credenciais ou sem chave; sem linha; já em reautorizar não tenta", async () => {
  for (const sobre of [{ credenciais: () => null }, { chave: () => null }]) {
    assert.deepEqual(await tokenDaLoja("loja-a", montar(sobre).deps), { ok: false, motivo: "indisponivel" });
  }
  assert.deepEqual(await tokenDaLoja("loja-a", montar({}, () => null).deps), { ok: false, motivo: "sem_conexao" });
  const m = montar({}, () => ({ ...CONEXAO, status: "reautorizar" }));
  assert.deepEqual(await tokenDaLoja("loja-a", m.deps), { ok: false, motivo: "reautorizar" });
  assert.equal(m.renovados.length, 0);
});

const recusando = (tipo: "concessao_invalida" | "cliente_invalido" | "transitorio") => ({
  renovar: async () => {
    throw new ErroOAuthGoogle(tipo, 400, "x");
  },
});

test("invalid_grant marca reautorizar; cliente inválido é problema do Girumo e não marca; o resto falhou", async () => {
  let m = montar(recusando("concessao_invalida"));
  assert.deepEqual(await tokenDaLoja("loja-a", m.deps), { ok: false, motivo: "reautorizar" });
  assert.deepEqual(m.marcados, [["loja-a", "invalid_grant", CONEXAO.refreshTokenEnc]]);
  m = montar(recusando("cliente_invalido"));
  assert.deepEqual(await tokenDaLoja("loja-a", m.deps), { ok: false, motivo: "indisponivel" });
  assert.deepEqual(m.marcados, []);
  m = montar(recusando("transitorio"));
  assert.deepEqual(await tokenDaLoja("loja-a", m.deps), { ok: false, motivo: "falhou" });
  assert.deepEqual(m.marcados, []);
});

test("selo ilegível marca reautorizar", async () => {
  const alheio = selo("x", "outra-loja");
  const m = montar({}, () => ({ ...CONEXAO, refreshTokenEnc: alheio }));
  assert.deepEqual(await tokenDaLoja("loja-a", m.deps), { ok: false, motivo: "reautorizar" });
  assert.deepEqual(m.marcados, [["loja-a", "selo", alheio]]);
});

test("nunca lança nem loga token: banco fora e marcação falhando", async () => {
  const logs: string[] = [];
  const antes = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = (...a: unknown[]) => void logs.push(a.map(String).join(" "));
  try {
    const caiu = async () => {
      throw new Error("refresh-secreto");
    };
    assert.deepEqual(await tokenDaLoja("loja-a", montar({ ler: caiu }).deps), { ok: false, motivo: "falhou" });
    assert.deepEqual(await tokenDaLoja("loja-a", montar({ renovar: caiu }).deps), { ok: false, motivo: "falhou" });
    const m = montar({ ...recusando("concessao_invalida"), marcarReautorizar: caiu });
    assert.deepEqual(await tokenDaLoja("loja-a", m.deps), { ok: false, motivo: "reautorizar" });
  } finally {
    [console.log, console.warn, console.error] = antes;
  }
  assert.ok(!logs.join(" ").includes("refresh-secreto"));
});
