import { test } from "node:test";
import assert from "node:assert/strict";

import { abaDoChat, contagemDoRoteiro, instaladoEm, linhaDoChat, numerosDaLinha, situacaoNoCabecalho } from "./painel";

const AGORA = new Date("2026-12-07T15:00:00.000Z");

test("abaDoChat: as quatro abas; o resto cai no roteiro", () => {
  for (const a of ["roteiro", "aparencia", "instalar", "conversas"]) assert.equal(abaDoChat(a), a);
  for (const lixo of [null, undefined, "", "resultados", "ROTEIRO"]) assert.equal(abaDoChat(lixo), "roteiro");
});

test("contagemDoRoteiro conta perguntas e finais que param, e tolera lixo", () => {
  const flow = {
    nodes: [
      { id: "a", type: "pergunta" },
      { id: "b", type: "pergunta" },
      { id: "c", type: "campo" },
      { id: "d", type: "fim", result: "desqualificado" },
      { id: "e", type: "fim", result: "qualificado" },
    ],
  };
  assert.deepEqual(contagemDoRoteiro(flow), { perguntas: 2, finaisDesqualificados: 1 });
  for (const lixo of [null, undefined, "x", {}, { nodes: "x" }, { nodes: [null, 3] }]) {
    assert.deepEqual(contagemDoRoteiro(lixo), { perguntas: 0, finaisDesqualificados: 0 }, JSON.stringify(lixo));
  }
});

test("linhaDoChat: textos da lista", () => {
  assert.equal(linhaDoChat({ situacao: "published", perguntas: 5, finaisDesqualificados: 3 }), "5 perguntas · 3 finais desqualificados");
  assert.equal(linhaDoChat({ situacao: "paused", perguntas: 2, finaisDesqualificados: 1 }), "2 perguntas · 1 final desqualificado");
  assert.equal(linhaDoChat({ situacao: "published", perguntas: 1, finaisDesqualificados: 0 }), "1 pergunta");
  assert.equal(linhaDoChat({ situacao: "published", perguntas: 0, finaisDesqualificados: 0 }), "Sem perguntas");
  assert.equal(linhaDoChat({ situacao: "draft", perguntas: 7, finaisDesqualificados: 2 }), "Rascunho · 7 perguntas");
  assert.equal(linhaDoChat({ situacao: "draft", perguntas: 0, finaisDesqualificados: 0 }), "Rascunho · sem perguntas");
});

test("instaladoEm: primeiro site, e quantos mais", () => {
  assert.equal(instaladoEm([]), "ainda não instalado");
  assert.equal(instaladoEm(["loja-exemplo.com.br"]), "loja-exemplo.com.br");
  assert.equal(instaladoEm(["loja-exemplo.com.br", "www.loja-exemplo.com.br", "b.loja-exemplo.com.br"]), "loja-exemplo.com.br e mais 2");
});

test("numerosDaLinha: sem números, travessão em todas; com números, contagem, taxa e tempo", () => {
  assert.deepEqual(numerosDaLinha(null, AGORA), { conversas: "—", qualificados: "—", passam: "—", ultimaConversa: "—" });
  assert.deepEqual(numerosDaLinha({ conversas: 1212, qualificados: 61, ultimaConversa: "2026-12-07T14:56:00.000Z" }, AGORA), {
    conversas: "1.212",
    qualificados: "61",
    passam: "5%",
    ultimaConversa: "há 4 min",
  });
  assert.deepEqual(numerosDaLinha({ conversas: 0, qualificados: 0, ultimaConversa: null }, AGORA), {
    conversas: "0",
    qualificados: "0",
    passam: "—",
    ultimaConversa: "—",
  });
});

test("situacaoNoCabecalho: rascunho, pausado, no ar com e sem site", () => {
  assert.equal(situacaoNoCabecalho({ situacao: "draft", dominios: ["loja-exemplo.com.br"] }), "Rascunho · ainda não publicado");
  assert.equal(situacaoNoCabecalho({ situacao: "paused", dominios: [] }), "Pausado · o chat não abre nos sites");
  assert.equal(situacaoNoCabecalho({ situacao: "published", dominios: ["loja-exemplo.com.br"] }), "No ar em loja-exemplo.com.br");
  assert.equal(situacaoNoCabecalho({ situacao: "published", dominios: [] }), "No ar · ainda não instalado");
});
