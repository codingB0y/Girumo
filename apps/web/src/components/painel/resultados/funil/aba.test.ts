import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { TelaDeResultados } from "@/components/painel/resultados/tela-de-resultados";
import { ResultadosVitrine, type PropsDaVitrine } from "@/components/painel/resultados/vitrine/resultados-vitrine";
import type { RelatorioDaJornada, RespostaDosCortes } from "@/lib/jornada/relatorio";
import { FILTROS_PADRAO } from "@/lib/jornada/tela-funil";

import { AbaFunil, type PropsDaAbaFunil } from "./aba";

const vitrine: PropsDaVitrine = {
  links: { cliques: 40, carga: "ok" },
  grupos: { lista: [], carga: "ok" },
  leads: { entradas: 8, clientes: 3, carga: "ok" },
  vendas: { dados: { total: 100, vendas: 1, campanhas: [{ id: null, total: 100 }] }, carga: "ok" },
  porGrupo: {
    dados: { mes: "2026-12", total: 100, vendas: 1, grupos: [], fora: { total: 100, vendas: 1 }, meses: ["2026-12"] },
    carga: "ok", mes: "2026-12", agora: "2026-12", aoEscolherMes: () => {}, aoTentarDeNovo: () => {},
  },
  campanhas: { lista: [], carga: "ok" },
  aoTentarDeNovo: () => {},
};
const tela = (props: Parameters<typeof TelaDeResultados>[0]) =>
  renderToStaticMarkup(React.createElement(TelaDeResultados, props));
const funil = () => "FUNIL";

test("Jornada desligada: o mesmo HTML da Vitrine de hoje, sem aba nem bloco novo", () => {
  const hoje = renderToStaticMarkup(React.createElement(ResultadosVitrine, vitrine));
  assert.equal(tela({ jornada: { enabled: false }, vitrine, funil }), hoje);
  assert.match(hoje, /Do clique ao cliente/);
  assert.match(hoje, /Visão geral/);
  assert.doesNotMatch(hoje, /Funil/);
});

test("enquanto pergunta: o esqueleto, sem número de nenhuma das duas telas", () => {
  const html = tela({ jornada: null, vitrine, funil });
  assert.match(html, /aria-label="Carregando os resultados"/);
  assert.doesNotMatch(html, /Vendas desde o início|FUNIL/);
});

test("ligada: a visão geral vai para o funil com todos os blocos, sem segundo cabeçalho", () => {
  const html = tela({
    jornada: { enabled: true, temVisita: true },
    vitrine,
    funil: (_temVisita, visaoGeral) => React.createElement("div", null, visaoGeral),
  });
  for (const bloco of ["Cliques", "Membros", "Clientes", "Vendas desde o início", "O caminho até a venda", "Quem mais juntou gente", "R\\$ por campanha", "Quanto cada grupo vendeu"]) {
    assert.match(html, new RegExp(bloco));
  }
  assert.doesNotMatch(html, /<h1|Do clique ao cliente|Seções do Resultados/);
});

const relatorio: RelatorioDaJornada = {
  vendido: 1000, pagos: 40, abertos: 5, gasto: 100,
  anterior: { vendido: 800, pagos: 30 },
  certeza: { confirmada: 500, telefone: 300, declarada: 10, nenhuma: 190 },
  tipos: [{ tipo: "pago", valor: 660, pedidos: 25 }, { tipo: "sem", valor: 340, pedidos: 20 }],
  dias: [{ dia: "2026-12-02", tipo: "pago", valor: 660 }],
  funis: [{ chave: "todos", nome: "Loja toda", vendido: 1000 }, { chave: "vip", nome: "Grupo VIP", vendido: 90 }],
  anuncios: null,
  doFunil: { vendido: 1000, pedidos: 45, gasto: 100 },
  faixas: [
    { nome: "visitaram", pessoas: 200 }, { nome: "mostraram interesse", pessoas: 50 }, { nome: "deixaram contato", pessoas: 10 },
    { nome: "fizeram pedido", pessoas: 8 }, { nome: "pagaram", pessoas: 4 },
  ],
  fora: { pedidos: 3, valor: 90 },
  conversas: null,
};
const cortes: RespostaDosCortes = {
  periodo: { de: "2026-12-01", ate: "2026-12-03" }, por: "origem", total: 1,
  linhas: [{
    chave: "g", nome: "Google", detalhe: "anúncio", tipo: "pago", estimado: false, visitas: 100, contatos: 10, pedidos: 5,
    vendido: 500, viram: null, naSacola: null, gasto: 100, retorno: 5,
  }],
};
const base: PropsDaAbaFunil = {
  temVisita: true, filtros: FILTROS_PADRAO, aoMudar: () => {}, carga: "ok",
  dados: { periodo: cortes.periodo, relatorio, medidaDesde: "2026-11-01", funil: "todos" }, aoTentarDeNovo: () => {},
  cargaDosCortes: "ok", cortes, aoTentarCortes: () => {}, planilha: "/api/jornada/planilha?x=1", children: "VISAO GERAL",
};
const aba = (muda: Partial<PropsDaAbaFunil> = {}) =>
  renderToStaticMarkup(React.createElement(AbaFunil, { ...base, ...muda }));

