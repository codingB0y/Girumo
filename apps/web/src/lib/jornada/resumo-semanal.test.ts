import assert from "node:assert/strict";
import { test } from "node:test";

import type { LinhaDoCorte, RelatorioDaJornada } from "./relatorio";
import { nomeDaSemana, resumoDaSemana, ultimaSemanaFechada } from "./resumo-semanal";

const NOMES = ["visitaram", "mostraram interesse", "deixaram contato", "fizeram pedido", "pagaram"];
const faixas = (...n: number[]) => NOMES.map((nome, i) => ({ nome, pessoas: n[i] }));

function relatorio(muda: Partial<RelatorioDaJornada> = {}): RelatorioDaJornada {
  return {
    vendido: 1000, pagos: 10, abertos: 0, gasto: null,
    anterior: { vendido: 1000, pagos: 10 },
    certeza: { confirmada: 1000, telefone: 0, declarada: 0, nenhuma: 0 },
    tipos: [{ tipo: "organico", valor: 1000, pedidos: 10 }],
    dias: [], funis: [], anuncios: null,
    doFunil: { vendido: 1000, pedidos: 10, gasto: null },
    faixas: faixas(100, 60, 40, 20, 18),
    fora: null,
    conversas: null,
    ...muda,
  };
}

function linha(nome: string, muda: Partial<LinhaDoCorte> = {}): LinhaDoCorte {
  return {
    chave: nome, nome, detalhe: null, tipo: "organico", estimado: false,
    visitas: 10, contatos: 2, pedidos: 1, vendido: 100,
    viram: null, naSacola: null, gasto: null, retorno: null,
    ...muda,
  };
}

/** `Intl` separa "R$" do número com espaço sem quebra. */
const limpo = (s: string) => s.replace(/\u00a0/g, " ");

test("última semana fechada: de segunda a domingo, no dia de São Paulo", () => {
  // Domingo 23:30 em São Paulo (já é segunda em UTC): a semana de 14 a 20 ainda não fechou.
  assert.deepEqual(ultimaSemanaFechada(new Date("2026-12-21T02:30:00Z")), { de: "2026-12-07", ate: "2026-12-13" });
  // Segunda 00:30 em São Paulo: fechou.
  assert.deepEqual(ultimaSemanaFechada(new Date("2026-12-21T03:30:00Z")), { de: "2026-12-14", ate: "2026-12-20" });
  assert.deepEqual(ultimaSemanaFechada(new Date("2026-12-24T15:00:00Z")), { de: "2026-12-14", ate: "2026-12-20" });
});

test("nome da semana, no mesmo mês e entre meses", () => {
  assert.equal(nomeDaSemana({ de: "2026-12-14", ate: "2026-12-20" }), "14 a 20 de dezembro");
  assert.equal(nomeDaSemana({ de: "2026-12-28", ate: "2027-01-03" }), "28 de dezembro a 3 de janeiro");
});

test("vendido e pedidos são os do relatório; comparação em porcentagem com base suficiente", () => {
  const r = resumoDaSemana(relatorio({ vendido: 1180, anterior: { vendido: 1000, pagos: 8 } }), []);
  assert.equal(r.vendido, 1180);
  assert.equal(r.pagos, 10);
  assert.deepEqual(r.comparacao, { texto: "18% a mais que na semana anterior.", tom: "alta" });
  assert.deepEqual(resumoDaSemana(relatorio({ vendido: 900 }), []).comparacao, {
    texto: "10% a menos que na semana anterior.", tom: "queda",
  });
  assert.equal(resumoDaSemana(relatorio(), []).comparacao.texto, "Igual à semana anterior.");
});

test("menos de 5 vendas em uma das semanas: sem porcentagem", () => {
  for (const muda of [{ pagos: 2, vendido: 100 }, { anterior: { vendido: 90, pagos: 1 }, vendido: 1000 }]) {
    const { texto, tom } = resumoDaSemana(relatorio(muda), []).comparacao;
    assert.doesNotMatch(texto, /%/);
    assert.match(limpo(texto), /^Na semana anterior: R\$ [\d.]+ \(\d+ pedidos? pagos?\)\.$/);
    assert.equal(tom, "neutro");
  }
});

test("semana anterior zerada não vira porcentagem", () => {
  const r = resumoDaSemana(relatorio({ anterior: { vendido: 0, pagos: 0 } }), []);
  assert.equal(r.comparacao.texto, "Na semana anterior não houve venda paga.");
});

test("semana sem venda: nada de queda de 100%", () => {
  const r = resumoDaSemana(
    relatorio({ vendido: 0, pagos: 0, tipos: [], anterior: { vendido: 5000, pagos: 20 } }),
    [linha("Instagram", { vendido: 0 })],
  );
  assert.doesNotMatch(r.comparacao.texto, /%/);
  assert.match(limpo(r.comparacao.texto), /R\$ 5\.000 \(20 pedidos pagos\)/);
  assert.deepEqual(r.origens, []);
});

