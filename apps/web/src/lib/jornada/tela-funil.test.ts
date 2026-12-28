import assert from "node:assert/strict";
import { test } from "node:test";

import type { LinhaDoCorte, RelatorioDaJornada } from "./relatorio";
import {
  comparacaoDoVendido, contaDeQuemChamou, duracao, consultaDoRelatorio, consultaDosCortes, custoPorPessoa, dicaDeQuemParou, diasDoPeriodo, medidaNoMeio,
  ehRespostaDoRelatorio, ehRespostaDosCortes, enderecoDosFiltros, enderecoDaPlanilha, fatia,
  FILTROS_PADRAO, enderecoComMudanca, resumoDoDia, ROTULO_DO_CUSTO, larguraDaFaixa, lerFiltros, notasDoCorte, numerosDaLoja, passagem, semVenda, tabelaDoCorte, mensagemDoErro,
} from "./tela-funil";

const AGORA = new Date("2026-12-24T15:00:00Z");
const ler = (s: string) => lerFiltros(new URLSearchParams(s));

test("filtros: padrão, valores da URL e lixo", () => {
  assert.deepEqual(ler(""), FILTROS_PADRAO);
  assert.deepEqual(ler("periodo=7d&credito=primeiro&funil=vip&por=produto"), {
    atalho: "7d", credito: "primeiro", funil: "vip", por: "produto",
  });
  assert.deepEqual(ler("periodo=1ano&credito=x&funil=<script>&por=funil"), FILTROS_PADRAO);
  assert.equal(ler("funil=f_natal").funil, "f_natal");
});

test("endereço: só o que foge do padrão, e volta igual", () => {
  assert.equal(enderecoDosFiltros(FILTROS_PADRAO), "/painel/resultados");
  const f = ler("periodo=mes&funil=bio&por=pagina");
  assert.equal(enderecoDosFiltros(f), "/painel/resultados?periodo=mes&funil=bio&por=pagina");
});

test("consultas e planilha mandam o período em datas", () => {
  assert.equal(consultaDoRelatorio(FILTROS_PADRAO, AGORA), "de=2026-11-25&ate=2026-12-24&funil=todos&credito=ultimo");
  assert.equal(consultaDosCortes(FILTROS_PADRAO, AGORA), "de=2026-11-25&ate=2026-12-24&funil=todos&credito=ultimo&por=origem");
  assert.equal(enderecoDaPlanilha(FILTROS_PADRAO, AGORA), `/api/jornada/planilha?${consultaDosCortes(FILTROS_PADRAO, AGORA)}`);
});

test("porcentagem só com base de 20 ou mais", () => {
  assert.equal(fatia(5, 19), "5 de 19");
  assert.equal(fatia(5, 20), "25%");
  assert.equal(fatia(1, 40), "2,5%");
  assert.equal(fatia(3, 0), null);
  assert.equal(passagem(5, null), null);
  assert.equal(passagem(0, 0), null);
  assert.equal(passagem(12, 19), "12 de 19 seguiram");
  assert.equal(passagem(6310, 18420), "34% seguiram");
});

test("largura da faixa: proporcional, piso de 12%", () => {
  assert.equal(larguraDaFaixa(100, 100), 100);
  assert.equal(larguraDaFaixa(50, 100), 50);
  assert.equal(larguraDaFaixa(1, 1000), 12);
  assert.equal(larguraDaFaixa(0, 0), 12);
});

test("custo por pessoa: sem gasto não existe", () => {
  assert.equal(custoPorPessoa(null, 100), null);
  assert.equal(custoPorPessoa(0, 100), null);
  assert.equal(custoPorPessoa(100, 0), null);
  assert.equal(custoPorPessoa(100, 40), "R$\u00a02,50");
});

