import assert from "node:assert/strict";
import { test } from "node:test";

import { bicoDoTotal, degrausDoTotal, faixaDoTotal } from "./anuncios-tela";
import { contaDoGasto, notaDaConta } from "./conta-do-gasto";
import type { LinhaRelatorio, RelatorioParaTela } from "./relatorio-anuncios";

const sp = (s: string | null) => (s === null ? null : s.replace(/\u00a0/g, " "));

/** `[cadastros, foram, entraram, compradores, pedidos, vendido]`. */
type Numeros = [number, number, number, number, number, number];
const ZERO: Numeros = [0, 0, 0, 0, 0, 0];

function linha(campanha: string | null, gasto: number | null, n: Numeros, mais: Partial<LinhaRelatorio> = {}): LinhaRelatorio {
  const [cadastros, foram, entraram, compradores, pedidos, vendido] = n;
  return {
    nivel: "campanha", campanha, conjunto: null, anuncio: null, cadastros, foram, entraram, ja_membros: 0, compradores, pedidos,
    vendido, gasto, ...mais,
  };
}

/** O total como o banco faz: a soma das campanhas. */
function relatorio(...linhas: LinhaRelatorio[]): Pick<RelatorioParaTela, "total" | "linhas"> {
  const campanhas = linhas.filter((l) => l.nivel === "campanha");
  const soma = (campo: "cadastros" | "foram" | "entraram" | "ja_membros" | "compradores" | "pedidos" | "vendido" | "gasto") =>
    campanhas.reduce((s, l) => s + (l[campo] ?? 0), 0);
  return {
    linhas,
    total: {
      cadastros: soma("cadastros"), foram: soma("foram"), entraram: soma("entraram"), ja_membros: soma("ja_membros"),
      compradores: soma("compradores"), pedidos: soma("pedidos"), vendido: soma("vendido"), gasto: soma("gasto"),
    },
  };
}

const COM_GASTO = linha("Coleção de verão", 200, [20, 10, 8, 2, 2, 100]);
const SEM_GASTO = linha("Lançamento", null, [50, 40, 30, 5, 6, 3000]);
const SEM_CAMPANHA = linha(null, null, [30, 0, 0, 4, 5, 4000]);

/** O que as três telas mostram: o cartão do topo, o custo de cada degrau e o bico. */
function naTela(r: Pick<RelatorioParaTela, "total" | "linhas">) {
  const conta = contaDoGasto(r);
  const retorno = faixaDoTotal(r.total, true, conta)[2];
  return {
    retorno: retorno.valor,
    detalhe: sp(retorno.detalhe),
    custos: degrausDoTotal(r.total, conta.contas).map((d) => sp(d.custo)),
    bico: bicoDoTotal(r.total, conta.contas).direita,
    nota: sp(notaDaConta(conta, true)),
  };
}

test("a venda sem campanha e a de campanha sem gasto não entram no retorno nem no custo", () => {
  const r = relatorio(COM_GASTO, SEM_GASTO, SEM_CAMPANHA);
  assert.equal(r.total.vendido / r.total.gasto!, 35.5, "a conta que a tela fazia");
  assert.deepEqual(naTela(r), {
    retorno: "0,5×",
    detalhe: "R$ 100 vendidos nas campanhas com gasto",
    custos: ["R$ 10,00", "R$ 20,00", "R$ 25,00", "R$ 100,00"],
    bico: "0,5× de retorno",
    nota:
      "O custo de cada um e o retorno contam só as campanhas com gasto: 20 cadastros e R$ 100 vendidos. "
      + "1 campanha trouxe cadastro e está sem gasto. Se é anúncio pago, conecte a conta de anúncios ou lance o gasto dela.",
  });
  // O funil continua com todo mundo.
  assert.deepEqual(degrausDoTotal(r.total, contaDoGasto(r).contas).map((d) => d.valor), [100, 50, 38, 11]);
  assert.equal(sp(bicoDoTotal(r.total, contaDoGasto(r).contas).valor), "R$ 7.100");
});

test("loja sem a Jornada não tem conta para conectar: a nota só pede o lançamento", () => {
  const nota = sp(notaDaConta(contaDoGasto(relatorio(COM_GASTO, SEM_GASTO)), false))!;
  assert.match(nota, /1 campanha trouxe cadastro e está sem gasto\. Se é anúncio pago, lance o gasto dela\.$/);
});

test("todo cadastro em campanha com gasto: a conta é a do total, sem nota", () => {
  const r = relatorio(COM_GASTO, linha("Outra", 100, [10, 5, 4, 1, 1, 500]));
  const conta = contaDoGasto(r);
  assert.deepEqual(conta, { contas: r.total, parcial: false, semGasto: 0, deConversa: 0 });
  assert.equal(notaDaConta(conta), null);
  assert.equal(naTela(r).retorno, "2,0×");
  assert.equal(naTela(r).detalhe, "R$ 2,00 vendidos a cada R$ 1 de anúncio");
});

test("só falta quem chegou sem campanha: a nota não pede gasto de ninguém", () => {
  // A que só trouxe conversa também não: não há cadastro dela fora da conta.
  for (const mais of [[], [linha("Só conversa", null, ZERO, { conversas: 4 })]]) {
    assert.equal(naTela(relatorio(COM_GASTO, SEM_CAMPANHA, ...mais)).nota,
      "O custo de cada um e o retorno contam só as campanhas com gasto: 20 cadastros e R$ 100 vendidos.");
  }
});

