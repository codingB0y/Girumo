import assert from "node:assert/strict";
import { test } from "node:test";

import {
  contagemDaLista, envioNaCelula, faixaDoConsentimento, googlePronto, motivoDeVazia, ninguemPodeIr, ordenar, recomendacoes,
  quantasPodemIr, regraDoFormulario, regraMudou, soExcluir, textoDaRegra, textoDaMudanca, type PublicoDaTela,
} from "./tela";

const envio = (m: object = {}) => ({ ligado: true, situacao: null, uso: null, casadosAPartirDe: null, ultimoEnvio: null, erro: null, ...m });
const publico = (id: string, pronta: string | null, m: Partial<PublicoDaTela> = {}): PublicoDaTela => ({
  id, pronta, nome: id, regra: { base: "pagou", dias: 30 }, uso: "fora", ativa: true, achadas: 10, liberadas: 8, contadaEm: "2026-12-23T12:00:00Z",
  google: null, ...m,
}) as PublicoDaTela;

test("exclusões primeiro, prontas na ordem, montadas e as vazias por último", () => {
  const lista = [
    publico("minha", null), publico("sumiu", "sumiu"), publico("vazia", "sacola", { achadas: 0 }), publico("agora", "comprou_agora"),
    publico("pagou", "pagou", { achadas: null }), publico("grupo", "no_grupo"), publico("minha-vazia", null, { achadas: 0 }),
  ];
  assert.deepEqual(ordenar(lista).map((p) => p.id), ["grupo", "agora", "pagou", "sumiu", "minha", "vazia", "minha-vazia"]);
});

test("fora do perfil só aparece com gente", () => {
  assert.deepEqual(ordenar([publico("f", "fora_do_perfil", { achadas: 0 }), publico("g", "fora_do_perfil", { achadas: null })]), []);
  assert.equal(ordenar([publico("h", "fora_do_perfil", { achadas: 3 })]).length, 1);
});

test("cada base vazia tem um motivo", () => {
  assert.equal(motivoDeVazia({ base: "no_grupo", dias: 1 }), "Nenhum grupo administrado pela loja foi lido.");
  assert.equal(motivoDeVazia({ base: "sacola", dias: 14 }), "Ninguém largou a sacola no período.");
  for (const base of ["pagou", "acima_de", "contato_sem_compra", "sumiu", "fora_do_perfil", "viu_produto", "frete"] as const) {
    assert.ok(motivoDeVazia({ base, dias: 30 }).length > 10, base);
  }
});

test("a regra em palavras", () => {
  assert.equal(textoDaRegra({ base: "pagou", dias: 30 }), "Pagou nos últimos 30 dias");
  assert.equal(textoDaRegra({ base: "acima_de", dias: 365, valor: 500 }), "Pedido de R$ 500 ou mais nos últimos 365 dias");
  assert.equal(textoDaRegra({ base: "no_grupo", dias: 1 }), "Quem está nos grupos hoje");
  assert.equal(textoDaRegra({ base: "sacola", dias: 1, produto: "kit", funil: "vip" }), "Largou a sacola no último dia · produto “kit” · funil Grupo VIP");
});

test("contagem: os três números e a data de São Paulo", () => {
  assert.deepEqual(contagemDaLista(publico("a", null, { achadas: null, liberadas: null, contadaEm: null })), ["ainda não contada (sai na próxima hora)"]);
  const p = publico("b", null, { achadas: 1200, liberadas: 1, contadaEm: "2026-12-23T02:00:00Z", google: envio({ casadosAPartirDe: 40 }) });
  assert.deepEqual(contagemDaLista(p), ["1.200 cumprem a regra", "1 pode ir", "o Google reconheceu pelo menos 40%", "contada em 22/12"]);
});

const aviso = (m: object = {}) => ({ ligado: false, vendaSemVisita: true, listaDeclaradaEm: "2026-12-01T00:00:00Z", respostas: null, ...m });

test("ninguém pode ir: diz por quê", () => {
  const p = publico("a", null, { liberadas: 0 });
  assert.equal(ninguemPodeIr(publico("b", null), aviso()), null);
  assert.equal(ninguemPodeIr(publico("c", null, { achadas: 0, liberadas: 0 }), aviso()), null);
  assert.match(ninguemPodeIr(p, aviso({ listaDeclaradaEm: null }))!, /declarar/);
  assert.match(ninguemPodeIr(p, aviso({ ligado: true, vendaSemVisita: false }))!, /nunca abriu o site/);
  assert.match(ninguemPodeIr(p, aviso())!, /telefone ou e-mail/);
  assert.match(ninguemPodeIr(p, null)!, /telefone ou e-mail/);
});

