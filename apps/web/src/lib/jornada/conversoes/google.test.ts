import assert from "node:assert/strict";
import { test } from "node:test";

import { corpoDaConversao, lerResultado } from "@/lib/google/data-manager";
import { hashesDoCliente, sha256Hex } from "@/lib/meta/dados-do-cliente";
import { chaveDoTelefone } from "@/lib/pages/phone";

import { corpoDoLote, eventoDoGoogle, idsDoLote, lerResultadoDoPedido, type DadosParaGoogle } from "./google";
import { numerosDaChave } from "./telefone";

const EM = new Date("2026-12-24T12:00:00.500Z");
const ALVO = { conta: "1234567890", conversao: "987654321", loginConta: null };
const dados = (m: Partial<DadosParaGoogle> = {}): DadosParaGoogle => ({ chave: "chave-1", em: EM, clique: null, telefones: [], emails: [], valor: null, consentiu: false, ...m });
const evento = (m: Partial<DadosParaGoogle>) => {
  const e = eventoDoGoogle(dados(m));
  assert.ok(e);
  return e;
};

test("contato do chat: o mesmo corpo de hoje, com e sem conta gerente", () => {
  const e = evento({ clique: { gclid: "Cj0exemplo", gbraid: null, wbraid: null } });
  for (const loginConta of [null, "1112223334"]) {
    for (const validateOnly of [true, false]) {
      assert.deepEqual(
        corpoDoLote({ ...ALVO, loginConta }, [e], validateOnly),
        corpoDaConversao({ conta: ALVO.conta, conversao: ALVO.conversao, transactionId: "chave-1", quando: EM, gclid: "Cj0exemplo", loginConta }, validateOnly),
      );
    }
  }
});

test("venda: valor, clique, telefone em E.164 com e sem o nono dígito, e-mail, hash em hexadecimal e a permissão", () => {
  const email = sha256Hex("cliente@loja-exemplo.com.br");
  const e = evento({ clique: { gclid: "g", gbraid: null, wbraid: "w" }, telefones: ["1190000001"], emails: [email, email], valor: 149.899, consentiu: true });
  assert.deepEqual(e, {
    transactionId: "chave-1", eventTimestamp: "2026-12-24T12:00:00.500Z", eventSource: "WEB", adIdentifiers: { gclid: "g", wbraid: "w" },
    userData: { userIdentifiers: [{ emailAddress: email }, { phoneNumber: sha256Hex("+551190000001") }, { phoneNumber: sha256Hex("+5511990000001") }] },
    conversionValue: 149.9, currency: "BRL", consent: { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" },
  });
  assert.equal((corpoDoLote(ALVO, [e], false) as { encoding?: string }).encoding, "HEX");
  // Quem não respondeu não vira "permitiu".
  assert.ok(!("consent" in evento({ telefones: ["1190000001"] })));
  // Cancelada: valor zero vai, e não some.
  assert.equal(evento({ telefones: ["1190000001"], valor: 0 }).conversionValue, 0);
});

test("a chave dá os mesmos números que o telefone inteiro dava, também em celular que parece fixo", () => {
  for (const numero of ["+5511987654321", "+5511912345678"]) {
    const chave = chaveDoTelefone(numero);
    assert.ok(chave);
    assert.deepEqual(numerosDaChave(chave).map(sha256Hex).sort(), hashesDoCliente({
      nome: null, pessoaFisica: false, emails: [], telefones: [numero], nascimento: null, sexo: null, cidade: null, uf: null, cep: null, pais: null,
    }, null).ph?.sort());
  }
});

test("até 10 identificadores; sem nenhum, não há evento", () => {
  const e = evento({ telefones: Array.from({ length: 9 }, (_, i) => `119000000${i}0`.slice(0, 10)), emails: ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k"].map(sha256Hex) });
  assert.equal(e.userData?.userIdentifiers.length, 10);
  assert.equal(eventoDoGoogle(dados({ telefones: ["123"], clique: { gclid: null, gbraid: null, wbraid: null } })), null);
});

test("tudo o que a mensagem de erro poderia repetir sai dela", () => {
  const e = evento({ clique: { gclid: "g1", gbraid: null, wbraid: null }, telefones: ["1190000001"], emails: ["hash-do-email"] });
  const ids = idsDoLote({ ...ALVO, loginConta: "1112223334" }, [e]);
  for (const v of ["1234567890", "987654321", "1112223334", "chave-1", "g1", "hash-do-email", sha256Hex("+5511990000001")]) assert.ok(ids.includes(v), v);
});

test("o resultado do pedido: por índice, inteiro, em processamento e corpo torto", () => {
  const com = (requestStatus: string, errorCounts?: unknown) => lerResultadoDoPedido({ requestStatusPerDestination: [{ requestStatus, errorInfo: { errorCounts } }] });
  assert.deepEqual(com("SUCCESS"), { pronto: true, recusados: new Map(), todos: null });
  assert.deepEqual(com("PROCESSING"), { pronto: false });
  assert.deepEqual(com("PARTIAL_SUCCESS", [{ reason: "PROCESSING_ERROR_REASON_EVENT_TOO_OLD", recordIndices: ["0", 3] }]), {
    pronto: true, recusados: new Map([[0, "EVENT_TOO_OLD"], [3, "EVENT_TOO_OLD"]]), todos: null,
  });
  assert.deepEqual(com("FAILED", [{ reason: "texto com +5511900000001" }]), { pronto: true, recusados: new Map(), todos: "SEM_MOTIVO" });
  for (const torto of [null, {}, "x", { requestStatusPerDestination: [] }]) assert.deepEqual(lerResultadoDoPedido(torto), { pronto: false });
});

test("a pergunta do resultado: GET no endereço certo, com o token de quem mandou", async () => {
  const pedidos: { url: string; init: RequestInit }[] = [];
  const fetchFalso = (async (url: string, init: RequestInit) => {
    pedidos.push({ url, init });
    return Response.json({ requestStatusPerDestination: [] });
  }) as unknown as typeof fetch;
  const r = await lerResultado("req/1", { fetch: fetchFalso, token: async () => "tk" });
  assert.equal(r.ok, true);
  assert.equal(pedidos[0].url, "https://datamanager.googleapis.com/v1/requestStatus:retrieve?requestId=req%2F1");
  assert.equal(pedidos[0].init.method, "GET");
  assert.equal(new Headers(pedidos[0].init.headers).get("authorization"), "Bearer tk");
});