test("três origens que mais venderam, sem 'Sem origem' e sem quem não vendeu", () => {
  const r = resumoDaSemana(relatorio(), [
    linha("B", { vendido: 200 }),
    linha("Sem origem", { tipo: "sem", vendido: 900 }),
    linha("A", { vendido: 300, detalhe: "anúncio" }),
    linha("Z", { vendido: 0 }),
    linha("D", { vendido: 50 }),
    linha("C", { vendido: 100 }),
  ]);
  assert.deepEqual(r.origens, [
    { nome: "A", detalhe: "anúncio", vendido: 300 },
    { nome: "B", detalhe: "orgânico", vendido: 200 },
    { nome: "C", detalhe: "orgânico", vendido: 100 },
  ]);
});

test("maior perda: o passo em que a menor parte segue, em números", () => {
  const perda = (...n: number[]) => resumoDaSemana(relatorio({ faixas: faixas(...n) }), []).perda;
  assert.equal(perda(100, 90, 20, 15, 12), "De 90 pessoas que mostraram interesse, 70 não deixaram contato.");
  assert.equal(perda(100, 20, 18, 15, 12), "De 100 pessoas que visitaram, 80 saíram sem mostrar interesse.");
  assert.equal(perda(100, 90, 80, 10, 9), "De 80 pessoas que deixaram contato, 70 não fizeram pedido na semana.");
  assert.equal(perda(100, 90, 80, 70, 10), "De 70 pessoas que fizeram pedido, 60 não têm pagamento confirmado.");
  assert.equal(perda(10, 10, 10, 5, 4), "De 10 pessoas que deixaram contato, 5 não fizeram pedido na semana.");
  assert.equal(perda(5, 4, 4, 4, 4), "De 5 pessoas que visitaram, 1 saiu sem mostrar interesse.");
  // Base menor que 5 não diz nada, e passo sem perda também não.
  assert.equal(perda(4, 1, 0, 0, 0), null);
  assert.equal(perda(20, 20, 20, 20, 20), null);
});

test("anúncios: só com gasto; o número de vezes só com 5 pedidos de anúncio", () => {
  const tipos = [{ tipo: "pago" as const, valor: 640, pedidos: 6 }, { tipo: "organico" as const, valor: 360, pedidos: 4 }];
  assert.equal(resumoDaSemana(relatorio({ tipos }), []).anuncios, null);
  assert.equal(resumoDaSemana(relatorio({ tipos, gasto: 0 }), []).anuncios, null);
  assert.deepEqual(resumoDaSemana(relatorio({ tipos, gasto: 200 }), []).anuncios, { gasto: 200, vendido: 640, vezes: 3.2 });
  const poucas = [{ tipo: "pago" as const, valor: 640, pedidos: 1 }];
  assert.deepEqual(resumoDaSemana(relatorio({ tipos: poucas, gasto: 200 }), []).anuncios, { gasto: 200, vendido: 640, vezes: null });
});

const acao = (muda: Partial<RelatorioDaJornada>, origens: LinhaDoCorte[] = []) =>
  resumoDaSemana(relatorio(muda), origens).acao;

test("ação: sem visita medida, instalar a etiqueta", () => {
  const a = acao({ faixas: faixas(0, 0, 0, 0, 0) });
  assert.equal(a.id, "etiqueta");
  // A loja pode já ter a etiqueta (instalada depois, ou semana parada): o texto manda conferir.
  assert.match(a.texto, /confira se a etiqueta está no site/);
  assert.equal(a.rotulo, "Conferir a etiqueta");
  assert.equal(a.href, "/painel/configuracoes?secao=integracoes");
});

test("ação: 30% ou mais do vendido sem origem, marcar as vendas e copiar o código nas próximas", () => {
  const tipos = (sem: number) => [
    { tipo: "organico" as const, valor: 1000 - sem, pedidos: 7 },
    { tipo: "sem" as const, valor: sem, pedidos: 3 },
  ];
  const a = acao({ tipos: tipos(300) });
  assert.equal(a.id, "sem_origem");
  assert.deepEqual([a.rotulo, a.href], ["Marcar a origem", "/painel/resultados/clientes?filtro=sem_origem"]);
  // Loja com Bling não tem o campo na tela: o código vai nas observações internas do pedido.
  assert.match(a.texto, /^Amanhã, marque de onde vieram as vendas sem origem, começando pela maior\./);
  assert.match(a.texto, /copie o código que vem na mensagem da cliente: no Bling, ele vai nas observações internas do pedido\.$/);
  assert.notEqual(acao({ tipos: tipos(1000), pagos: 4 }).id, "sem_origem");
  assert.notEqual(acao({ tipos: tipos(299) }).id, "sem_origem");
});

test("ação: semana boa (20% acima, com 5 vendas nas duas) cita a origem que mais vendeu", () => {
  const boa = { vendido: 1200, anterior: { vendido: 1000, pagos: 5 } };
  const a = acao(boa, [linha("Instagram", { vendido: 700 })]);
  assert.equal(a.id, "semana_boa");
  assert.match(a.texto, /trouxe venda nesta semana por Instagram \(orgânico\)\.$/);
  assert.equal(a.href, "/painel/resultados");
  assert.equal(acao(boa).texto, "Amanhã, veja no funil o que trouxe venda e repita.");
  assert.notEqual(acao({ ...boa, vendido: 1199 }).id, "semana_boa");
  assert.notEqual(acao({ ...boa, anterior: { vendido: 1000, pagos: 4 } }).id, "semana_boa");
});