test("loja medida desde o meio do período: diz desde quando, e o custo por pessoa espera", () => {
  const periodo = { de: "2026-11-29", ate: "2026-12-28" };
  assert.equal(medidaNoMeio(periodo, "2026-12-04", false), "As visitas são contadas desde 4 de dezembro. Quem veio antes e não voltou fica fora do funil.");
  assert.equal(medidaNoMeio(periodo, "2026-12-04", true),
    "As visitas são contadas desde 4 de dezembro. Quem veio antes e não voltou fica fora do funil, e o custo por pessoa só sai em período que comece nesse dia ou depois.");
  // O dia seguinte ao começo já deixa um dia de fora; o próprio dia, não.
  assert.match(medidaNoMeio(periodo, "2026-11-30", true)!, /desde 30 de novembro/);
  for (const desde of ["2026-11-29", "2026-08-01", null]) assert.equal(medidaNoMeio(periodo, desde, true), null);
});

test("dica de quem parou: depende da faixa seguinte", () => {
  assert.match(dicaDeQuemParou("whatsapp", "contato"), /mensagem pode não ter sido mandada/);
  assert.match(dicaDeQuemParou("whatsapp", "pedido"), /ainda não têm pedido/);
  assert.doesNotMatch(dicaDeQuemParou("visita", "interesse"), /Clientes|cookies/);
});

test("comparação com o período anterior", () => {
  assert.equal(comparacaoDoVendido(118, { vendido: 100, pagos: 30 }).texto, "18% a mais que no período anterior");
  assert.equal(comparacaoDoVendido(50, { vendido: 100, pagos: 30 }).tom, "queda");
  assert.match(comparacaoDoVendido(50, { vendido: 100, pagos: 3 }).texto, /^No período anterior: R\$\s100 \(3 pedidos\)$/);
  assert.equal(comparacaoDoVendido(50, { vendido: 0, pagos: 0 }).texto, "Sem venda no período anterior");
});

const relatorio = (muda: Partial<RelatorioDaJornada> = {}): RelatorioDaJornada => ({
  vendido: 1000, pagos: 40, abertos: 5, gasto: 100,
  anterior: { vendido: 800, pagos: 30 },
  certeza: { confirmada: 500, telefone: 300, declarada: 10, nenhuma: 190 },
  tipos: [{ tipo: "pago", valor: 660, pedidos: 25 }, { tipo: "sem", valor: 340, pedidos: 20 }],
  dias: [], funis: [], anuncios: null, doFunil: { vendido: 1000, pedidos: 45, gasto: 100 }, faixas: [], fora: null, conversas: null,
  ...muda,
});

test("os quatro números", () => {
  const n = numerosDaLoja(relatorio());
  assert.deepEqual(n.map((c) => c.nome), ["Vendido", "Pedidos pagos", "Vendas com origem conhecida", "Gasto em anúncio"]);
  assert.equal(n[2].valor, "66%");
  assert.match(n[2].nota, /340 ainda sem origem/);
  assert.equal(n[3].nota, "Voltou 6,6 vezes nas vendas que vieram de anúncio");
});

test("sem `ads:manage` o cartão do gasto não existe; gasto zero é dito", () => {
  assert.equal(numerosDaLoja(relatorio({ gasto: null })).length, 3);
  assert.equal(numerosDaLoja(relatorio({ gasto: 0 }))[3].nota, "Nenhum gasto lançado");
});

test("o cartão do gasto mostra todo o gasto, e o retorno só de quem tem conta lida", () => {
  const anuncios = {
    google: { conta: true, gasto: 90, vendido: 45, pedidos: 1, visitas: 10 },
    meta: { conta: null, gasto: 0, vendido: 615, pedidos: 24, visitas: 90 },
    outra: { conta: null, gasto: 0, vendido: 0, pedidos: 0, visitas: 0 },
  };
  const { valor, nota } = numerosDaLoja(relatorio({ anuncios }))[3];
  assert.match(valor, /^R\$\s100$/);
  assert.equal(nota, "No Google, voltou pelo menos 0,5 vez. A conta da Meta não está conectada.");
});

test("com menos de 20 pedidos a origem conhecida sai em reais", () => {
  assert.match(numerosDaLoja(relatorio({ pagos: 4 }))[2].valor, /R\$\s660/);
});

