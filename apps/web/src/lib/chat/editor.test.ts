// apps/web/src/lib/chat/editor.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import { MODELOS } from "@/lib/chat/modelos";
import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";
import type { ChatDoPainel } from "@/lib/chat/painel";

import { abaDoCampo, aplicarSalvo, edicaoDe, estaSujo, FALHA_AO_SALVAR, mudancaDe, resultadoDoSalvar } from "./editor";

const SALVO: ChatDoPainel = {
  id: "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a",
  publicId: "gw_abcdefgh12345678",
  nome: "Chat da Loja Exemplo",
  situacao: "published",
  versaoPublicada: 1,
  rev: 4,
  rascunho: JSON.parse(JSON.stringify(MODELOS[1].roteiro)),
  aparencia: APARENCIA_PADRAO,
  ajustes: AJUSTES_PADRAO,
  dominios: ["loja-exemplo.com.br"],
  campaignId: null,
  criadoEm: "2026-12-01T12:00:00.000Z",
  atualizadoEm: "2026-12-01T12:00:00.000Z",
};

test("edicaoDe copia fundo: mexer na edição não mexe no salvo", () => {
  const e = edicaoDe(SALVO);
  e.dominios.push("www.loja-exemplo.com.br");
  e.rascunho.nodes[0].id = "trocado";
  assert.deepEqual(SALVO.dominios, ["loja-exemplo.com.br"]);
  assert.notEqual(SALVO.rascunho.nodes[0].id, "trocado");
});

test("mudancaDe manda só o que mudou; sem mudança, vazio e não sujo", () => {
  const e = edicaoDe(SALVO);
  assert.deepEqual(mudancaDe(SALVO, e), {});
  assert.equal(estaSujo(SALVO, e), false);
  e.nome = "Outro nome";
  e.campaignId = "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c";
  assert.deepEqual(mudancaDe(SALVO, e), { nome: "Outro nome", campaignId: "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c" });
  assert.equal(estaSujo(SALVO, e), true);
});

test("aplicarSalvo: o enviado vira o salvo com o rev novo; pausado vira situação", () => {
  const novo = aplicarSalvo(SALVO, { nome: "Outro nome" }, 5, "2026-12-07T12:00:00.000Z");
  assert.equal(novo.nome, "Outro nome");
  assert.equal(novo.rev, 5);
  assert.equal(novo.atualizadoEm, "2026-12-07T12:00:00.000Z");
  assert.equal(novo.situacao, "published");
  const pausado = aplicarSalvo(SALVO, { pausado: true }, 5, "2026-12-07T12:00:00.000Z");
  assert.equal(pausado.situacao, "paused");
  assert.equal("pausado" in pausado, false);
  assert.equal(aplicarSalvo(pausado, { pausado: false }, 6, "2026-12-07T12:00:00.000Z").situacao, "published");
});

test("resultadoDoSalvar: ok, rev, campo e o resto", () => {
  assert.deepEqual(resultadoDoSalvar(200, { rev: 5 }), { tipo: "ok", rev: 5 });
  assert.deepEqual(resultadoDoSalvar(409, { error: "Outra pessoa salvou antes.", code: "rev" }), { tipo: "rev", mensagem: "Outra pessoa salvou antes." });
  assert.deepEqual(resultadoDoSalvar(400, { error: "Endereço inválido.", campo: "dominios.1" }), {
    tipo: "campo",
    campo: "dominios.1",
    mensagem: "Endereço inválido.",
  });
  assert.deepEqual(resultadoDoSalvar(409, { error: "Publique o chat antes de pausar.", code: "nunca_publicado" }), {
    tipo: "erro",
    mensagem: "Publique o chat antes de pausar.",
  });
  assert.deepEqual(resultadoDoSalvar(500, null), { tipo: "erro", mensagem: FALHA_AO_SALVAR });
  assert.deepEqual(resultadoDoSalvar(200, { rev: "5" }), { tipo: "erro", mensagem: FALHA_AO_SALVAR });
});

test("abaDoCampo: cada caminho na aba que o mostra", () => {
  assert.equal(abaDoCampo("rascunho.nodes.2.text"), "roteiro");
  assert.equal(abaDoCampo("nome"), "roteiro");
  assert.equal(abaDoCampo("aparencia.cores.topo"), "aparencia");
  assert.equal(abaDoCampo("ajustes.destino.trackedLinkId"), "instalar");
  assert.equal(abaDoCampo("dominios.0"), "instalar");
  assert.equal(abaDoCampo("campaignId"), "instalar");
  assert.equal(abaDoCampo("corpo"), null);
});
