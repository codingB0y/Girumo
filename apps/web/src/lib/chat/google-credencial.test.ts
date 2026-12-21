import assert from "node:assert/strict";
import { test } from "node:test";

import type { TokenDaLoja } from "@/lib/google-ads/token";
import type { ConexaoGoogleAds } from "@/lib/stores/googleads-conexoes";

import { credencialDoGoogle, type DepsDaCredencial } from "./google-credencial";

const CONTA = "1234567890";
const CONEXAO: ConexaoGoogleAds = {
  tenantId: "loja-a",
  status: "ativa",
  refreshTokenEnc: "v1.selado",
  email: "pessoa@exemplo.com.br",
  customerId: CONTA,
  loginCustomerId: "0987654321",
  customerName: "Loja Exemplo",
  ultimoErro: null,
  conectadaPor: "usuario-1",
};

function montar(conexao: ConexaoGoogleAds | null, token: TokenDaLoja = { ok: true, token: "access-loja", conexao: conexao! }) {
  const lidas: string[] = [];
  const pedidos: string[] = [];
  const deps: DepsDaCredencial = {
    ler: async (t) => (lidas.push(t), conexao),
    token: async (t) => (pedidos.push(t), token),
  };
  return { deps, lidas, pedidos };
}

test("conta do chat é a conta escolhida na conexão: modo loja, com o token e a gerente dela", async () => {
  const m = montar(CONEXAO);
  assert.deepEqual(await credencialDoGoogle("loja-a", CONTA, m.deps), { tipo: "loja", token: "access-loja", loginConta: "0987654321", selo: "v1.selado" });
  assert.deepEqual([m.lidas, m.pedidos], [["loja-a"], ["loja-a"]]);
});

test("sem conexão, ou conta diferente: modo Girumo, sem pedir token da loja", async () => {
  for (const conexao of [null, { ...CONEXAO, customerId: "5555555555" }, { ...CONEXAO, customerId: null }]) {
    const m = montar(conexao);
    assert.deepEqual(await credencialDoGoogle("loja-a", CONTA, m.deps), { tipo: "girumo" });
    assert.equal(m.pedidos.length, 0);
  }
});

test("reautorizar não cai para a conta do Girumo", async () => {
  const parada = montar({ ...CONEXAO, status: "reautorizar" });
  assert.deepEqual(await credencialDoGoogle("loja-a", CONTA, parada.deps), { tipo: "reautorizar" });
  assert.equal(parada.pedidos.length, 0);
  assert.deepEqual(await credencialDoGoogle("loja-a", CONTA, montar(CONEXAO, { ok: false, motivo: "reautorizar" }).deps), { tipo: "reautorizar" });
});

test("sem token agora (ou banco fora): sem_entrada, nunca a conta do Girumo", async () => {
  for (const motivo of ["indisponivel", "falhou"] as const) {
    assert.deepEqual(await credencialDoGoogle("loja-a", CONTA, montar(CONEXAO, { ok: false, motivo }).deps), { tipo: "sem_entrada" });
  }
  const caiu = async () => {
    throw new Error("banco");
  };
  assert.deepEqual(await credencialDoGoogle("loja-a", CONTA, { ...montar(CONEXAO).deps, ler: caiu }), { tipo: "sem_entrada" });
});

test("a conta trocada enquanto o token saía: não envia com o token para a conta antiga", async () => {
  const trocada: TokenDaLoja = { ok: true, token: "access-loja", conexao: { ...CONEXAO, customerId: "5555555555" } };
  assert.deepEqual(await credencialDoGoogle("loja-a", CONTA, montar(CONEXAO, trocada).deps), { tipo: "sem_entrada" });
});

test("desconectou no meio: modo Girumo", async () => {
  assert.deepEqual(await credencialDoGoogle("loja-a", CONTA, montar(CONEXAO, { ok: false, motivo: "sem_conexao" }).deps), { tipo: "girumo" });
});
