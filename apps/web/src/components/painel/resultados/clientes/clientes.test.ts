import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { lerFicha, lerPaginaDePessoas } from "@/lib/jornada/pessoas";
import { ehRespostaDaFicha, ehRespostaDePessoas, juntarPessoas, nomeDoArquivo } from "@/lib/jornada/tela-clientes";

import { FichaDaPessoaNaTela, type PropsDaFicha } from "./ficha";
import { ListaDePessoas, type PropsDaLista } from "./lista-de-pessoas";

const ID = "30a70000-0000-4000-8000-0000000000a1";
const HOSTIL = "<img src=x onerror=alert(1)>";

const pessoa = lerPaginaDePessoas({
  pessoas: [{
    id: ID, anonima: false, nome: HOSTIL, telefone: "+5511900000000", codigo: "7K3F2", tipo: "pago", canal: "Instagram",
    campanha: "Natal", via: "cadastro", faixa: 3, visitas: 2, primeira: "2026-12-01T12:00:00+00:00",
    ultima: "2026-12-20T12:00:00+00:00", pedidos: 1, vendido: 100,
  }],
  proxima: null,
}).pessoas[0];

const lista = (muda: Partial<PropsDaLista> = {}) =>
  renderToStaticMarkup(
    React.createElement(ListaDePessoas, {
      estado: "ok", pessoas: [pessoa], funil: "todos", temMais: false, carregandoMais: false, erroAoCarregarMais: false,
      comBusca: false, comFiltro: false, semOrigem: false, selecionada: null, agora: new Date("2026-12-24T12:00:00Z"),
      aoAbrir: () => {}, aoTirarFiltro: () => {}, aoCarregarMais: () => {}, aoTentarDeNovo: () => {}, ...muda,
    } as PropsDaLista),
  );

test("lista: carregando, erro, vazio e busca sem resultado, cada um anunciado", () => {
  const carregando = lista({ estado: "carregando", pessoas: [] });
  assert.match(carregando, /role="status"[^>]*>Carregando as pessoas/);
  assert.match(carregando, /pn-skeleton/);
  const erro = lista({ estado: "erro", pessoas: [] });
  assert.match(erro, /role="alert"/);
  assert.match(erro, /Não deu para carregar as pessoas/);
  assert.match(erro, /Tentar de novo/);
  assert.match(lista({ pessoas: [] }), /Ninguém neste período\./);
  assert.match(lista({ pessoas: [], comFiltro: true }), /Ninguém neste período com esse filtro\./);
  assert.match(lista({ pessoas: [], comBusca: true }), /Ninguém encontrado para essa busca\./);
  assert.doesNotMatch(lista({ pessoas: [], comBusca: true }), /Procurar sem o filtro/);
  const comOsDois = lista({ pessoas: [], comBusca: true, comFiltro: true });
  assert.match(comOsDois, /Ninguém encontrado para essa busca com esse filtro\./);
  assert.match(comOsDois, /<button[^>]*>Procurar sem o filtro<\/button>/);
});

test("lista das vendas sem origem: diz a ordem e como marcar; vazia, diz onde está a venda sem telefone", () => {
  const html = lista({ comFiltro: true, semOrigem: true });
  assert.match(html, /Do maior valor para o menor\. Abra a pessoa, toque em “Origem” na venda mais antiga/);
  assert.doesNotMatch(html, /sem telefone/);
  assert.doesNotMatch(lista({ comFiltro: true }), /Do maior valor/);
  const vazia = lista({ pessoas: [], comFiltro: true, semOrigem: true });
  assert.match(vazia, /Ninguém com venda sem origem neste período\. Venda sem telefone não aparece aqui: marque em Vendas\./);
  assert.doesNotMatch(vazia, /Do maior valor/);
  assert.match(lista({ pessoas: [], comBusca: true, comFiltro: true, semOrigem: true }), /Ninguém encontrado para essa busca com esse filtro\./);
});

test("lista: nome hostil sai como texto, a linha é um botão e há mais para carregar", () => {
  const html = lista({ selecionada: ID, temMais: true });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, new RegExp(`<button[^>]*aria-pressed="true"[^>]*data-pessoa="${ID}"|<button[^>]*data-pessoa="${ID}"[^>]*aria-pressed="true"`));
  assert.match(html, /Carregar mais/);
  assert.match(html, /1 pessoa na lista, há mais/);
  assert.doesNotMatch(lista(), /Carregar mais/);
  assert.match(lista({ temMais: true, erroAoCarregarMais: true }), /role="alert"[^>]*>Não deu para carregar mais/);
});

