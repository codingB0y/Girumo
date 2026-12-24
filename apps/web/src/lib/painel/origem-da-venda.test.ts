import test from "node:test";
import assert from "node:assert/strict";

import { frasesDasAcoes, mancheteDaVisita, podeContarComoConheceu, textoDeAntes } from "./origem-da-venda";

const visita = { tipo: "organico", canal: "Instagram", anuncio: null } as const;

test("a manchete diz de onde veio: grupo, anúncio, canal ou direto", () => {
  assert.equal(mancheteDaVisita({ ...visita, tipo: "pago", anuncio: "Vestidos" }), "Veio do anúncio “Vestidos”");
  assert.equal(mancheteDaVisita({ ...visita, tipo: "grupo", canal: "WhatsApp" }), "Veio de um grupo do WhatsApp");
  assert.equal(mancheteDaVisita(visita), "Veio de Instagram");
  assert.equal(mancheteDaVisita({ ...visita, tipo: "direto", canal: "Direto" }), "Veio direto");
});

test("as ações viram frases, sem repetir e sem inventar as desconhecidas", () => {
  assert.deepEqual(frasesDasAcoes(["sacola", "frete", "checkout", "video", "whatsapp", "sacola", "xyz"]), [
    "Pôs na sacola",
    "Calculou o frete",
    "Foi ao pagamento",
    "Assistiu ao vídeo",
    "Tocou no WhatsApp",
  ]);
  assert.equal(frasesDasAcoes(["produto", "chat", "form", "grupo"]).length, 4);
});

test("a visita anterior conta os dias no calendário de Brasília", () => {
  const agora = new Date("2026-12-24T15:00:00Z");
  const antes = { canal: "Google", tipo: "organico" } as const;
  assert.equal(textoDeAntes({ ...antes, quando: "2026-12-21T12:00:00Z" }, agora), "Já tinha passado por Google há 3 dias");
  // 02:00Z do dia 24 ainda é dia 23 em Brasília.
  assert.equal(textoDeAntes({ ...antes, quando: "2026-12-24T02:00:00Z" }, agora), "Já tinha passado por Google há 1 dia");
  assert.equal(textoDeAntes({ ...antes, quando: "2026-12-24T12:00:00Z" }, agora), "Já tinha passado por Google hoje");
  assert.equal(
    textoDeAntes({ quando: "2026-12-22T12:00:00Z", canal: "WhatsApp", tipo: "grupo" }, agora),
    "Já tinha passado por um grupo do WhatsApp há 2 dias",
  );
  assert.equal(
    textoDeAntes({ quando: "2026-12-22T12:00:00Z", canal: "Direto", tipo: "direto" }, agora),
    "Já tinha entrado direto há 2 dias",
  );
});

test("'Como conheceu a loja?' só sem rastro, ou quando o rastro é o que a cliente contou", () => {
  assert.equal(podeContarComoConheceu({ texto: null, declarada: null }), true);
  assert.equal(podeContarComoConheceu({ texto: "Contada pela cliente: Instagram", declarada: "instagram" }), true);
  assert.equal(podeContarComoConheceu({ texto: "Veio de Google", declarada: "instagram" }), false);
  assert.equal(podeContarComoConheceu({ texto: "Veio de Google", declarada: null }), false);
});
