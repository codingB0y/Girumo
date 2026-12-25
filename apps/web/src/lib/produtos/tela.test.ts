import assert from "node:assert/strict";
import { test } from "node:test";

import {
  agruparProdutos, casaBusca, filtrarProdutos, fraseDaAtualizacao, moverProduto, nomeComum, numerosPorProduto, ordenarProdutos,
  vitrineDoProduto, type Variacao,
} from "./tela";

const VITRINE = { resumo: null, selo: null, ordem: null, visivel: true, noKit: [], idades: null, video: null, nome: null, fotos: [] };
const sku = (n: number, o: Partial<Variacao> = {}): Variacao => ({
  sku: String(n), produto: "11", nome: `Conjunto Exemplo - ${n}`, slug: "conjunto-exemplo", preco: 100, precoPromocional: null,
  temEstoque: true, fotos: [], categoria: null, vitrine: VITRINE, ativo: true, estoque: 3, temLink: true, atualizadoEm: "2026-12-20T10:00:00Z", ...o,
});

test("nome do produto: a parte comum dos títulos, sem inventar", () => {
  assert.equal(nomeComum(["Conjunto Exemplo - P", "Conjunto Exemplo - M"]), "Conjunto Exemplo");
  assert.equal(nomeComum(["Vestido Lua (2)", "Vestido Lua (4)"]), "Vestido Lua");
  assert.equal(nomeComum(["Body Azul"]), "Body Azul");
  assert.equal(nomeComum(["Azul", "Rosa"]), "Azul", "sem parte comum vale o primeiro título");
  assert.equal(nomeComum(["Kit 30 peças", "Kit 50 peças"]), "Kit");
});

test("agrupa as variações numa linha, com faixa de preço e estoque somado", () => {
  const [p, ...resto] = agruparProdutos([
    sku(1, { nome: "Conjunto Exemplo - P", preco: 100, precoPromocional: 80, estoque: 2 }),
    sku(2, { nome: "Conjunto Exemplo - M", preco: 120, estoque: 5, atualizadoEm: "2026-12-21T10:00:00Z", fotos: [{ url: "https://images.yampi.me/a.jpg", alt: "a" }] }),
    sku(3, { nome: "Conjunto Exemplo - G", preco: 999, estoque: 7, ativo: false, temEstoque: false }),
  ]);
  assert.equal(resto.length, 0);
  assert.equal(p.nome, "Conjunto Exemplo");
  assert.deepEqual(p.variacoes.map((v) => v.rotulo), ["P", "M", "G"]);
  assert.deepEqual(p.preco, { de: 80, ate: 120 }, "fora do catálogo não entra no preço");
  assert.deepEqual(p.precoCheio, { de: 100, ate: 120 });
  assert.equal(p.estoque, 7);
  assert.equal(p.atualizadoEm, "2026-12-21T10:00:00Z");
  assert.equal(p.foto?.url, "https://images.yampi.me/a.jpg");
  assert.equal(p.custo, undefined, "sem custo na resposta, não há custo na tela");
});

test("custo só quando vem; estoque que a Yampi não controla é null", () => {
  const [p] = agruparProdutos([sku(1, { custo: 40, estoque: null }), sku(2, { custo: 50 })]);
  assert.deepEqual(p.custo, { de: 40, ate: 50 });
  assert.equal(p.estoque, null);
});

test("filtros e busca", () => {
  const produtos = agruparProdutos([
    sku(1, { produto: "1", nome: "Macacão Sol", categoria: "Bebê" }),
    sku(2, { produto: "2", nome: "Vestido Lua", temEstoque: false, estoque: 0 }),
    sku(3, { produto: "3", nome: "Body Mar", vitrine: { ...VITRINE, visivel: false } }),
    sku(4, { produto: "4", nome: "Saia Flor", ativo: false, temEstoque: false }),
  ]);
  const nomes = (t: string, f: Parameters<typeof filtrarProdutos>[2]) => filtrarProdutos(produtos, t, f).map((p) => p.nome);
  assert.deepEqual(nomes("macacao", "todos"), ["Macacão Sol"]);
  assert.deepEqual(nomes("bebe", "todos"), ["Macacão Sol"]);
  assert.deepEqual(nomes("3", "todos"), ["Body Mar"], "pelo código do SKU");
  assert.deepEqual(nomes("", "sem_estoque"), ["Vestido Lua"], "fora do catálogo não conta como sem estoque");
  assert.deepEqual(nomes("", "escondido"), ["Body Mar"]);
  assert.deepEqual(nomes("", "fora"), ["Saia Flor"]);
  assert.equal(casaBusca("  ", "qualquer"), true);
});

