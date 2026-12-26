import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { EstadoDaMetaNaTela } from "@/lib/jornada/gasto/meta-contrato";

import { VistaDaMeta, type AcoesDaMeta } from "./cartao-meta";

const acoes: AcoesDaMeta = { conectar: () => {}, desconectar: () => {}, incluir: () => {}, imposto: () => {} };
const html = (estado: EstadoDaMetaNaTela, mensagem: string | null = null) =>
  renderToStaticMarkup(createElement(VistaDaMeta, { estado, ocupado: false, erro: null, mensagem, acoes }));

const CONTA = { id: "act_1", nome: "Conta Exemplo", impostoPct: null, status: "ativa" as const, ultimaLeitura: "2026-12-24T12:00:00Z", erro: null, incluida: true, somaNoTotal: true, aviso: null };
const CONECTADA: EstadoDaMetaNaTela = {
  liberada: true, conectada: true, reautorizar: false, contas: [CONTA], impostoSugerido: 13.83,
  campanhas: [{ nome: "Campanha Exemplo", sete: 10, trinta: 40.5 }], trocados: [{ campanha: "verao", de: "2026-12-01", ate: "2026-12-20" }],
};

test("loja sem liberação nem conexão: não aparece nada", () => {
  assert.equal(html({ liberada: false, conectada: false }), "");
});

test("liberada sem conexão: só o Conectar, dizendo que só lê", () => {
  const h = html({ ...CONECTADA, conectada: false, contas: [], campanhas: [], trocados: [] } as EstadoDaMetaNaTela);
  assert.match(h, />Conectar</);
  assert.match(h, /só lê/i);
  assert.doesNotMatch(h, /Desconectar/);
});

test("conectada: conta, sem imposto com 13,83 sugerido, gasto por campanha e o que foi trocado", () => {
  const h = html(CONECTADA);
  for (const t of ["Conta Exemplo", "sem imposto", "13,83", "Confirmar imposto", "Campanha Exemplo", "40,50", "trocado pelo automático", "verao", "Desconectar"]) assert.match(h, new RegExp(t), t);
});

test("imposto confirmado, conta fora da soma e conexão caída", () => {
  const h = html({ ...CONECTADA, reautorizar: true, contas: [{ ...CONTA, impostoPct: 13.83, incluida: false, somaNoTotal: false, aviso: "Esta conta está em USD." }] } as EstadoDaMetaNaTela);
  assert.match(h, /Conectar de novo/);
  assert.match(h, /imposto de 13,83%/);
  assert.match(h, /Tirar o imposto/);
  assert.match(h, /Esta conta está em USD/);
});

test("conexão feita mas a liberação saiu: dá para desconectar, não para conectar", () => {
  const h = html({ ...CONECTADA, liberada: false, reautorizar: true } as EstadoDaMetaNaTela);
  assert.match(h, /Desconectar/);
  assert.doesNotMatch(h, /Conectar de novo/);
});

test("mensagem da volta", () => {
  assert.match(html(CONECTADA, "Conectado."), /Conectado\./);
});

test("fora do plano com conexão: só o título, que continua conectada e Desconectar", () => {
  const travada = { ...CONECTADA, contas: [], campanhas: [], trocados: [], foraDoPlano: "m" } as EstadoDaMetaNaTela;
  const h = html(travada, "Conectado. O gasto aparece aqui depois da próxima leitura, em até 6 horas.");
  assert.match(h, /Gasto automático da Meta/);
  assert.match(h, /A Meta continua conectada\./);
  assert.match(h, />Desconectar</);
  assert.doesNotMatch(h, /próxima leitura|só lê|Conectar de novo/);
  const caida = html({ ...travada, reautorizar: true } as EstadoDaMetaNaTela);
  assert.match(caida, /A conexão caiu/);
  assert.match(caida, />Conectar de novo</);
  assert.doesNotMatch(html({ ...travada, reautorizar: true, liberada: false } as EstadoDaMetaNaTela), /Conectar de novo/);
});