test("sem venda no período", () => {
  assert.equal(semVenda(relatorio({ vendido: 0, pagos: 0 })), true);
  assert.equal(semVenda(relatorio()), false);
});

test("dias: preenche os que faltam e soma por tipo na ordem", () => {
  const dias = diasDoPeriodo({ de: "2026-12-01", ate: "2026-12-03" }, [
    { dia: "2026-12-03", tipo: "sem", valor: 5 },
    { dia: "2026-12-03", tipo: "pago", valor: 10 },
  ]);
  assert.deepEqual(dias.map((d) => [d.dia, d.total]), [["2026-12-01", 0], ["2026-12-02", 0], ["2026-12-03", 15]]);
  assert.deepEqual(dias[2].partes.map((p) => p.tipo), ["pago", "sem"]);
  assert.equal(dias[2].nome, "3 de dezembro");
  assert.equal(dias[2].curto, "3 dez");
});

const linha = (muda: Partial<LinhaDoCorte> = {}): LinhaDoCorte => ({
  chave: "a", nome: "Google", detalhe: "anúncio", tipo: "pago", estimado: false,
  visitas: 100, contatos: 10, pedidos: 5, vendido: 500, viram: null, naSacola: null, gasto: 100, retorno: 5,
  ...muda,
});

test("corte por origem: gasto e retorno somem quando ninguém tem", () => {
  const com = tabelaDoCorte("origem", [linha()]);
  assert.deepEqual(com.colunas, ["Visitas", "Contatos", "Pedidos", "Vendido", "Gasto", "Retorno"]);
  assert.equal(com.linhas[0].celulas[5], "5,0×");
  const sem = tabelaDoCorte("origem", [linha({ gasto: null, retorno: null })]);
  assert.deepEqual(sem.colunas, ["Visitas", "Contatos", "Pedidos", "Vendido"]);
  assert.equal(sem.linhas[0].celulas.length, 4);
});

test("corte por origem: diz o que é Direto e onde resolver, só quando ele está na tabela", () => {
  const notas = (por: "origem" | "campanha", ...linhas: LinhaDoCorte[]) =>
    notasDoCorte(por, { de: "2026-12-01", ate: "2026-12-03" }, linhas, linhas.length).join(" ");
  const direto = linha({ tipo: "direto" });
  assert.match(notas("origem", linha(), direto), /Direto é quem digitou o endereço ou abriu um link que não diz de onde veio\. O “Link para postar”, em Rastreamento,/);
  assert.doesNotMatch(notas("origem", linha()), /Direto/);
  // Visita direta não tem campanha: ali a frase não explica linha nenhuma.
  assert.doesNotMatch(notas("campanha", direto), /Direto/);
});

test("linha estimada leva ≈", () => {
  const t = tabelaDoCorte("palavra", [linha({ estimado: true, gasto: null, retorno: null })]);
  assert.deepEqual(t.linhas[0].celulas.map((c) => c.startsWith("≈ ")), [false, true, true, true]);
});

test("cortes por página e por produto têm as taxas, em número com base pequena", () => {
  const pagina = tabelaDoCorte("pagina", [linha({ visitas: 10, contatos: 2, pedidos: 1 })]);
  assert.deepEqual(pagina.colunas, ["Visitas", "Contatos", "Pedidos", "Vendido", "Contato", "Compra"]);
  assert.deepEqual(pagina.linhas[0].celulas.slice(4), ["2 de 10", "1 de 10"]);
  const produto = tabelaDoCorte("produto", [linha({ viram: 200, naSacola: 30, pedidos: 10 })]);
  assert.deepEqual(produto.colunas, ["Viram", "Na sacola", "Pedidos", "Vendido", "Sacola", "Compra"]);
  assert.deepEqual(produto.linhas[0].celulas.slice(4), ["15%", "5,0%"]);
});

test("respostas tortas não viram dado", () => {
  assert.equal(ehRespostaDoRelatorio({ periodo: { de: "a", ate: "b" }, relatorio: relatorio() }), true);
  assert.equal(ehRespostaDoRelatorio({ error: "x" }), false);
  assert.equal(ehRespostaDosCortes({ linhas: [linha()], total: 1, por: "origem", periodo: {} }), true);
  assert.equal(ehRespostaDosCortes([]), false);
});

