import assert from "node:assert/strict";
import { test } from "node:test";

import type { EstadoDoGoogleAds } from "@/lib/google-ads/contrato";

import {
  manualPreenchido,
  outraContaNoChat,
  motivoDaVolta,
  pedeRecarregarEstado,
  rotuloDaConta,
  situacaoDoGoogleAds,
  textoDoErro,
  TEXTO_DO_GOOGLE_ADS,
} from "./google-ads-tela";

const SEM: { conta: string | null; conversao: string | null } = { conta: null, conversao: null };
const CONTA = { id: "1234567890", nome: "Loja Exemplo" };
const ativa = (over: Partial<NonNullable<EstadoDoGoogleAds["conexao"]>> = {}): EstadoDoGoogleAds => ({
  disponivel: true,
  conexao: { status: "ativa", email: "pessoa@exemplo.com.br", conta: null, conectadaPorMim: true, ...over },
});
const S = (estado: EstadoDoGoogleAds | null, contaDeServico: string | null = null, googleAdsDoChat: typeof SEM = SEM) =>
  situacaoDoGoogleAds({ estado, contaDeServico, googleAdsDoChat });

test("oculto: sem estado ou indisponível, sem conta de serviço", () => {
  assert.equal(S(null), "oculto");
  assert.equal(S({ disponivel: false, conexao: null }), "oculto");
});
test("so_manual: indisponível, sem conexão, com conta de serviço", () => {
  assert.equal(S({ disponivel: false, conexao: null }, "svc@exemplo.iam"), "so_manual");
});
test("estado nulo com conta de serviço cai no manual", () => {
  assert.equal(S(null, "svc@exemplo.iam"), "so_manual");
});
test("conectar: disponível e sem conexão", () => {
  assert.equal(S({ disponivel: true, conexao: null }), "conectar");
});
test("reconectar", () => {
  assert.equal(S(ativa({ status: "reautorizar" })), "reconectar");
});
test("escolher_conta e aguardando_conta", () => {
  assert.equal(S(ativa()), "escolher_conta");
  assert.equal(S(ativa({ conectadaPorMim: false })), "aguardando_conta");
});
test("ligar: chat sem conta, com outra conta ou sem conversão", () => {
  assert.equal(S(ativa({ conta: CONTA })), "ligar");
  assert.equal(S(ativa({ conta: CONTA }), null, { conta: "0987654321", conversao: "987654321" }), "ligar");
  assert.equal(S(ativa({ conta: CONTA }), null, { conta: "1234567890", conversao: null }), "ligar");
});
test("ligado", () => {
  assert.equal(S(ativa({ conta: CONTA }), null, { conta: "1234567890", conversao: "987654321" }), "ligado");
});
test("conexão existente com disponivel=false ainda é tratada", () => {
  const e = { ...ativa({ conta: CONTA }), disponivel: false };
  assert.equal(S(e, null, { conta: "1234567890", conversao: "987654321" }), "ligado");
});

test("rotuloDaConta", () => {
  assert.equal(rotuloDaConta({ id: "1234567890", nome: "Loja Exemplo" }), "Loja Exemplo (123\u2011456\u20117890)");
  assert.equal(rotuloDaConta({ id: "1234567890", nome: null }), "Conta sem nome (123\u2011456\u20117890)");
  assert.equal(rotuloDaConta({ id: "0987654321", nome: "  " }), "Conta sem nome (098\u2011765\u20114321)");
});

test("textoDoErro", () => {
  assert.equal(textoDoErro({ error: "Faltou algo." }), "Faltou algo.");
  assert.equal(textoDoErro({ error: "Deu ruim.", detalhe: "PERMISSION_DENIED" }), "Deu ruim. Código do Google: PERMISSION_DENIED");
  assert.equal(textoDoErro(null), TEXTO_DO_GOOGLE_ADS.erroPadrao);
  assert.equal(textoDoErro({ error: "" }), TEXTO_DO_GOOGLE_ADS.erroPadrao);
  assert.equal(textoDoErro({ detalhe: "X" }), TEXTO_DO_GOOGLE_ADS.erroPadrao);
});

test("motivoDaVolta", () => {
  assert.equal(motivoDaVolta("conectado")?.texto, "Google conectado.");
  assert.equal(motivoDaVolta("recusado")?.texto, "Você cancelou a conexão com o Google. Nada mudou.");
  assert.equal(motivoDaVolta("sessao")?.texto, "A conexão demorou demais e expirou. Tente de novo.");
  assert.equal(motivoDaVolta("conectado")?.motivo, "conectado");
  assert.equal(motivoDaVolta("xpto"), null);
  assert.equal(motivoDaVolta(null), null);
});

test("carregando vence as outras situações", () => {
  assert.equal(situacaoDoGoogleAds({ estado: null, contaDeServico: "svc@exemplo.iam", googleAdsDoChat: SEM, carregando: true }), "carregando");
  assert.equal(situacaoDoGoogleAds({ estado: null, contaDeServico: null, googleAdsDoChat: SEM, carregando: false }), "oculto");
});

test("manualPreenchido", () => {
  assert.equal(manualPreenchido(SEM), false);
  assert.equal(manualPreenchido({ conta: "1234567890", conversao: null }), true);
  assert.equal(manualPreenchido({ conta: null, conversao: "987654321" }), true);
});

test("pedeRecarregarEstado", () => {
  for (const c of ["reautorizar", "sem_conexao", "sem_conta", "outra_pessoa"]) assert.equal(pedeRecarregarEstado(c), true);
  for (const c of ["rev", "google", "conta_invalida", undefined, null]) assert.equal(pedeRecarregarEstado(c), false);
});

test("outraContaNoChat não quebra o número", () => {
  assert.equal(
    outraContaNoChat("0987654321"),
    "Este chat está apontando para outra conta (098\u2011765\u20114321). Ao ligar, ele passa a usar a conta conectada.",
  );
});

test("textos sem travessão", () => {
  for (const t of Object.values(TEXTO_DO_GOOGLE_ADS)) assert.ok(!/[—–]/.test(String(t)));
});