test("ação: pedido sem pagamento", () => {
  const a = acao({ faixas: faixas(100, 90, 80, 70, 10) });
  assert.equal(a.id, "sem_pagamento");
  assert.equal(a.texto, "Amanhã, confira os pedidos sem pagamento confirmado e chame no WhatsApp quem ainda não pagou.");
});

test("ação: falam e não compram, começando pela origem com mais contatos", () => {
  const origens = [
    linha("Google", { contatos: 3 }),
    linha("Grupo VIP", { contatos: 9 }),
    linha("Sem origem", { tipo: "sem", contatos: 40 }),
  ];
  const a = acao({ faixas: faixas(100, 90, 80, 10, 9) }, origens);
  assert.equal(a.id, "falam_nao_compram");
  assert.equal(
    a.texto,
    "Amanhã, chame no WhatsApp quem deixou contato e não fez pedido nesta semana. A origem com mais contatos foi Grupo VIP (orgânico).",
  );
});

test("ação: chegam e não mostram interesse, com a origem que mais trouxe visita", () => {
  const origens = [linha("Google", { visitas: 80 }), linha("Instagram", { visitas: 20 })];
  const a = acao({ faixas: faixas(100, 20, 18, 15, 12) }, origens);
  assert.equal(a.id, "chegam_nao_falam");
  assert.match(a.texto, /botão do WhatsApp no começo dela\. A origem com mais visitas foi Google \(orgânico\)\.$/);
});

test("ação: mostram interesse e não deixam contato, conferir a mensagem do botão", () => {
  const a = acao({ faixas: faixas(100, 90, 20, 15, 12) });
  assert.equal(a.id, "chegam_nao_falam");
  assert.match(a.texto, /confira se o botão do WhatsApp abre com a mensagem já escrita/);
});

test("ação não cita origem que não dá para repetir: direto, indefinido e sem nome", () => {
  const origens = [
    linha("Direto", { tipo: "direto", vendido: 900, contatos: 30, visitas: 90 }),
    linha("Não identificado", { vendido: 800, contatos: 20, visitas: 80 }),
    linha("Outro", { vendido: 700, contatos: 10, visitas: 70 }),
    linha("Google", { tipo: "pago", vendido: 100, contatos: 1, visitas: 1 }),
  ];
  const boa = acao({ vendido: 1200, anterior: { vendido: 1000, pagos: 5 } }, origens);
  assert.match(boa.texto, /por Google \(pago\)\.$/);
  assert.match(acao({ faixas: faixas(100, 90, 80, 10, 9) }, origens).texto, /mais contatos foi Google \(pago\)\.$/);
  assert.match(acao({ faixas: faixas(100, 20, 18, 15, 12) }, origens).texto, /mais visitas foi Google \(pago\)\.$/);
});

test("mesma origem paga e orgânica fica separada na lista", () => {
  const r = resumoDaSemana(relatorio(), [
    linha("Instagram", { chave: "pago:instagram", tipo: "pago", vendido: 500 }),
    linha("Instagram", { chave: "organico:instagram", vendido: 300 }),
  ]);
  assert.deepEqual(r.origens.map((o) => o.detalhe), ["pago", "orgânico"]);
  // O que a cliente contou não é pago nem orgânico: vai só o nome.
  assert.deepEqual(resumoDaSemana(relatorio(), [linha("Loja física", { tipo: "indefinido", vendido: 90 })]).origens, [
    { nome: "Loja física", detalhe: null, vendido: 90 },
  ]);
});

test("ação: poucas visitas para saber onde param", () => {
  const a = acao({ faixas: faixas(3, 1, 0, 0, 0) });
  assert.equal(a.id, "poucas_visitas");
  assert.equal(a.href, "/painel/campanhas");
});

test("ações de quem para num passo levam a Clientes já filtrado nesse passo (7 dias, loja toda)", () => {
  const casos = [
    { faixas: faixas(100, 20, 18, 15, 12), filtro: "parou_1", id: "chegam_nao_falam" },
    { faixas: faixas(100, 90, 20, 15, 12), filtro: "parou_2", id: "chegam_nao_falam" },
    { faixas: faixas(100, 90, 80, 10, 9), filtro: "parou_3", id: "falam_nao_compram" },
    { faixas: faixas(100, 90, 80, 70, 10), filtro: "parou_4", id: "sem_pagamento" },
  ];
  for (const c of casos) {
    const a = acao({ faixas: c.faixas });
    assert.equal(a.id, c.id);
    assert.equal(a.href, `/painel/resultados/clientes?periodo=7d&filtro=${c.filtro}`);
    assert.equal(a.rotulo, "Ver quem parou");
  }
});