test("taxa maior que o todo não é taxa", () => {
  const pagina = tabelaDoCorte("pagina", [linha({ visitas: 3, contatos: 4, pedidos: 15 })]);
  assert.deepEqual(pagina.linhas[0].celulas.slice(4), ["–", "–"]);
  const produto = tabelaDoCorte("produto", [linha({ viram: 100, naSacola: 101, pedidos: 100 })]);
  assert.deepEqual(produto.linhas[0].celulas.slice(4), ["–", "100%"]);
});

test("o custo é por pessoa, nunca por coisa", () => {
  for (const rotulo of Object.values(ROTULO_DO_CUSTO)) assert.match(rotulo, /^por (pessoa|visitante|contato)/);
  assert.equal(ROTULO_DO_CUSTO.visita, "por visitante");
  assert.equal(ROTULO_DO_CUSTO.pedido, "por pessoa que pediu");
});

test("duas escolhas seguidas partem do endereço atual e não se apagam", () => {
  const um = enderecoComMudanca("", { atalho: "7d" });
  const dois = enderecoComMudanca(new URL(um, "http://x").search, { funil: "vip" });
  assert.equal(dois, "/painel/resultados?periodo=7d&funil=vip");
});

test("o dia em uma frase, com o que veio de cada tipo", () => {
  const [dia] = diasDoPeriodo({ de: "2026-12-03", ate: "2026-12-03" }, [{ dia: "2026-12-03", tipo: "pago", valor: 10 }]);
  assert.match(resumoDoDia(dia), /^3 de dezembro, R\$\s10\. Pago R\$\s10$/);
});

test("origem conhecida sai de `tipos`, não da certeza", () => {
  // Visita de navegador sem pessoa: tem origem e nenhuma certeza.
  const [, , origem] = numerosDaLoja(relatorio({ certeza: { confirmada: 100, telefone: 0, declarada: 0, nenhuma: 900 } }));
  assert.equal(origem.valor, "66%");
  assert.match(origem.nota, /340 ainda sem origem/);
  const semNada = numerosDaLoja(relatorio({ tipos: [{ tipo: "pago", valor: 1000, pedidos: 40 }] }))[2];
  assert.deepEqual([semNada.valor, semNada.nota], ["100%", "Toda venda tem origem"]);
});

test("a mensagem da rota aparece quando ela diz o que fazer", () => {
  const demorou = "A consulta demorou demais. Tente um período menor.";
  assert.equal(mensagemDoErro(503, { error: demorou }), demorou);
  assert.equal(mensagemDoErro(429, { error: "Muitas tentativas." }), "Muitas tentativas.");
  assert.equal(mensagemDoErro(400, { error: "Esse funil não existe mais. Escolha outro." }), "Esse funil não existe mais. Escolha outro.");
  assert.equal(mensagemDoErro(500, { error: "x" }), null);
  assert.equal(mensagemDoErro(503, null), null);
});

test("a tela diz qual conta vale em quem chamou no WhatsApp", () => {
  const c = { dias: 30, pelaConversa: 0, numeros: 4, ligados: 1, conversas: 9, respondidas: 0, semResposta: 0, mediana: null };
  assert.equal(contaDeQuemChamou(null), null);
  assert.match(contaDeQuemChamou(c)!, /conta quem tocou no botão.*está ligado 1 de 4 números/);
  assert.match(contaDeQuemChamou({ ...c, pelaConversa: 12, ligados: 4 })!, /em 12 dos 30 dias\. Nos outros.*quem só tocou no botão\.$/);
  assert.match(contaDeQuemChamou({ ...c, pelaConversa: 30, ligados: 4 })!, /^“Chamaram no WhatsApp” conta quem mandou mensagem de verdade\.$/);
  assert.deepEqual([12, 60, 3540, 3600, 3900, 86_400].map(duracao), ["12 s", "1 min", "59 min", "1 h", "1 h 5 min", "24 h"]);
});
