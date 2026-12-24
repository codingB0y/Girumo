import assert from "node:assert/strict";
import { test } from "node:test";

import { envioAoSair, gravacaoPerdida, resultadoDesconhecido, type EstadoAoSair } from "@/lib/modelos/salvar";
import { modeloDeTeste } from "@/lib/modelos/teste/modelo-de-teste";

const enviado = { conteudo: { titulo: "Meu", apoio: "Texto" }, escondidas: ["beneficios"] };
const pagina = { rev: 2, rascunho: { apoio: "Texto", titulo: "Meu" }, escondidas: ["beneficios"] };

test("resultado desconhecido: sem resposta, 5xx e 2xx sem rev; o resto é resposta do servidor", () => {
  assert.equal(resultadoDesconhecido(null, false), true);
  assert.equal(resultadoDesconhecido(502, false), true);
  assert.equal(resultadoDesconhecido(200, false), true);
  assert.equal(resultadoDesconhecido(200, true), false);
  assert.equal(resultadoDesconhecido(400, false), false);
  assert.equal(resultadoDesconhecido(409, false), false);
});

test("gravação perdida: rev seguinte e o mesmo conteúdo, em qualquer ordem de chaves", () => {
  assert.equal(gravacaoPerdida(modeloDeTeste, [enviado], 1, pagina), enviado);
});

test("gravação perdida: compara depois do esquema, como o servidor grava", () => {
  const comQuebra = { conteudo: { titulo: "Meu\ntexto", sobra: "x" }, escondidas: ["chamada", "beneficios"] };
  const gravada = { rev: 5, rascunho: { titulo: "Meu texto" }, escondidas: ["beneficios"] };
  assert.equal(gravacaoPerdida(modeloDeTeste, [comQuebra], 4, gravada), comQuebra);
});

test("gravação perdida: acha a tentativa certa entre várias", () => {
  const outra = { conteudo: { titulo: "Depois" }, escondidas: [] };
  assert.equal(gravacaoPerdida(modeloDeTeste, [enviado, outra], 1, pagina), enviado);
});

test("conflito de verdade: rev, conteúdo ou partes escondidas diferentes; nada perdido", () => {
  assert.equal(gravacaoPerdida(modeloDeTeste, [enviado], 1, { ...pagina, rev: 3 }), null);
  assert.equal(gravacaoPerdida(modeloDeTeste, [enviado], 1, { ...pagina, rascunho: { titulo: "Outro" } }), null);
  assert.equal(gravacaoPerdida(modeloDeTeste, [enviado], 1, { ...pagina, escondidas: [] }), null);
  assert.equal(gravacaoPerdida(modeloDeTeste, [], 1, pagina), null);
});

const sujo: EstadoAoSair = {
  modelo: modeloDeTeste, atual: enviado, salvo: null, situacao: "pendente", emVoo: false, descartado: false, rev: 3,
};

test("ao sair: manda o que falta, com keepalive só em corpo pequeno", () => {
  const e = envioAoSair(sujo);
  assert.deepEqual(JSON.parse(e!.corpo), { rev: 3, rascunho: enviado.conteudo, escondidas: enviado.escondidas });
  assert.equal(e!.keepalive, true);
  const grande = { conteudo: { blocos: [1, 2].map(() => ({ tipo: "paragrafo" as const, texto: "á".repeat(5000) })), titulo: "x" }, escondidas: [] };
  assert.equal(envioAoSair({ ...sujo, atual: grande })!.keepalive, true);
  const enorme = { conteudo: { blocos: Array.from({ length: 7 }, () => ({ tipo: "paragrafo" as const, texto: "á".repeat(5000) })) }, escondidas: [] };
  assert.equal(envioAoSair({ ...sujo, atual: enorme })!.keepalive, false);
});

test("ao sair: nada a mandar quando salvo, inválido, em conflito, em voo ou descartado", () => {
  assert.equal(envioAoSair({ ...sujo, salvo: enviado }), null);
  assert.equal(envioAoSair({ ...sujo, atual: null }), null);
  assert.equal(envioAoSair({ ...sujo, atual: { conteudo: { titulo: "x".repeat(81) }, escondidas: [] } }), null);
  assert.equal(envioAoSair({ ...sujo, situacao: "conflito" }), null);
  assert.equal(envioAoSair({ ...sujo, emVoo: true }), null);
  assert.equal(envioAoSair({ ...sujo, descartado: true }), null);
});