test("o cone diz em texto o que desenha, e o desenho fica fora do leitor de tela", () => {
  const html = aba();
  assert.match(html, /<ol/);
  assert.match(html, />200<\/span><span[^>]*>visitaram</);
  assert.match(html, /25% seguiram/);
  assert.match(html, /R\$\s0,50 por visitante/);
  assert.match(html, / · R\$\s100 em anúncio</);
  assert.match(html, /aria-hidden="true" class="block h-full min-h-\[76px\]"/);
  assert.match(html, /Quem parou em “visitaram”/);
  assert.match(html, />150<\/span> <!-- -->pessoas não passaram|>150<\/span> pessoas não passaram/);
  assert.match(html, /Sem visita medida/);
  assert.match(html, /VISAO GERAL/);
});

test("com rede sem conta: o cone não divide o gasto por pessoa, e diz de quem ele falta", () => {
  const zero = { conta: null, gasto: 0, vendido: 0, pedidos: 0, visitas: 0 };
  const anuncios = { google: { conta: true, gasto: 100, vendido: 60, pedidos: 2, visitas: 20 }, meta: { ...zero, pedidos: 23, visitas: 80 }, outra: zero };
  const html = aba({ dados: { ...base.dados!, relatorio: { ...relatorio, anuncios } } });
  assert.match(html, /25% seguiram/);
  assert.doesNotMatch(html, /por visitante|por contato/);
  assert.match(html, /R\$\s100 em anúncio, sem o gasto da Meta/);
  assert.match(html, /No Google, voltou pelo menos 0,6 vez\. A conta da Meta não está conectada\./);
});

test("loja medida desde o meio do período: o cone diz desde quando e não divide o gasto por pessoa", () => {
  const desde = (medidaDesde: string | null, muda: Partial<RelatorioDaJornada> = {}) =>
    aba({ dados: { ...base.dados!, medidaDesde, relatorio: { ...relatorio, ...muda } } });
  const html = desde("2026-12-02");
  assert.match(html, /As visitas são contadas desde 2 de dezembro\. Quem veio antes e não voltou fica fora do funil, e o custo por pessoa só sai/);
  assert.match(html, /25% seguiram/);
  assert.doesNotMatch(html, /por visitante|por contato/);
  // O gasto do período continua dito: só a divisão sai.
  assert.match(html, / · R\$\s100 em anúncio</);
  // Medida desde o primeiro dia, ou resposta de antes deste campo: como sempre.
  for (const sem of [desde("2026-12-01"), desde(null)]) {
    assert.doesNotMatch(sem, /As visitas são contadas/);
    assert.match(sem, /R\$\s0,50 por visitante/);
  }
  // Sem gasto para dividir, a frase não fala de custo.
  const semGasto = { gasto: null, doFunil: { ...relatorio.doFunil, gasto: null } };
  assert.match(desde("2026-12-02", semGasto), /Quem veio antes e não voltou fica fora do funil\.</);
});

test("Funil, Clientes, Anúncios, Palavras, Públicos e Rastreamento; só as abas com tela pronta", () => {
  const html = aba();
  const abas = html.match(/<nav aria-label="Seções do Resultados".*?<\/nav>/)![0];
  assert.deepEqual(
    [...abas.matchAll(/>([^<]+)<\/a>/g)].map((m) => m[1]),
    ["Funil", "Clientes", "Anúncios", "Palavras", "Públicos", "Rastreamento"],
  );
});

test("quem parou na faixa marcada abre Clientes já filtrado", () => {
  assert.match(aba(), /href="\/painel\/resultados\/clientes\?filtro=parou_1"[^>]*>Ver quem parou</);
});

