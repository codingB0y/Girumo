import assert from "node:assert/strict";
import { test } from "node:test";

import {
  celulas, csvDasPalavras, emCentavos, lerPalavras, linhasDoTipo, montarPalavras, recomendar,
  type Candidata, type OpcoesDaTela, type PalavrasDoBanco,
} from "./palavras";

const SEM_PALAVRA = { iphone: 0, sem_palavra: 0, link_repetido: 0, esperando: 0, nao_encontrado: 0 };
const OPCOES: OpcoesDaTela = {
  periodo: { de: "2026-12-01", ate: "2026-12-23" }, veGasto: true, googleLigado: true, buscaLigada: true, semPalavra: SEM_PALAVRA,
};
const paga = (chave: string, mais: Partial<PalavrasDoBanco["pagas"][number]> = {}) => ({
  chave, nome: chave, custo: 0, cliques: 1, contatos: 0, pedidos: 0, pagos: 0, vendido: 0, pagina: null, perdido: null,
  posicaoDeGraca: null, ...mais,
});
const banco = (mais: Partial<PalavrasDoBanco> = {}): PalavrasDoBanco => ({
  gastoGoogle: 0, googleLidoAte: "2026-12-23", custoPalavras: 0, totalPagas: 0, pagas: [], demais: null,
  resumoPago: { pedidos: 0, pagos: 0, vendido: 0, semPalavra: 0 }, resumoGraca: { pedidos: 0, pagos: 0, vendido: 0 },
  totalGraca: 0, graca: [], grupos: [], posicao: { agora: null, antes: null }, buscaNoPeriodo: false, buscaLidaAte: null,
  ...mais,
});
const somaDoGasto = (l: { gasto: number | null }[]) => Math.round(l.reduce((s, x) => s + (x.gasto ?? 0), 0) * 100);

test("os centavos das partes somam o total arredondado, mesmo com três terços", () => {
  assert.deepEqual(emCentavos([10 / 3, 10 / 3, 10 / 3]), [334, 333, 333]);
  assert.equal(emCentavos([0.005, 0.005, 0.005]).reduce((s, v) => s + v, 0), 2);
});

test("palavras mais a linha sem palavra dão o gasto do Google no centavo", () => {
  const r = montarPalavras(banco({
    gastoGoogle: 100.01, custoPalavras: 20 / 3, totalPagas: 3,
    pagas: [paga("a", { custo: 10 / 3 }), paga("b", { custo: 10 / 3 })],
    demais: { palavras: 1, custo: 0, cliques: 1, contatos: 0, pedidos: 0, vendido: 0 },
  }), OPCOES);
  assert.equal(somaDoGasto(r.linhas), 10001);
  const resto = r.linhas.at(-1)!;
  assert.equal(resto.resto, "sem_palavra");
  assert.equal(resto.nome, "sem palavra (outras campanhas)");
});

test("sem sobra não existe a linha sem palavra", () => {
  const r = montarPalavras(banco({ gastoGoogle: 7.5, custoPalavras: 7.5, pagas: [paga("a", { custo: 7.5 })] }), OPCOES);
  assert.equal(r.linhas.length, 1);
});

test("a venda de graça é repartida pelos cliques da página e sai estimada", () => {
  const r = montarPalavras(banco({
    graca: [
      { chave: "calca", nome: "Calça", cliques: 30, posicao: 3.04, pagina: "loja-exemplo.com.br/calcas" },
      { chave: "jeans", nome: "jeans", cliques: 10, posicao: 8, pagina: "loja-exemplo.com.br/calcas" },
    ],
    grupos: [{
      pagina: "loja-exemplo.com.br/calcas", dia: "2026-12-10", vendido: 100, pedidos: 4, pagos: 4, contatos: 8,
      consultas: [{ consulta: "calca", nome: "Calça", cliques: 3 }, { consulta: "jeans", nome: "jeans", cliques: 1 }],
    }],
    buscaNoPeriodo: true,
  }), OPCOES);
  const [a, b] = r.linhas;
  assert.deepEqual([a.nome, a.vendido, a.pedidos, a.contatos, a.cliques, a.posicao, a.pagina, a.estimado],
    ["Calça", 75, 3, 6, 30, 3, "/calcas", true]);
  assert.deepEqual([b.vendido, b.pedidos, b.contatos], [25, 1, 2]);
  assert.equal(celulas(a).vendido, "≈ R$\u00a075");
  assert.equal(celulas(a).cliques, "30");
});

test("venda numa página sem clique vira 'não informada', e o que o Google escondeu vira 'outras palavras'", () => {
  const grupo = { dia: "2026-12-10", pedidos: 1, pagos: 1, contatos: 0 };
  const r = montarPalavras(banco({
    graca: [{ chave: "", nome: "", cliques: 5, posicao: null, pagina: "loja-exemplo.com.br/" }],
    grupos: [
      { ...grupo, pagina: "loja-exemplo.com.br/", vendido: 10, consultas: [{ consulta: "", nome: "", cliques: 5 }] },
      { ...grupo, pagina: "loja-exemplo.com.br/x", vendido: 20, consultas: [] },
    ],
  }), OPCOES);
  assert.deepEqual(r.linhas.map((l) => [l.nome, l.vendido]), [["não informada", 20], ["outras palavras", 10]]);
});

const boa: Candidata = { nome: "calça atacado", gasto: 100, vendido: 940, pagos: 3, perdido: 20.1, posicaoDeGraca: 2 };

