import assert from "node:assert/strict";
import { test } from "node:test";

import { faltaNoItem, puladaPorRegra, recolhe, temErroNoItem, tituloDoItem } from "./item-recolhido";
import type { CampoDaLista } from "./editor";
import type { Campo } from "./tipos";

const texto = (id: string, opcional?: true): Campo => ({ id, nome: id, tipo: "texto", max: 40, ...(opcional ? { opcional } : {}) });
const lista = (item: Campo[]): CampoDaLista => ({ id: "opcoes", nome: "Respostas", tipo: "lista", min: 2, max: 8, item });

test("só recolhe lista com mais de três campos por item", () => {
  assert.equal(recolhe(lista([texto("a"), texto("b"), texto("c")])), false);
  assert.equal(recolhe(lista([texto("a"), texto("b"), texto("c"), texto("d")])), true);
});

test("a linha fechada mostra o primeiro texto do item, ou o nome e a posição", () => {
  const campo = lista([texto("rotulo"), texto("eco")]);
  assert.equal(tituloDoItem(campo, { rotulo: "Tenho loja" }, 1, new Map()), "Tenho loja");
  assert.equal(tituloDoItem(campo, { rotulo: "  " }, 1, new Map()), "rotulo 2");
});

test("item que começa por produto mostra o nome dele", () => {
  const campo = lista([{ id: "produto", nome: "Produto", tipo: "produtos", min: 1, max: 1 }, texto("quantidade", true)]);
  assert.equal(tituloDoItem(campo, { produto: ["1"], quantidade: "2" }, 0, new Map([["1", "Kit Exemplo"]])), "Kit Exemplo");
  assert.equal(tituloDoItem(campo, { produto: [], quantidade: "2" }, 0, new Map()), "produto 1");
});

test("falta: obrigatório vazio em qualquer nível; opcional vazio não", () => {
  const opcoes: Campo = { id: "opcoes", nome: "Respostas", tipo: "lista", min: 2, max: 8, item: [texto("rotulo"), texto("eco", true)] };
  const campos = [texto("pergunta"), opcoes];
  const cheia = { pergunta: "Você revende?", opcoes: [{ rotulo: "Sim" }, { rotulo: "Não" }] };
  assert.equal(faltaNoItem(campos, cheia), false);
  assert.equal(faltaNoItem(campos, { ...cheia, pergunta: "" }), true);
  assert.equal(faltaNoItem(campos, { ...cheia, opcoes: [{ rotulo: "Sim" }] }), true);
  assert.equal(faltaNoItem(campos, { ...cheia, opcoes: [{ rotulo: "Sim" }, { rotulo: "" }] }), true);
  assert.equal(faltaNoItem([{ id: "p", nome: "Produto", tipo: "produtos", min: 1, max: 1 }], { p: [] }), true);
  assert.equal(faltaNoItem([{ id: "f", nome: "Foto", tipo: "foto", proporcao: [1, 1], minimo: [1, 1] }], {}), true);
  assert.equal(faltaNoItem([{ id: "m", nome: "Ligar", tipo: "liga" }], {}), false);
});

test("erro de um campo dentro do item marca o item, sem confundir o 1 com o 10", () => {
  const erros = new Map([["perguntas.10.opcoes.0.rotulo", "x"]]);
  assert.equal(temErroNoItem(erros, "perguntas.10"), true);
  assert.equal(temErroNoItem(erros, "perguntas.1"), false);
  assert.equal(temErroNoItem(new Map([["perguntas.1", "x"]]), "perguntas.1"), true);
});

test("a nota de pulada só aparece quando a regra vale", () => {
  const regra = { pula_de: "2", pula_r1: "1" };
  assert.equal(puladaPorRegra(regra, 2), true);
  assert.equal(puladaPorRegra(regra, 1), false);
  assert.equal(puladaPorRegra(regra, 0), false);
  assert.equal(puladaPorRegra({ pula_de: "2" }, 2), false);
  assert.equal(puladaPorRegra({}, 2), false);
});