test("a linha \"Sem origem\" leva à lista dessas vendas no período da tela, sempre na loja toda", () => {
  assert.match(aba(), /href="\/painel\/resultados\/clientes\?filtro=sem_origem"[^>]*>Marcar a origem</);
  // O cartão soma a loja toda, e quem comprou sem visita não está em funil nenhum: com o funil, a lista viria vazia.
  const noVip = aba({ filtros: { ...FILTROS_PADRAO, atalho: "7d", funil: "vip" }, dados: { ...base.dados!, funil: "vip" } });
  assert.match(noVip, /href="\/painel\/resultados\/clientes\?periodo=7d&amp;filtro=sem_origem"[^>]*>Marcar a origem</);
  const tudoComOrigem = aba({ dados: { ...base.dados!, relatorio: { ...relatorio, tipos: relatorio.tipos.slice(0, 1) } } });
  assert.doesNotMatch(tudoComOrigem, /Marcar a origem/);
});

test("a linha \"Direto\" diz o que é e leva ao link para postar", () => {
  const comDireto = aba({
    dados: { ...base.dados!, relatorio: { ...relatorio, tipos: [...relatorio.tipos, { tipo: "direto", valor: 50, pedidos: 2 }] } },
  });
  assert.match(
    comDireto,
    />Direto é quem digitou o endereço ou abriu um link que não diz de onde veio\.<\/p><a [^>]*href="\/painel\/resultados\/rastreamento#link-para-postar"[^>]*>Criar link para postar</,
  );
  assert.doesNotMatch(aba(), /Criar link para postar|Direto é quem/);
});

test("sem `ads:manage` não há gasto em lugar nenhum", () => {
  const html = aba({
    dados: { ...base.dados!, relatorio: { ...relatorio, gasto: null, doFunil: { ...relatorio.doFunil, gasto: null } } },
    cortes: { ...cortes, linhas: cortes.linhas.map((l) => ({ ...l, gasto: null, retorno: null })) },
  });
  assert.doesNotMatch(html, /Gasto|Retorno|por visitante|em anúncio/);
});

test("vazio: o aviso de instalar, sem funil nem período, com a visão geral", () => {
  const html = aba({ temVisita: false, dados: null, cortes: null });
  assert.match(html, /A etiqueta ainda não mandou visita/);
  assert.match(html, /href="\/painel\/configuracoes\?secao=integracoes"/);
  assert.doesNotMatch(html, /Baixar planilha|<ol/);
  assert.match(html, /VISAO GERAL/);
});

// Loja só com anúncio que abre o WhatsApp (W0): há venda com origem e nenhuma visita medida.
const semVisita = (muda: Partial<RelatorioDaJornada>, props: Partial<PropsDaAbaFunil> = {}) =>
  aba({
    temVisita: false,
    dados: { ...base.dados!, relatorio: { ...relatorio, gasto: 0, tipos: [{ tipo: "sem", valor: 1000, pedidos: 45 }], ...muda } },
    ...props,
  });

test("sem visita, com venda com origem ou gasto: números e tabela, com o aviso de instalar em cima", () => {
  for (const muda of [{ tipos: relatorio.tipos }, { gasto: 100 }]) {
    const html = semVisita(muda);
    assert.match(html, /A etiqueta ainda não mandou visita/);
    assert.match(html, /aria-label="Resumo da loja toda"/);
    assert.match(html, /aria-label="Ver as vendas por"/);
    assert.match(html, /aria-label="Período"/);
    assert.match(html, /Baixar planilha/);
    assert.ok(html.indexOf("A etiqueta ainda") < html.indexOf("Resumo da loja toda"));
    assert.doesNotMatch(html, /<ol|De onde vieram as vendas/);
    assert.match(html, /VISAO GERAL/);
  }
});

test("sem visita, sem venda com origem nem gasto: a tela de antes, também carregando", () => {
  const hoje = aba({ temVisita: false, dados: null, cortes: null });
  assert.equal(semVisita({}), hoje);
  assert.equal(semVisita({ gasto: null, tipos: [] }), hoje);
  assert.equal(aba({ temVisita: false, dados: null, cortes: null, carga: "carregando" }), hoje);
});

