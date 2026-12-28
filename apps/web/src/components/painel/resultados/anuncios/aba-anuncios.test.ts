import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { semGasto, type LinhaRelatorio, type RelatorioAnuncios } from "@/lib/resultados/relatorio-anuncios";
import { AbaAnuncios, type PropsDaAbaAnuncios } from "./aba-anuncios";

const noop = () => {};

const TOTAL = { cadastros: 612, foram: 571, entraram: 498, ja_membros: 34, compradores: 46, pedidos: 58, vendido: 21760, gasto: 2840 };
const campanha = (nome: string | null, numeros: Partial<LinhaRelatorio>): LinhaRelatorio => ({
  nivel: "campanha", campanha: nome, conjunto: null, anuncio: null, cadastros: 0, foram: 0, entraram: 0, ja_membros: 0,
  compradores: 0, pedidos: 0, vendido: 0, gasto: null, ...numeros,
});

/** O exemplo do mockup (Main.dc.html), com 30 dias de 11/09 a 10/10. */
const RELATORIO: RelatorioAnuncios = {
  periodo: { de: "2026-09-11", ate: "2026-10-10" },
  total: TOTAL,
  linhas: [campanha("VIP Atacado", TOTAL)],
  por_origem: [
    { origem: "ig", cadastros: 356, vendido: 12420 },
    { origem: "fb", cadastros: 238, vendido: 8970 },
    { origem: null, cadastros: 18, vendido: 370 },
  ],
  por_dia: Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 8, 11 + i)).toISOString().slice(0, 10);
    return { dia: d, cadastros: 20, entraram: 16 };
  }),
  fora: { entradas_sem_cadastro: 715, pedidos_sem_origem: 7, vendido_sem_origem: 4120 },
};

/** Espaço sem quebra do Intl ("R$ 21.760") vira espaço comum para o teste ler. */
function html(over: Partial<PropsDaAbaAnuncios> = {}): string {
  const props: PropsDaAbaAnuncios = {
    atalho: "30d",
    onAtalho: noop,
    carga: "ok",
    resposta: { relatorio: RELATORIO, tem_cadastro: true },
    hoje: "2026-10-10",
    aoTentarDeNovo: noop,
    ...over,
  };
  return renderToStaticMarkup(createElement(AbaAnuncios, props)).replace(/\u00a0/g, " ");
}

test("carregando: esqueleto anunciado, nenhum número", () => {
  const h = html({ carga: "carregando", resposta: null });
  assert.match(h, /role="status" aria-label="Carregando o funil dos anúncios"/);
  assert.doesNotMatch(h, /Do anúncio à venda|R\$/);
  // Primeira carga: ainda não se sabe se a loja tem cadastro; o seletor sumiria na tela Vazio.
  assert.doesNotMatch(h, /aria-label="Período"/);
});

test("trocar de período: carregando com resposta anterior mantém o seletor", () => {
  const h = html({ carga: "carregando" });
  assert.match(h, /role="group" aria-label="Período"/);
});

test("erro: alerta com Tentar de novo, nunca zero", () => {
  const h = html({ carga: "erro", resposta: null });
  assert.match(h, /role="alert"/);
  assert.match(h, /Não deu para carregar o funil dos anúncios\./);
  assert.match(h, />Tentar de novo</);
  assert.doesNotMatch(h, /R\$ 0/);
});

test("erro ao trocar de período não mostra o relatório anterior", () => {
  const h = html({ carga: "erro" });
  assert.doesNotMatch(h, /Do anúncio à venda/);
});

test("vazio: as duas portas de entrada, sem seletor de período", () => {
  const h = html({ resposta: { relatorio: RELATORIO, tem_cadastro: false } });
  assert.match(h, /Ainda não chegou nenhum cadastro com origem/);
  assert.match(h, /href="\/painel\/configuracoes\?secao=integracoes"[^>]*>[\s\S]*Tenho site próprio/);
  assert.match(h, /href="\/painel\/pages\/nova"[^>]*>[\s\S]*Usar uma página da Girumo/);
  assert.doesNotMatch(h, /aria-label="Período"/);
  assert.doesNotMatch(h, /Do anúncio à venda/);
});

