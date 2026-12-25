import assert from "node:assert/strict";
import { test } from "node:test";

import { apontarResposta, respostasAnteriores } from "./respostas";
import type { Conteudo } from "./tipos";

const conteudo: Conteudo = {
  perguntas: [
    { opcoes: [{ rotulo: "Começando" }, { rotulo: "Tenho loja", chave: "loja" }] },
    { opcoes: [{ rotulo: "Errar" }] },
    { opcoes: [{ rotulo: "Depois" }] },
  ],
};
const CAMPO = "perguntas.1.opcoes.0.so_para";

test("só as respostas das perguntas anteriores, com o número de cada uma", () => {
  assert.deepEqual(respostasAnteriores(conteudo, CAMPO).map((r) => r.nome), ["Pergunta 1: Começando", "Pergunta 1: Tenho loja"]);
});

test("escolher cria a chave da resposta apontada, uma vez, e vazio limpa", () => {
  const c = apontarResposta(conteudo, CAMPO, "perguntas.0.opcoes.0", () => "nova");
  const [p1, p2] = c.perguntas as { opcoes: Record<string, string>[] }[];
  assert.equal(p1.opcoes[0].chave, "nova");
  assert.equal(p2.opcoes[0].so_para, "nova");
  const d = apontarResposta(c, CAMPO, "perguntas.0.opcoes.1", () => "outra");
  assert.equal((d.perguntas as { opcoes: Record<string, string>[] }[])[1].opcoes[0].so_para, "loja");
  assert.equal((apontarResposta(d, CAMPO, "").perguntas as { opcoes: Record<string, string>[] }[])[1].opcoes[0].so_para, "");
  // Uma resposta que vem depois não é alvo.
  assert.equal(apontarResposta(conteudo, CAMPO, "perguntas.2.opcoes.0"), conteudo);
});

test("campo de um item fora das perguntas aponta para qualquer resposta", () => {
  for (const campo of ["indicados.0.so_para", "res_porque.2.so_para", "fecho_frases.0.so_para", "loja_antes"]) {
    assert.equal(respostasAnteriores(conteudo, campo).length, 4, campo);
  }
  const c = apontarResposta({ ...conteudo, indicados: [{}] }, "indicados.0.so_para", "perguntas.2.opcoes.0", () => "fim");
  assert.equal((c.indicados as { so_para: string }[])[0].so_para, "fim");
  assert.equal((c.perguntas as { opcoes: Record<string, string>[] }[])[2].opcoes[0].chave, "fim");
  // Campo solto da página, fora de qualquer lista.
  assert.equal(apontarResposta(conteudo, "loja_antes", "perguntas.0.opcoes.1").loja_antes, "loja");
});