const ficha = (muda: Record<string, unknown> = {}) =>
  lerFicha({
    id: ID, anonima: false, nome: HOSTIL, telefone: "+5511900000000", temEmail: false, codigos: ["7K3F2"], aparelhos: [],
    desde: "2026-11-01T12:00:00+00:00", grupos: [],
    visitas: [{
      id: "v1", em: "2026-12-02T10:00:00+00:00", ate: "2026-12-02T10:20:00+00:00", medida: false, superficie: "site",
      entrada: null, tipo: null, canal: null, campanha: null, conjunto: null, anuncio: null, palavra: null,
      via: "cadastro", fez: [], paginas: [], produtos: [], contato: null, whatsapp: null, sacola: null, pagamento: null,
      cidade: "Cidade Exemplo", estado: "SP",
    }],
    pedidos: [{
      id: "d1", pedidoId: "30a70000-0000-4000-8000-0000000000e1", em: "2026-12-03T10:00:00+00:00", valor: 50,
      situacao: "paga", origem: "manual", primeira: true, contada: null, itens: null, ultimo: null, primeiro: null,
    }],
    ...muda,
  })!;

const tela = (muda: Partial<PropsDaFicha> = {}) =>
  renderToStaticMarkup(
    React.createElement(FichaDaPessoaNaTela, {
      ficha: ficha(), agora: new Date("2026-12-24T12:00:00Z"), podeMudar: true, baixando: false, erroDoBaixar: "",
      aoUnir: () => {}, aoBaixar: () => {}, aoEsquecer: () => {},
      ligarVenda: (pedidoId: string) => React.createElement("p", null, `LIGAR ${pedidoId}`), ...muda,
    } as PropsDaFicha),
  );

test("ficha: cabeçalho, resumo, caminho em lista e o que foi montado depois aparece marcado", () => {
  const html = tela();
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /\+55 11 90000-0000/);
  assert.match(html, /Cidade Exemplo, SP/);
  assert.match(html, /href="https:\/\/wa\.me\/5511900000000" target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /<ol/);
  assert.match(html, /data-montado="true"/);
  assert.match(html, /Montado depois/);
  assert.match(html, /Certeza: Pelo telefone/);
  assert.match(html, /pelo telefone ou e-mail do cadastro/);
  assert.match(html, /Esta venda ainda não tem origem\./);
  assert.match(html, /LIGAR 30a70000-0000-4000-8000-0000000000e1/);
});

test("ficha: sem permissão não há unir, baixar nem esquecer; sem nome não há unir nem esquecer", () => {
  const com = tela();
  for (const acao of [/Unir com outra pessoa/, /Baixar os dados desta pessoa/, /Esquecer esta pessoa/]) assert.match(com, acao);
  const sem = tela({ podeMudar: false });
  assert.doesNotMatch(sem, /Unir com outra|Baixar os dados|Esquecer esta/);
  assert.match(sem, /Chamar no WhatsApp/);
  const anonima = tela({ ficha: ficha({ anonima: true, nome: null, telefone: null }) });
  assert.doesNotMatch(anonima, /Unir com outra|Esquecer esta|Chamar no WhatsApp/);
  assert.match(anonima, /Baixar os dados desta pessoa/);
  assert.match(anonima, /Visitante sem nome · 7K3F2/);
});

test("ficha: erro ao baixar sai em alerta", () => {
  assert.match(tela({ erroDoBaixar: "Não deu para baixar." }), /role="alert"[^>]*>Não deu para baixar\./);
});

test("ficha: com 200 pedidos, avisa que os totais contam só os mais novos", () => {
  const um = ficha().pedidos[0];
  assert.doesNotMatch(tela(), /mais novos/);
  assert.match(tela({ ficha: { ...ficha(), pedidos: Array.from({ length: 200 }, (_, i) => ({ ...um, id: `d${i}` })) } }), /mais novos/);
});

test("respostas tortas são recusadas, a página seguinte não repete ninguém e o nome do arquivo vem do servidor", () => {
  assert.ok(ehRespostaDePessoas({ pessoas: [pessoa], proxima: null }));
  for (const torta of [null, {}, { pessoas: [{}], proxima: null }, { pessoas: [], proxima: 1 }]) assert.ok(!ehRespostaDePessoas(torta));
  assert.ok(ehRespostaDaFicha({ pessoa: ficha() }));
  for (const torta of [null, {}, { pessoa: { id: 1 } }]) assert.ok(!ehRespostaDaFicha(torta));
  assert.deepEqual(juntarPessoas([pessoa], [pessoa, { ...pessoa, id: "b" }]).map((p) => p.id), [ID, "b"]);
  assert.equal(nomeDoArquivo('attachment; filename="dados-da-pessoa-2026-12-24.json"'), "dados-da-pessoa-2026-12-24.json");
  assert.equal(nomeDoArquivo(null), "dados-da-pessoa.json");
  assert.equal(nomeDoArquivo('attachment; filename="../x.sh"'), "dados-da-pessoa.json");
});
