import assert from "node:assert/strict";
import { test } from "node:test";

import { conta, CONTA, mensagem } from "@/test/aviso-whatsapp";

import { lerAviso, lerEnvelope } from "./ler-aviso";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const EM = "2026-12-24T12:00:00Z";
const ler = (corpo: unknown) => lerAviso(corpo, LOJA);

test("mensagem que chega: código, telefone, hora e anúncio, e o texto fica para trás", () => {
  const frase = "oi vi o vestido no anuncio (CAT·7K3F2)";
  const a = ler(mensagem("message.received", frase, EM, {
    metadata: { referral: { source_type: "ad", source_id: "120000000000000001", ctwa_clid: "ARexemplo_1-2" } },
  }));
  assert.deepEqual(a, {
    tenantId: LOJA, direcao: "chegou", contato: "cccccccccccccccccccccc01", telefone: "+5511900000001", em: new Date(EM), codigos: ["7K3F2"],
    anuncio: { adId: "120000000000000001", clique: "ARexemplo_1-2" },
  });
  assert.doesNotMatch(JSON.stringify(a), /vestido|Cliente/);
});

test("resposta da loja: a outra ponta é a conversa, e código citado não vale", () => {
  const a = ler(mensagem("message.sent", "seu código é 7K3F2", EM));
  assert.equal(a?.direcao, "saiu");
  assert.equal(a?.telefone, "+5511900000001");
  assert.deepEqual(a?.codigos, []);
});

test("quem usa nome de usuário chega sem telefone", () => {
  const a = ler(mensagem("message.received", "oi", EM, {
    remetente: { id: "BR.1000000001", phoneNumber: null }, conversa: { participantId: "BR.1000000001", platformConversationId: "BR.1000000001" },
  }));
  assert.equal(a?.telefone, null);
  assert.equal(a?.contato, "cccccccccccccccccccccc01");
});

test("áudio e foto sem texto contam, sem código", () => {
  const a = ler(mensagem("message.received", null, EM, { mensagem: { attachments: [{ type: "audio", url: "https://exemplo.test/a" }] } }));
  assert.deepEqual([a?.direcao, a?.codigos], ["chegou", []]);
});

test("anúncio: referência que não é de anúncio não vira anúncio; o da Zernio completa", () => {
  const com = (metadata: object) => ler(mensagem("message.received", "oi", EM, { metadata }))?.anuncio;
  assert.equal(com({ referral: { source_type: "post", source_id: "1" } }), null);
  assert.deepEqual(com({ referral: { source_type: "post", source_id: "1", ctwa_clid: "c1" } }), { adId: null, clique: "c1" });
  assert.deepEqual(com({ ad: { adId: "120000000000000009" } }), { adId: "120000000000000009", clique: null });
  assert.equal(com({ referral: null }), null);
});

test("grupo, lista, status, canal, outra plataforma, amostra e aviso torto: nada", () => {
  for (const ponta of ["120363000000000001@g.us", "120363000000000001", "5511900000001-1600000000", "123@broadcast", "status@broadcast", "1@newsletter"]) {
    assert.equal(ler(mensagem("message.received", "oi", EM, { conversa: { participantId: ponta } })), null, ponta);
    assert.equal(ler(mensagem("message.sent", "oi", EM, { conversa: { platformConversationId: ponta } })), null, ponta);
  }
  assert.equal(ler(mensagem("message.received", "oi", EM, { mensagem: { platform: "instagram" } })), null);
  assert.equal(ler(mensagem("message.received", "oi", EM, { raiz: { test: true } })), null);
  assert.equal(ler(mensagem("message.received", "oi", "ontem")), null);
  assert.equal(ler(mensagem("message.received", "oi", EM, { conversa: { id: undefined }, mensagem: { conversationId: 7 } })), null);
  for (const torto of [null, undefined, 7, "texto", [], {}, { event: "message.received" }, { event: "message.received", message: "x", conversation: [] }]) {
    assert.equal(ler(torto), null);
    assert.equal(lerEnvelope(torto), null);
  }
});

test("texto de 60 mil letras: o código do fim é lido, e rápido", () => {
  const antes = Date.now();
  const a = ler(mensagem("message.received", `${"a b ".repeat(15_000)}(7K3F2)`, EM, { raiz: { truncated: true } }));
  assert.deepEqual(a?.codigos, ["7K3F2"]);
  assert.ok(Date.now() - antes < 500);
});

test("envelope: de quem é, sem olhar a mensagem", () => {
  assert.deepEqual(lerEnvelope(mensagem("message.sent", "oi", EM)), { tipo: "mensagem", conta: CONTA, em: null });
  assert.deepEqual(lerEnvelope(conta("account.disconnected", EM)), { tipo: "caiu", conta: CONTA, em: new Date(EM) });
  assert.deepEqual(lerEnvelope(conta("account.connected", EM)), { tipo: "voltou", conta: CONTA, em: new Date(EM) });
  assert.equal(lerEnvelope(conta("account.disconnected", EM, { disconnectionType: "intentional" })), null);
  assert.equal(lerEnvelope(conta("account.disconnected", EM, { platform: "instagram" })), null);
  assert.equal(lerEnvelope(mensagem("message.received", "oi", EM, { mensagem: { platform: "instagram" } })), null);
});