test("ordem: a da vitrine primeiro, o resto pelo nome", () => {
  const produtos = agruparProdutos([
    sku(1, { produto: "1", nome: "Zebra" }),
    sku(2, { produto: "2", nome: "Abelha" }),
    sku(3, { produto: "3", nome: "Leão", vitrine: { ...VITRINE, ordem: 5 } }),
  ]);
  assert.deepEqual(produtos.map((p) => p.nome), ["Leão", "Abelha", "Zebra"]);
});

/** Aplica as mudanças e reordena como o servidor faz. */
function depois(lista: { id: string; nome: string; ordem: number | null }[], de: number, para: number) {
  const mudancas = moverProduto(lista, de, para);
  const nova = ordenarProdutos(lista.map((p) => ({ ...p, ordem: mudancas.has(p.id) ? mudancas.get(p.id)! : p.ordem })));
  for (const v of mudancas.values()) assert.ok(v >= 0 && v <= 9999 && Number.isInteger(v));
  return { nomes: nova.map((p) => p.nome).join(""), mudancas, nova };
}
const lista = (...ordens: (number | null)[]) => ordens.map((ordem, i) => ({ id: String(i), nome: "ABCDEFGH"[i], ordem }));

test("mover um produto grava o mínimo e o resultado é o pedido", () => {
  const semOrdem = lista(null, null, null, null);
  const r = depois(semOrdem, 2, 1);
  assert.equal(r.nomes, "ACBD");
  assert.deepEqual([...r.mudancas.keys()].sort(), ["0", "2"]);
  assert.ok(!r.mudancas.has("3"), "quem está depois continua sem ordem");

  const comVaga = depois(lista(10, 20, 30, 40), 3, 1);
  assert.equal(comVaga.nomes, "ADBC");
  assert.deepEqual([...comVaga.mudancas.keys()], ["3"], "há vaga entre os vizinhos: uma gravação só");

  assert.equal(depois(lista(10, 20, 30), 2, 0).nomes, "CAB");
  assert.equal(depois(lista(10, 20, 30), 0, 2).nomes, "BCA");
  assert.equal(depois(lista(1, 2, 3), 2, 1).nomes, "ACB", "sem vaga, renumera");
  assert.equal(depois(lista(5, 5, 5), 0, 1).nomes, "BAC", "empates");
  assert.equal(depois(lista(10, null, null), 0, 2).nomes, "BCA", "descendo para onde não há ordem");
  assert.equal(depois(lista(0, 1, null, null), 3, 0).nomes, "DABC");
  assert.equal(moverProduto(semOrdem, 1, 1).size, 0);
});

test("mover várias vezes numa lista grande fica na faixa de 0 a 9999", () => {
  let atual = Array.from({ length: 2000 }, (_, i) => ({ id: String(i), nome: `p${String(i).padStart(4, "0")}`, ordem: null as number | null }));
  for (const [de, para] of [[1999, 0], [5, 4], [1500, 1], [3, 1999], [1, 0]]) {
    const esperado = [...atual];
    esperado.splice(para, 0, ...esperado.splice(de, 1));
    const m = moverProduto(atual, de, para);
    atual = ordenarProdutos(atual.map((p) => (m.has(p.id) ? { ...p, ordem: m.get(p.id)! } : p)));
    assert.deepEqual(atual.map((p) => p.id), esperado.map((p) => p.id));
    assert.ok(atual.every((p) => p.ordem === null || (p.ordem >= 0 && p.ordem <= 9999)));
  }
});

test("textos da vitrine: a base ignora visível e ordem, para salvar um selo não esconder o produto", () => {
  const [p] = agruparProdutos([
    sku(1, { vitrine: { ...VITRINE, visivel: false, ordem: 3 } }),
    sku(2, { vitrine: { ...VITRINE, selo: "Novo" } }),
  ]);
  const r = vitrineDoProduto(p);
  assert.equal(r.vitrine.selo, "Novo");
  assert.equal(r.visibilidade, "mista");
  assert.equal(r.diferentes, true);
  const [q] = agruparProdutos([sku(1, { vitrine: { ...VITRINE, ordem: 1 } }), sku(2, { vitrine: { ...VITRINE, ordem: 2 } })]);
  assert.deepEqual([vitrineDoProduto(q).diferentes, vitrineDoProduto(q).visibilidade], [false, true]);
  const [r2] = agruparProdutos([sku(1, { vitrine: { ...VITRINE, visivel: false } }), sku(2)]);
  assert.equal(vitrineDoProduto(r2).diferentes, true, "só o visível diferente também avisa");
  const [r3] = agruparProdutos([sku(1), sku(2, { vitrine: { ...VITRINE, tituloNaBusca: "Conjunto no atacado" } })]);
  assert.deepEqual([vitrineDoProduto(r3).diferentes, vitrineDoProduto(r3).vitrine.tituloNaBusca], [true, "Conjunto no atacado"]);
  const comFoto = (descricaoDasFotos?: Record<string, string>) => ({ vitrine: { ...VITRINE, fotos: ["a"], descricaoDasFotos } });
  const diferem = (um?: Record<string, string>, outro?: Record<string, string>) =>
    vitrineDoProduto(agruparProdutos([sku(1, comFoto(um)), sku(2, comFoto(outro))])[0]).diferentes;
  assert.deepEqual([diferem({ a: "Vestido azul" }), diferem({ a: "Vestido azul" }, { a: "Vestido azul" }), diferem(undefined, {})], [true, false, false]);
});