test("sem visita, o relatório falhou: o aviso de instalar fica e o erro aparece com \"tentar de novo\"", () => {
  const html = aba({ temVisita: false, dados: null, cortes: null, carga: "erro" });
  assert.match(html, /A etiqueta ainda não mandou visita/);
  assert.match(html, /Não deu para carregar o funil/);
  assert.match(html, /Tentar de novo/);
});

test("sem visita, período escolhido e vazio: o período continua na tela para voltar", () => {
  const html = semVisita({ tipos: [] }, { filtros: { ...FILTROS_PADRAO, atalho: "7d" } });
  assert.match(html, /aria-label="Período"/);
  assert.match(html, /A etiqueta ainda não mandou visita/);
  assert.doesNotMatch(html, /Resumo da loja toda|Baixar planilha/);
});

test("carregando, erro e período sem venda", () => {
  assert.match(aba({ carga: "carregando", dados: null }), /aria-label="Carregando o funil"/);
  const erro = aba({ carga: "erro" });
  assert.match(erro, /Não deu para carregar o funil/);
  assert.doesNotMatch(erro, /<ol/);
  const semVenda = aba({
    dados: { ...base.dados!, relatorio: { ...relatorio, vendido: 0, pagos: 0, tipos: [], dias: [] } },
  });
  assert.match(semVenda, /Nenhuma venda paga neste período/);
  assert.match(semVenda, /<ol/);
  const semTabela = aba({ cargaDosCortes: "erro", cortes: null });
  assert.match(semTabela, /Não deu para carregar esta tabela/);
  assert.match(semTabela, /<ol/);
});

const comRelatorio = (muda: Partial<RelatorioDaJornada>, funil: "todos" | "vip" = "todos") =>
  aba({ dados: { ...base.dados!, funil, relatorio: { ...relatorio, ...muda } } });

test("\"sem gasto em anúncio\" só quando a loja toda não gastou", () => {
  const doFunil = { ...relatorio.doFunil, gasto: 0 };
  assert.doesNotMatch(comRelatorio({ doFunil }), /sem gasto em anúncio/);
  assert.match(comRelatorio({ doFunil, gasto: 0 }), /sem gasto em anúncio/);
});

test("\"Sem visita medida\" some sem pedido e não promete aberto no vendido", () => {
  assert.doesNotMatch(comRelatorio({ fora: { pedidos: 0, valor: 0 } }), /Sem visita medida/);
  assert.match(comRelatorio({}), /Só os pagos entram no total vendido/);
});

test("a última faixa não é botão", () => {
  const cone = comRelatorio({}).match(/<ol.*?<\/ol>/)![0];
  assert.equal([...cone.matchAll(/<button/g)].length, relatorio.faixas.length - 1);
  assert.match(cone, />pagaram</);
});

test("erro num funil oferece voltar para a loja toda", () => {
  assert.match(aba({ carga: "erro", filtros: { ...FILTROS_PADRAO, funil: "vip" } }), /Ver a loja toda/);
  assert.doesNotMatch(aba({ carga: "erro" }), /Ver a loja toda/);
});

test("no celular há botões de dia anterior e seguinte", () => {
  const html = aba();
  assert.match(html, /aria-label="Dia anterior"/);
  assert.match(html, /aria-label="Dia seguinte"/);
});

test("a certeza `nenhuma` não se chama \"Sem origem\"", () => {
  const certezas = aba().match(/<dl.*?<\/dl>/)![0];
  assert.match(certezas, />Sem ligação</);
  assert.doesNotMatch(certezas, /Sem origem/);
});

test("\"Loja toda\" mostra o vendido da loja, e o cone diz que soma só o medido", () => {
  const html = comRelatorio({ vendido: 1090, doFunil: { ...relatorio.doFunil, vendido: 1000 } });
  assert.match(html, />Loja toda<\/span><span[^>]*>R\$\s1\.090</);
  assert.match(html, />Grupo VIP<\/span><span[^>]*>R\$\s90</);
  assert.match(html, /vendidos com visita medida/);
  assert.doesNotMatch(comRelatorio({ fora: null }), /com visita medida/);
});

test("o erro que diz o que fazer vira o título, no funil e na tabela", () => {
  const demorou = "A consulta demorou demais. Tente um período menor.";
  assert.match(aba({ carga: "erro", erro: demorou }), new RegExp(demorou));
  assert.match(aba({ cargaDosCortes: "erro", erroDosCortes: demorou, cortes: null }), new RegExp(demorou));
});
