import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import type { PublicoDaTela } from "@/lib/jornada/publicos/tela";

import { mantendoATrava, PublicosForaDoPlano } from "./fora-do-plano";

const envio = (ligado: boolean) => ({ ligado, situacao: null, uso: null, casadosAPartirDe: null, ultimoEnvio: null, erro: null });
const publico = (id: string, pronta: string | null, m: Partial<PublicoDaTela> = {}) => ({
  id, pronta, nome: id, regra: { base: "pagou", dias: 30 }, uso: "fora", ativa: true, achadas: 10, liberadas: 8, contadaEm: null, google: null, meta: null, ...m,
}) as PublicoDaTela;
const dados = (publicos: PublicoDaTela[], podeMudar = true): PublicosDaLoja => ({
  publicos, podeMudar, foraDoPlano: "g", listaDeclaradaEm: null, termosDoGoogleEm: null, termosDaMetaEm: null,
  meta: { conexao: "pronta", conta: null, contas: [] },
});
const html = (d: PublicosDaLoja, podePedir = true) => renderToStaticMarkup(createElement(PublicosForaDoPlano, { dados: d, podePedir, aoMudar: () => {}, recarregar: () => {} }));

test("travada e sem lista ligada nem montada: só o cartão, com tamanho e preço", () => {
  const h = html(dados([publico("Pronta desligada", "no_grupo", { google: envio(false) })]));
  assert.match(h, /A lista de quem comprou, em dia no seu Google Ads\./);
  assert.match(h, /Vem no G, R\$ 697 por mês\./);
  assert.match(h, />Quero o G</);
  assert.doesNotMatch(h, /Suas listas|<button/);
  assert.doesNotMatch(html(dados([]), false), /Quero o G/);
});

test("travada com listas: cada envio ligado se desliga e cada montada se apaga", () => {
  const h = html(dados([
    publico("No grupo", "no_grupo", { google: envio(true), meta: { ...envio(true), pendencia: null, link: null, poucasReconhecidas: false, jaExisteLa: true } }),
    publico("Clientes de Março", null),
    publico("Pronta desligada", "pagou", { google: envio(false) }),
  ]));
  assert.match(h, /Suas listas/);
  assert.match(h, /Ninguém mais entra nestas listas\. Quem precisa sair continua saindo\./);
  assert.deepEqual([...h.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map((m) => m[1]), [
    "Desligar “No grupo” na Meta", "Desligar “No grupo” no Google", "Apagar “Clientes de Março”",
  ]);
  assert.doesNotMatch(h, /Pronta desligada/);
});

test("travada, quem não pode mudar vê as listas sem botão", () => {
  const h = html(dados([publico("Clientes de Março", null, { google: envio(true) })], false), false);
  assert.match(h, /Clientes de Março/);
  assert.doesNotMatch(h, /<button/);
});

const naMeta = { ...envio(false), pendencia: null, link: null, poucasReconhecidas: false, jaExisteLa: true };
const comMeta = (conexao: PublicosDaLoja["meta"]["conexao"], publicos: PublicoDaTela[], podeMudar = true): PublicosDaLoja => ({
  ...dados(publicos, podeMudar), meta: { conexao, conta: null, contas: [] },
});

test("lista já na Meta e conexão caída ou só de leitura: botão de conectar de novo, mesmo sem lista ligada", () => {
  for (const conexao of ["reconectar", "so_leitura"] as const) {
    const h = html(comMeta(conexao, [publico("No grupo", "no_grupo", { meta: naMeta })]));
    assert.match(h, /Quem precisa sair espera a Meta ser conectada de novo\./);
    assert.doesNotMatch(h, /continua saindo/);
    assert.match(h, /<button[^>]*>Conectar a Meta de novo<\/button>/);
    assert.doesNotMatch(html(comMeta(conexao, [publico("No grupo", "no_grupo", { meta: naMeta })], false)), /<button/);
  }
  for (const conexao of ["pronta", "sem_conexao", "sem_conta", "nao_liberada"] as const) {
    assert.doesNotMatch(html(comMeta(conexao, [publico("No grupo", "no_grupo", { meta: naMeta })])), /Suas listas|Conectar a Meta/);
  }
  assert.doesNotMatch(html(comMeta("reconectar", [publico("No grupo", "no_grupo")])), /Conectar a Meta/);
});

test("Apagar: só sem envio ligado, e não na lista parada que já foi usada", () => {
  const botoes = (p: PublicoDaTela) => [...html(dados([p])).matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(botoes(publico("A", null, { google: envio(true) })), ["Desligar “A” no Google"]);
  assert.deepEqual(botoes(publico("B", null, { ativa: false })), ["Apagar “B”"]);
  for (const usada of [{ meta: naMeta }, { google: { ...envio(false), ultimoEnvio: "2026-12-01T00:00:00Z" } }]) {
    const p = publico("C", null, { ativa: false, ...usada });
    assert.deepEqual(botoes(p), []);
    assert.match(html(dados([p])), /C · montada por você · parada/);
    // Ativa e usada: o Apagar fica, e o 409 oferece parar.
    assert.deepEqual(botoes({ ...p, ativa: true }), ["Apagar “C”"]);
  }
});

test("resposta sem o plano (leitura falhou depois de gravar) não destrava a tela", () => {
  const novos = { ...dados([]), foraDoPlano: undefined };
  delete novos.foraDoPlano;
  assert.equal(mantendoATrava(dados([]), novos).foraDoPlano, "g");
});