test("há gasto e nenhum cadastro ligado a ele: travessão, nunca 0,0×", () => {
  const r = relatorio(linha("Da conta", 300, ZERO), SEM_GASTO, linha("Outra sem gasto", null, [1, 0, 0, 0, 0, 0]), SEM_CAMPANHA);
  assert.equal(contaDoGasto(r).contas, null);
  assert.deepEqual(naTela(r), {
    retorno: "—",
    detalhe: "nenhum cadastro veio de campanha com gasto",
    custos: [null, null, null, null],
    bico: null,
    nota:
      "Sem custo nem retorno: nenhum cadastro do período veio de campanha com gasto. "
      + "2 campanhas trouxeram cadastro e estão sem gasto. Se são anúncio pago, conecte a conta de anúncios ou lance o gasto delas.",
  });
});

test("gasto e nenhum cadastro na loja: o zero é verdade", () => {
  const r = relatorio(linha("Da conta", 300, ZERO));
  assert.equal(naTela(r).retorno, "0,0×");
  assert.equal(naTela(r).nota, null);
});

test("trouxe cadastro e não vendeu: 0,0× e a nota diz", () => {
  const r = relatorio(linha("Coleção de verão", 200, [1, 1, 1, 0, 0, 0]), SEM_CAMPANHA);
  assert.equal(naTela(r).retorno, "0,0×");
  assert.deepEqual(naTela(r).custos, ["R$ 200,00", "R$ 200,00", "R$ 200,00", null]);
  assert.equal(naTela(r).nota, "O custo de cada um e o retorno contam só as campanhas com gasto: 1 cadastro e nenhuma venda.");
});

test("gasto da campanha que também gastou em outro texto (zero na linha): a venda dela entra", () => {
  const r = relatorio(COM_GASTO, linha("colecao-de-verao", 0, [5, 5, 5, 1, 1, 300]));
  assert.equal(contaDoGasto(r).parcial, false);
  assert.equal(naTela(r).retorno, "2,0×");
});

test("campanha de conversa sem venda ligada fica fora com o gasto dela, como na linha", () => {
  const conversa = linha("Chama no zap", 700, [3, 0, 0, 0, 0, 0], { conversas: 300 });
  const vendeu = linha("Zap que vendeu", 100, [1, 0, 0, 1, 1, 250], { conversas: 50 });
  const r = relatorio(COM_GASTO, conversa, vendeu);
  assert.equal(contaDoGasto(r).deConversa, 700);
  assert.equal(naTela(r).retorno, "1,2×");
  assert.equal(naTela(r).bico, "1,2× de retorno");
  assert.deepEqual(naTela(r).custos, ["R$ 14,29", "R$ 30,00", "R$ 37,50", "R$ 100,00"]);
  assert.equal(naTela(r).nota,
    "O custo de cada um e o retorno contam só as campanhas com gasto: 21 cadastros e R$ 350 vendidos. "
    + "Ficam de fora R$ 700 de anúncio de conversa: as vendas do WhatsApp ainda não estão ligadas a ele.");
  // Mesmo sem nenhum cadastro nela, o gasto que ficou de fora é dito.
  assert.match(naTela(relatorio(COM_GASTO, linha("Chama no zap", 700, ZERO, { conversas: 300 }))).nota!, /Ficam de fora R\$ 700/);
});

test("só anúncio de conversa: nada a dividir", () => {
  const r = relatorio(linha("Chama no zap", 700, ZERO, { conversas: 300 }), SEM_CAMPANHA);
  assert.equal(contaDoGasto(r).contas, null);
  assert.equal(naTela(r).retorno, "—");
  // Nem com o cadastro de uma campanha que não gastou nada no período.
  assert.equal(naTela(relatorio(...r.linhas, linha("Parada", 0, [5, 5, 5, 1, 1, 300]))).detalhe, "nenhum cadastro veio de campanha com gasto");
});

test("sem gasto, ou escondido de quem não pode ver: nada muda e nenhuma nota", () => {
  for (const gasto of [0, null]) {
    const r = relatorio(SEM_GASTO, SEM_CAMPANHA);
    r.total.gasto = gasto;
    assert.deepEqual(contaDoGasto(r), { contas: r.total, parcial: false, semGasto: 0, deConversa: 0 });
    assert.equal(naTela(r).retorno, "—");
    assert.equal(naTela(r).nota, null);
  }
});

test("conjunto e anúncio não somam de novo, e quem comprou por duas campanhas conta uma vez", () => {
  const r = relatorio(
    COM_GASTO,
    { ...COM_GASTO, nivel: "conjunto", conjunto: "A", gasto: null },
    { ...COM_GASTO, nivel: "anuncio", conjunto: "A", anuncio: "1", gasto: null },
    linha("Outra", 10.1, [10, 5, 4, 2, 2, 0.1]), linha("Mais uma", 20.2, [1, 0, 0, 0, 0, 0.2]),
  );
  r.total.compradores = 3;
  const { contas, semGasto } = contaDoGasto(r);
  assert.deepEqual([contas!.cadastros, contas!.compradores, contas!.vendido, contas!.gasto], [31, 3, 100.3, 230.3]);
  assert.equal(semGasto, 0, "o gasto é só da campanha: conjunto e anúncio vêm nulos");
});

test("um pedido negativo (estorno) sai como veio", () => {
  const r = relatorio(linha("Coleção de verão", 100, [2, 0, 0, 1, 1, -50]), SEM_CAMPANHA);
  assert.equal(naTela(r).retorno, "-0,5×");
  assert.equal(naTela(r).detalhe, "-R$ 50 vendidos nas campanhas com gasto");
});