test("faixa do consentimento", () => {
  assert.equal(
    faixaDoConsentimento(aviso({ ligado: true, vendaSemVisita: false, respostas: { pode: 2, soMedir: 1, semResposta: 0 } })),
    "Só vai para a Meta e para o Google quem aceitou. Dos visitantes dos últimos 30 dias, 67% tocaram em Pode.",
  );
  const zero = { pode: 0, soMedir: 0, semResposta: 0 };
  assert.equal(faixaDoConsentimento(aviso({ ligado: true, vendaSemVisita: false, respostas: zero })), "Só vai para a Meta e para o Google quem aceitou.");
  assert.equal(
    faixaDoConsentimento(aviso({ ligado: true, respostas: zero })),
    "De quem visitou o site, só vai quem tocou em Pode. Quem nunca visitou também vai: nas listas, só com a declaração da loja.",
  );
  assert.match(faixaDoConsentimento(aviso()), /^O aviso de cookies está desligado/);
});

test("o Google pode receber? sem leitura, a chave fica", () => {
  assert.equal(googlePronto(null), null);
  assert.equal(googlePronto({ conexao: "ativa", temConta: true }), null);
  assert.equal(googlePronto({ conexao: "sem_conexao", temConta: false }), "falta conectar o Google Ads");
  assert.equal(googlePronto({ conexao: "reautorizar", temConta: true }), "o Google precisa ser conectado de novo");
  assert.equal(googlePronto({ conexao: "ativa", temConta: false }), "falta escolher a conta do Google Ads");
});

test("a célula da plataforma", () => {
  assert.equal(envioNaCelula(null, 10, "google"), null);
  assert.equal(envioNaCelula(envio({ ligado: false, situacao: "pronta" }), 10, "google"), null);
  assert.equal(envioNaCelula(envio(), 10, "google"), "vai na próxima rodada");
  assert.equal(envioNaCelula(envio({ situacao: "pequena" }), 30, "google"), "esperando crescer: faltam 70");
  assert.equal(envioNaCelula(envio({ situacao: "enviando" }), 300, "google"), "mandada, o Google ainda processa");
  assert.equal(envioNaCelula(envio({ situacao: "enviando" }), 300, "meta"), "mandada, a Meta ainda processa");
  assert.equal(envioNaCelula(envio({ situacao: "pronta", casadosAPartirDe: 60 }), 300, "google"), "no Google, reconheceu pelo menos 60%");
  assert.equal(envioNaCelula(envio({ situacao: "erro", erro: "O Google não respondeu." }), 300, "google"), "O Google não respondeu.");
});

test("conta que só exclui", () => {
  assert.equal(soExcluir([publico("a", null)]), false);
  assert.equal(soExcluir([publico("a", null, { google: envio({ uso: "so_excluir", ligado: false }) })]), true);
});

test("recomendações só com gente e com a lista desligada", () => {
  const r = recomendacoes([
    publico("g", "no_grupo", { achadas: 42 }),
    publico("c", "comprou_agora", { achadas: 5, google: envio() }),
    publico("p", "pagou", { achadas: 9 }),
  ]);
  assert.deepEqual(r.map((x) => [x.publico.id, x.titulo]), [["g", "Pare de pagar por quem já está no grupo"]]);
  assert.match(r[0].texto, /42 pessoas/);
  assert.deepEqual(recomendacoes([publico("c", "comprou_agora", { achadas: 0 })]), []);
});

test("o formulário vira a regra, ou diz o que falta", () => {
  const vazio = { base: "pagou" as const, dias: "30", valor: "", produto: "", funil: "todos" };
  assert.deepEqual(regraDoFormulario(vazio), { regra: { base: "pagou", dias: 30 } });
  assert.deepEqual(regraDoFormulario({ ...vazio, base: "no_grupo", dias: "90", funil: "vip" }), { regra: { base: "no_grupo", dias: 1 } });
  assert.deepEqual(regraDoFormulario({ ...vazio, base: "acima_de", valor: "1.250,50" }), { regra: { base: "acima_de", dias: 30, valor: 1250.5 } });
  assert.deepEqual(regraDoFormulario({ ...vazio, base: "sacola", produto: " kit ", funil: "quiz" }), { regra: { base: "sacola", dias: 30, produto: "kit" } });
  assert.deepEqual(regraDoFormulario({ ...vazio, funil: "quiz" }), { regra: { base: "pagou", dias: 30, funil: "quiz" } });
  assert.ok("falta" in regraDoFormulario({ ...vazio, dias: "0" }));
  assert.ok("falta" in regraDoFormulario({ ...vazio, dias: "366" }));
  assert.ok("falta" in regraDoFormulario({ ...vazio, base: "acima_de" }));
});