test("cabe mais verba: 3 vendas, retorno acima da média e mais de 20% perdidas", () => {
  const tipos = (c: Partial<Candidata>, media = 5) => recomendar([{ ...boa, ...c }], media, false).map((r) => r.tipo);
  assert.deepEqual(tipos({}), ["verba"]);
  assert.deepEqual(tipos({ pagos: 2 }), []);
  assert.deepEqual(tipos({ perdido: 20 }), []);
  assert.deepEqual(tipos({ perdido: null }), []);
  assert.deepEqual(tipos({}, 9.4), [], "igual à média não é acima dela");
  assert.match(recomendar([boa], 5, false)[0].texto, /voltou 9,4 vezes, e a campanha dela perdeu 20,1%/);
});

test("paga e já aparece vai até a 3ª posição; falta página começa depois da 10ª", () => {
  const tipos = (c: Partial<Candidata>) => recomendar([{ ...boa, perdido: null, ...c }], 5, true).map((r) => r.tipo);
  assert.deepEqual(tipos({ posicaoDeGraca: 3 }), ["aparece"]);
  assert.deepEqual(tipos({ posicaoDeGraca: 4 }), []);
  assert.deepEqual(tipos({ posicaoDeGraca: 10 }), []);
  assert.deepEqual(tipos({ posicaoDeGraca: 11 }), ["pagina"]);
  assert.deepEqual(tipos({ posicaoDeGraca: null }), ["pagina"]);
  assert.deepEqual(tipos({ posicaoDeGraca: null, pagos: 2 }), []);
  assert.deepEqual(recomendar([{ ...boa, perdido: null, posicaoDeGraca: null }], 5, false), [], "sem a busca lida, nada");
});

test("sem ads:manage não sai gasto, nem a linha sem palavra, nem recomendação com dinheiro", () => {
  const dados = banco({
    gastoGoogle: 200, custoPalavras: 100, totalPagas: 2, buscaNoPeriodo: true,
    resumoPago: { pedidos: 5, pagos: 5, vendido: 900, semPalavra: 0 },
    pagas: [paga("a", { custo: 60, pagos: 5, pedidos: 5, vendido: 900, perdido: 50 }), paga("so-custo", { custo: 40, cliques: 0 })],
  });
  const r = montarPalavras(dados, { ...OPCOES, veGasto: false });
  assert.deepEqual(r.linhas.map((l) => [l.nome, l.gasto, l.retorno]), [["a", null, null]]);
  assert.equal(r.totais.anuncio, 1);
  assert.deepEqual(r.recomendacoes.map((x) => x.tipo), ["pagina"]);
  assert.doesNotMatch(JSON.stringify(r), /200|R\$/);
});

test("sem a busca ligada não há recomendação de busca; a planilha tem as mesmas linhas e células", () => {
  const dados = banco({ gastoGoogle: 10, custoPalavras: 10, totalPagas: 1, buscaNoPeriodo: true,
    pagas: [paga("=soma(1)", { custo: 10, pagos: 4, pedidos: 4, vendido: 80 })] });
  const r = montarPalavras(dados, { ...OPCOES, buscaLigada: false });
  assert.deepEqual(r.recomendacoes, []);
  const csv = csvDasPalavras(linhasDoTipo(r.linhas, "anuncio"), true).split("\r\n");
  assert.equal(csv.length, r.linhas.length + 2);
  assert.match(csv[1], /^"'=soma\(1\)";/);
  assert.match(csv[1], /"R\$\u00a010,00";"8,0×"$/);
  assert.doesNotMatch(csvDasPalavras(r.linhas, false), /Gasto|R\$\u00a010,00/);
});

test("formato que mudar no banco quebra com o nome do campo", () => {
  assert.throws(() => lerPalavras({ ...banco(), gastoGoogle: "x" }), /palavras invalido: gastoGoogle/);
});

test("sem ads:manage a ordem das empatadas não segue o gasto, e as demais saem sem contagem", () => {
  const r = montarPalavras(banco({
    gastoGoogle: 30, custoPalavras: 30, totalPagas: 3,
    pagas: [paga("cara", { custo: 20, cliques: 1 }), paga("clicada", { custo: 5, cliques: 50 })],
    demais: { palavras: 1, custo: 5, cliques: 1, contatos: 0, pedidos: 0, vendido: 0 },
  }), { ...OPCOES, veGasto: false });
  assert.deepEqual(r.linhas.map((l) => l.nome), ["clicada", "cara", "outras palavras do anúncio"]);
});

test("a palavra que é a própria média da loja não é recomendada", () => {
  const r = montarPalavras(banco({
    gastoGoogle: 300, custoPalavras: 300, totalPagas: 1,
    resumoPago: { pedidos: 3, pagos: 3, vendido: 1000, semPalavra: 0 },
    pagas: [paga("a", { custo: 300, pedidos: 3, pagos: 3, vendido: 1000, perdido: 50 })],
  }), OPCOES);
  assert.deepEqual(r.recomendacoes, []);
});

test("10,4 ainda é a 10ª posição; as demais sem custo lido não viram zero; venda sem página aparece", () => {
  assert.deepEqual(recomendar([{ ...boa, perdido: null, posicaoDeGraca: 10.4 }], 5, true), []);
  const r = montarPalavras(banco({
    totalPagas: 2, demais: { palavras: 1, custo: null, cliques: null, contatos: 2, pedidos: 0, vendido: 0 },
    grupos: [{ pagina: "", dia: "2026-12-10", vendido: 300, pedidos: 1, pagos: 1, contatos: 0, consultas: [] }],
  }), OPCOES);
  const demais = r.linhas.find((l) => l.resto === "demais")!;
  assert.deepEqual([demais.gasto, demais.cliques], [null, null]);
  assert.equal(r.linhas.some((l) => l.resto === "sem_palavra"), false);
  const graca = r.linhas.find((l) => l.tipo === "graca")!;
  assert.deepEqual([graca.nome, graca.vendido, graca.pagina], ["não informada", 300, null]);
});