test("relatório: seção Anúncios marcada, aviso, faixa, funil, por onde, fora e regras", () => {
  const h = html();
  assert.match(h, /aria-current="page"[^>]*href="\/painel\/resultados\/anuncios"/);
  assert.match(h, /<a class="[^"]*" href="\/painel\/resultados">Visão geral/);
  assert.match(h, /aria-pressed="true"[^>]*>30 dias</);
  assert.match(h, /ainda está comprando/);
  // Faixa.
  assert.match(h, /Gasto lançado<\/p><p[^>]*>R\$ 2\.840</);
  assert.match(h, /Vendido pra quem se cadastrou<\/p><p[^>]*>R\$ 21\.760</);
  assert.match(h, /58 pedidos de 46 pessoas/);
  assert.match(h, /7,7×/);
  // Funil: passagem, custo, geometria em variável CSS, bico e nota.
  assert.match(h, /Do anúncio à venda/);
  assert.match(h, /Quem se cadastrou nos últimos 30 dias, acompanhado até hoje/);
  assert.match(h, /93% dos cadastros/);
  assert.match(h, /R\$ 61,74<\/span> <span[^>]*>por comprador/);
  assert.match(h, /--clip:polygon\(0 0, 100% 0, 97\.66% 100%, 2\.34% 100%\)/);
  assert.match(h, /58 pedidos, 1,3 por comprador/);
  assert.match(h, /\+34 se cadastraram já sendo do grupo/);
  // Gráfico, por onde, fora, regras.
  assert.match(h, /role="img" aria-label="Cadastros e entradas por dia, de 11\/09 a 10\/10: 600 cadastros e 480 entradas/);
  assert.match(h, /Instagram<\/p><p[^>]*>356 <span[^>]*>· R\$ 12\.420/);
  assert.match(h, /Outros<\/p><p[^>]*>18 /);
  assert.match(h, />715</);
  assert.match(h, /R\$ 4\.120 <span[^>]*>· 7 pedidos/);
  assert.match(h, /<summary[^>]*>Como cada número é contado<\/summary>/);
  // Todo cadastro é de campanha com gasto: nada a explicar.
  assert.doesNotMatch(h, /O custo de cada um e o retorno contam|No total, o retorno é só/);
});

/** Metade das vendas veio de campanha sem gasto e de quem chegou sem campanha no link. */
const PARCIAL: RelatorioAnuncios = {
  ...RELATORIO,
  linhas: [
    campanha("VIP Atacado", { cadastros: 284, foram: 200, entraram: 142, compradores: 10, pedidos: 12, vendido: 5680, gasto: 2840 }),
    campanha("Outra", { cadastros: 300, foram: 300, entraram: 300, compradores: 30, pedidos: 40, vendido: 12080 }),
    campanha(null, { cadastros: 28, foram: 71, entraram: 56, compradores: 6, pedidos: 6, vendido: 4000 }),
  ],
};

test("retorno e custo só das campanhas com gasto: o topo, o funil e o total da tabela dizem o mesmo", () => {
  const h = html({ resposta: { relatorio: PARCIAL, tem_cadastro: true }, jornada: true });
  assert.match(h, /Retorno<\/p><p[^>]*>2,0×<\/p><p[^>]*>R\$ 5\.680 vendidos nas campanhas com gasto</);
  assert.match(h, />2,0× de retorno</);
  const total = h.slice(h.indexOf("Total dos anúncios"));
  assert.match(total, />R\$ 21\.760<\/td><td[^>]*>2,0×</);
  assert.doesNotMatch(h, /7,7×/);
  assert.match(h, /R\$ 10,00<\/span> <span[^>]*>por cadastro/);
  assert.match(h, /R\$ 284,00<\/span> <span[^>]*>por comprador/);
  // Os degraus e o vendido continuam de todo mundo.
  assert.match(h, />612<\/span>/);
  assert.match(h, /Vendido pra quem se cadastrou<\/p><p[^>]*>R\$ 21\.760</);
  assert.match(h, /contam só as campanhas com gasto: 284 cadastros e R\$ 5\.680 vendidos\. 1 campanha trouxe cadastro e está sem gasto\. Se é anúncio pago, conecte a conta/);
  assert.match(h, /mostram o que trouxeram\. No total, o retorno é só das campanhas com gasto\./);
  // Sem a Jornada não existe conta para conectar.
  const semJornada = html({ resposta: { relatorio: PARCIAL, tem_cadastro: true } });
  assert.match(semJornada, /está sem gasto\. Se é anúncio pago, lance o gasto dela\./);
  assert.doesNotMatch(semJornada, /conecte a conta/);
});

test("nenhum cadastro em campanha com gasto: travessão nos três, e a tabela não fala do retorno do total", () => {
  const relatorio = { ...PARCIAL, linhas: [campanha("Da conta", { gasto: 2840 }), ...PARCIAL.linhas.slice(1), campanha("Terceira", { cadastros: 284 })] };
  const h = html({ resposta: { relatorio, tem_cadastro: true } });
  assert.match(h, /Retorno<\/p><p[^>]*>—<\/p><p[^>]*>nenhum cadastro veio de campanha com gasto</);
  assert.doesNotMatch(h, /de retorno<|por cadastro|No total, o retorno é só/);
  assert.match(h, /Sem custo nem retorno: nenhum cadastro do período veio de campanha com gasto\. 2 campanhas/);
});

test("quem não vê gasto não recebe nota de gasto", () => {
  const h = html({ resposta: { relatorio: semGasto(PARCIAL), tem_cadastro: true } });
  assert.doesNotMatch(h, /campanhas com gasto: \d|está sem gasto|No total, o retorno é só/);
});

test("'Como cada número é contado': de onde vem o gasto depende da Jornada, e o retorno do total é dito nas duas", () => {
  for (const [jornada, deOnde] of [[false, "Gasto lançado à mão por campanha"], [true, "Gasto lido das contas de anúncio conectadas"]] as const) {
    assert.match(html({ jornada }), new RegExp(`Gasto e retorno</dt><dd[^>]*>${deOnde}[^<]*No total, o custo de cada um e o retorno contam só as campanhas com gasto`));
  }
});

test("período com zero cadastros numa loja que já teve: frase no lugar do funil, sem geometria", () => {
  const zerado = {
    ...RELATORIO,
    total: { ...RELATORIO.total, cadastros: 0, foram: 0, entraram: 0, ja_membros: 0, compradores: 0, pedidos: 0, vendido: 0 },
    por_origem: [],
  };
  const h = html({ resposta: { relatorio: zerado, tem_cadastro: true } });
  assert.match(h, /Nenhum cadastro com origem neste período/);
  assert.doesNotMatch(h, /--clip:/);
  assert.doesNotMatch(h, /Por onde chegaram/);
});

test("sem gasto: travessão no gasto e no retorno, nenhum custo inventado", () => {
  const relatorio = { ...RELATORIO, total: { ...TOTAL, gasto: 0 }, linhas: [campanha("VIP Atacado", { ...TOTAL, gasto: null })] };
  const h = html({ resposta: { relatorio, tem_cadastro: true } });
  assert.match(h, /Gasto lançado<\/p><p[^>]*>—</);
  assert.match(h, /nenhum gasto lançado no período/);
  assert.doesNotMatch(h, /por cadastro|por entrada/);
});

test("gasto escondido (operador, sem ads:manage): travessão em gasto, retorno e custos, e nenhum valor de gasto", () => {
  const h = html({ resposta: { relatorio: semGasto(RELATORIO), tem_cadastro: true } });
  assert.match(h, /Gasto lançado<\/p><p[^>]*>—</);
  assert.match(h, /só o dono e a administração veem o gasto/);
  assert.match(h, /Retorno<\/p><p[^>]*>—</);
  assert.doesNotMatch(h, /R\$ 2\.840|7,7×|por cadastro|por entrada/);
});

test("vendido negativo aparece como veio", () => {
  const h = html({ resposta: { relatorio: { ...RELATORIO, total: { ...RELATORIO.total, vendido: -40 } }, tem_cadastro: true } });
  assert.match(h, /-R\$ 40/);
});

test("pontos de encaixe do PR 7: ações no cabeçalho, rodapé do gasto e anotação de início no gráfico", () => {
  const h = html({
    acoesDoCabecalho: createElement("button", { type: "button" }, "Lançar gasto"),
    rodapeDoGasto: createElement("span", null, "3 lançamentos"),
    iniciosDeGasto: [{ dia: "2026-09-21", campanha: "VIP Atacado — Brasil" }],
  });
  assert.match(h, /<button type="button">Lançar gasto<\/button>/);
  assert.match(h, /<span>3 lançamentos<\/span>/);
  assert.doesNotMatch(h, /proporcional aos dias do período/);
  assert.match(h, /21\/09 · VIP Atacado — Brasil entrou no ar/);
});

test("gasto escondido: o rodapé do gasto não aparece mesmo se a página o passar", () => {
  const h = html({
    resposta: { relatorio: semGasto(RELATORIO), tem_cadastro: true },
    rodapeDoGasto: createElement("span", null, "3 lançamentos"),
  });
  assert.doesNotMatch(h, /3 lançamentos/);
  assert.match(h, /só o dono e a administração veem o gasto/);
});

test("loja só com conversa (nenhum cadastro nunca): mostra o relatório, não a tela Vazio", () => {
  const relatorio = { ...RELATORIO, total: { ...RELATORIO.total, cadastros: 0, conversas: 320 } };
  const h = html({ resposta: { relatorio, tem_cadastro: false } });
  assert.match(h, /Do anúncio à venda/);
  assert.match(h, /aria-label="Período"/);
});

test("loja só com conversa, período sem nenhuma: a tela Vazio mantém o seletor para voltar", () => {
  const relatorio = { ...RELATORIO, total: { ...RELATORIO.total, cadastros: 0 } };
  const h = html({ atalho: "7d", resposta: { relatorio, tem_cadastro: false } });
  assert.match(h, /aria-label="Período"/);
});

test("fora do plano: o recado no lugar do relatório e do erro, com as abas, sem período nem lançar gasto", () => {
  const h = html({ carga: "erro", travada: "Vem no M", acoesDoCabecalho: "Lançar gasto", atalho: "7d" });
  assert.match(h, /Vem no M/);
  assert.match(h, /Visão geral/);
  assert.doesNotMatch(h, /Tentar de novo|Lançar gasto|90 dias/);
});