test("o erro aparece junto da situação, em qualquer uma", () => {
  const erro = "O Google não respondeu.";
  assert.equal(envioNaCelula(envio({ erro }), 300, "google"), `vai na próxima rodada · ${erro}`);
  assert.equal(envioNaCelula(envio({ erro, situacao: "pequena" }), 30, "google"), `esperando crescer: faltam 70 · ${erro}`);
  assert.equal(envioNaCelula(envio({ erro, situacao: "enviando" }), 300, "google"), `mandada, o Google ainda processa · ${erro}`);
  assert.equal(envioNaCelula(envio({ erro, situacao: "pronta" }), 300, "google"), `no Google · ${erro}`);
});

test("lista parada: ninguém entra, em vez de prometer a rodada", () => {
  assert.equal(envioNaCelula(envio(), 300, "google", false), "parada: ninguém entra");
  assert.equal(envioNaCelula(envio({ situacao: "pequena" }), 30, "google", false), "parada: ninguém entra");
  assert.equal(envioNaCelula(envio({ situacao: "pronta" }), 300, "google", false), "no Google");
  assert.deepEqual(contagemDaLista(publico("a", null, { ativa: false, achadas: null, liberadas: null, contadaEm: null })), ["parada: ninguém entra"]);
});

test("pequena sem contagem de quem pode ir, e reconhecidos em 0%", () => {
  assert.equal(envioNaCelula(envio({ situacao: "pequena" }), null, "google"), "esperando a contagem");
  assert.equal(envioNaCelula(envio({ situacao: "pronta", casadosAPartirDe: 0 }), 300, "google"), "no Google, reconheceu menos de 20%");
  assert.ok(contagemDaLista(publico("a", null, { google: envio({ casadosAPartirDe: 0 }) })).includes("o Google reconheceu menos de 20%"));
});

test("contagem de antes da declaração: diz que refaz", () => {
  const p = publico("a", null, { liberadas: 0, contadaEm: "2026-11-30T12:00:00Z" });
  assert.equal(ninguemPodeIr(p, aviso()), "A contagem é de antes da declaração; refaz sozinha em até um dia.");
});

test("na folha de ligar, sem declaração o total de quem pode ir ainda não existe", () => {
  const p = publico("a", null, { achadas: 1200, liberadas: 0 });
  assert.equal(quantasPodemIr(p, null), "Até 1.200 pessoas cumprem a regra. Quantas podem ir é contado depois desta declaração.");
  assert.equal(quantasPodemIr({ ...p, liberadas: 8 }, "2026-12-01T00:00:00Z"), "8 pessoas podem ir.");
  assert.equal(quantasPodemIr(p, "2026-12-24T00:00:00Z"), "Até 1.200 pessoas cumprem a regra. A contagem de quem pode ir é refeita em até um dia.");
  assert.equal(quantasPodemIr(publico("b", null, { achadas: null, liberadas: null, contadaEm: null }), null), "A contagem sai na próxima rodada.");
});

test("valor em reais: ponto com 1 ou 2 dígitos no fim é decimal", () => {
  const f = { base: "acima_de" as const, dias: "30", produto: "", funil: "todos" };
  for (const [texto, valor] of [["99.90", 99.9], ["99.9", 99.9], ["1.250", 1250], ["1.250,50", 1250.5], ["1.250.90", 1250.9]] as const) {
    assert.deepEqual(regraDoFormulario({ ...f, valor: texto }), { regra: { base: "acima_de", dias: 30, valor } }, texto);
  }
});

test("mudar a regra de uma lista ligada: o que confirmar", () => {
  assert.equal(regraMudou({ base: "pagou", dias: 30 }, { dias: 30, base: "pagou", funil: "todos" }), false);
  assert.equal(regraMudou({ base: "pagou", dias: 30 }, { base: "pagou", dias: 31 }), true);
  const ligada = publico("a", null, { google: envio() });
  assert.equal(textoDaMudanca(publico("b", null), 5), null);
  assert.equal(textoDaMudanca(publico("c", null, { google: envio({ ligado: false }) }), 5), null);
  assert.equal(
    textoDaMudanca(ligada, 1200),
    "Esta lista está ligada no Google: na próxima rodada entram as pessoas novas e saem as que não cumprem mais. 1.200 cumprem a regra hoje.",
  );
  assert.match(textoDaMudanca({ ...ligada, ativa: false }, 1)!, /saem as que não cumprem mais; parada, ninguém entra\. 1 cumpre a regra hoje\.$/);
});