test("nome e rótulos: só variações à venda, corte no último separador comum, parênteses inteiros", () => {
  const [p] = agruparProdutos([
    sku(1, { nome: "Calça - Tam 1" }), sku(2, { nome: "Calça - Tam 2" }),
    sku(3, { nome: "Nome antigo qualquer", ativo: false }),
  ]);
  assert.equal(p.nome, "Calça");
  assert.deepEqual(p.variacoes.map((v) => v.rotulo), ["Tam 1", "Tam 2", "Nome antigo qualquer"]);
  assert.equal(nomeComum(["Body / Cor Azul", "Body / Cor Rosa"]), "Body");
  assert.equal(nomeComum(["Meia | Kit 3", "Meia | Kit 6"]), "Meia");
  assert.equal(nomeComum(["Camiseta - Azul", "Camiseta - Azul - GG"]), "Camiseta - Azul");
  assert.equal(nomeComum(["Saia - Flor", "Saia - Flor"]), "Saia - Flor");
  const [q] = agruparProdutos([sku(1, { nome: "Conjunto P (2 anos)" }), sku(2, { nome: "Conjunto M (4 anos)" })]);
  assert.deepEqual(q.variacoes.map((v) => v.rotulo), ["P (2 anos)", "M (4 anos)"]);
  const [v] = agruparProdutos([sku(1, { nome: "Vestido (2)" }), sku(2, { nome: "Vestido (4)" })]);
  assert.deepEqual(v.variacoes.map((x) => x.rotulo), ["2", "4"]);
});

test("números da Jornada: soma as chaves do produto; sem casar, não há número (nunca zero)", () => {
  const produtos = agruparProdutos([
    sku(101, { produto: "11", nome: "Conjunto Exemplo - P" }),
    sku(102, { produto: "11", nome: "Conjunto Exemplo - M" }),
    sku(201, { produto: "22", nome: "Vestido Lua", slug: "vestido-lua" }),
  ]);
  const linha = (chave: string, o: object = {}) => ({ chave, detalhe: null, viram: 2, naSacola: 1, pedidos: 1, vendido: 10, ...o });
  const n = numerosPorProduto(produtos, [
    linha("conjunto exemplo - p"), linha("102"), linha("outra coisa"), linha("abc", { detalhe: "sem par", viram: null }),
  ]);
  assert.deepEqual(n.get("11"), { viram: 4, naSacola: 2, pedidos: 2, vendido: 20 });
  assert.equal(n.has("22"), false);
});

test("respostas do Buscar na Yampi agora, em palavras simples", () => {
  assert.match(fraseDaAtualizacao(200, { parcial: false, lidos: 3, pulados: 0 }).texto, /3 itens lidos/);
  assert.match(fraseDaAtualizacao(200, { parcial: true, lidos: 500, pulados: 0 }).texto, /continua sozinho/);
  assert.match(fraseDaAtualizacao(200, { parcial: false, lidos: 1, pulados: 2 }).texto, /2 não puderam ser lidos/);
  assert.equal(fraseDaAtualizacao(409, {}).conectar, true);
  assert.equal(fraseDaAtualizacao(429, { error: "Tente em 2 minutos." }).texto, "Tente em 2 minutos.");
  assert.match(fraseDaAtualizacao(502, {}).texto, /Yampi não respondeu/);
  assert.match(fraseDaAtualizacao(503, {}).texto, /indisponível/);
  assert.match(fraseDaAtualizacao(null, null).texto, /Sem conexão/);
  assert.doesNotMatch(fraseDaAtualizacao(null, null, true).texto, /Sem conexão/);
  assert.match(fraseDaAtualizacao(null, null, true).texto, /demorando/);
  const semRecarga = fraseDaAtualizacao(200, { parcial: false, lidos: 3, pulados: 0 }, false, false);
  assert.equal(semRecarga.tom, "erro");
  assert.doesNotMatch(semRecarga.texto, /atualizados/);
  assert.match(fraseDaAtualizacao(500, {}).texto, /Não deu/);
});

test("preço torto da Yampi (promocional zerado ou acima do cheio) vale o cheio, como na sacola", () => {
  const [p] = agruparProdutos([sku(1, { precoPromocional: 0 }), sku(2, { precoPromocional: 150 })]);
  assert.deepEqual(p.preco, { de: 100, ate: 100 });
  assert.equal(p.precoCheio, null);
});
