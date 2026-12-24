import assert from "node:assert/strict";
import { test } from "node:test";

import type { Conversoes } from "./config";
import { testarConversoes, type DepsDoTeste } from "./testar";

/** O teste de conexão: nada conta de verdade. Dados inventados. */

const CAMPANHA = "55555555-5555-4555-8555-555555555555";
const escolha: Conversoes = {
  yampi_ja_avisa: { meta: false, google: false }, meta_campaign_id: CAMPANHA, google: { account_id: "1000000001", contato_bom: "11", venda: "22" },
};
const campanha = (test_code?: string) => ({ id: CAMPANHA, name: "Campanha", metadata: { settings: { integracoes: { meta: { pixel_id: "123456789", capi_token: "token-de-exemplo", test_code } } } } });

type Mundo = { meta: Parameters<DepsDoTeste["meta"]>[0][]; google: { corpo: { validateOnly?: unknown; events: unknown[] }; token: string }[] };
function mundo(muda: Partial<DepsDoTeste> = {}, codigoDaCampanha?: string): Mundo & { deps: DepsDoTeste } {
  const m: Mundo = { meta: [], google: [] };
  const deps: DepsDoTeste = {
    agora: () => new Date("2026-12-24T12:00:00Z"),
    conferir: async () => null,
    campanhas: async () => [campanha(codigoDaCampanha)],
    token: async () => ({ ok: true, token: "token-da-loja", conexao: { loginCustomerId: "9000000000" } }) as Awaited<ReturnType<DepsDoTeste["token"]>>,
    meta: async (a) => { m.meta.push(a); return { ok: true }; },
    google: async (corpo, _ids, token) => { m.google.push({ corpo: corpo as Mundo["google"][number]["corpo"], token }); return { ok: true, requestId: null }; },
    ...muda,
  };
  return { ...m, deps };
}

test("sem código de teste a Meta nunca é chamada", async () => {
  for (const codigo of [undefined, "", "ABC123"]) {
    const m = mundo({}, codigo);
    const r = await testarConversoes("loja", { conversoes: escolha }, m.deps);
    assert.ok("meta" in r);
    assert.deepEqual([r.meta.ok, r.meta.frase], [false, "Cole o código TEST… do Gerenciador de Eventos."]);
    assert.equal(m.meta.length, 0, String(codigo));
  }
});

test("com código, um evento de mentira vai só a Eventos de teste; o digitado vence o da campanha", async () => {
  const m = mundo({}, "TEST111");
  await testarConversoes("loja", { conversoes: escolha }, m.deps);
  await testarConversoes("loja", { conversoes: escolha, codigoDeTeste: "TEST222" }, m.deps);
  assert.deepEqual(m.meta.map((a) => a.payload.test_event_code), ["TEST111", "TEST222"]);
  const [evento] = m.meta[0].payload.data;
  assert.deepEqual([evento.event_name, evento.action_source, evento.event_id.startsWith("girumo-teste-"), Object.keys(evento.user_data)], ["ContatoBom", "other", true, ["em"]]);
});

test("sem pixel, a Meta não recebe nada", async () => {
  const m = mundo({ campanhas: async () => [] });
  const r = await testarConversoes("loja", { conversoes: escolha, codigoDeTeste: "TEST1" }, m.deps);
  assert.ok("meta" in r);
  assert.deepEqual([r.meta.ok, m.meta.length], [false, 0]);
  assert.match(r.meta.frase, /não tem pixel com código de acesso/);
});

test("o Google vai sempre em validateOnly, um pedido por ação, com o token da loja", async () => {
  const m = mundo();
  const r = await testarConversoes("loja", { conversoes: escolha }, m.deps);
  assert.ok("google" in r);
  assert.equal(r.google.ok, true);
  assert.deepEqual(m.google.map((g) => [g.corpo.validateOnly, g.token, g.corpo.events.length]), [[true, "token-da-loja", 1], [true, "token-da-loja", 1]]);
  assert.match(JSON.stringify(m.google[0].corpo), /9000000000/);
  assert.doesNotMatch(JSON.stringify(m.google), /teste@example\.com/);
});

test("sem Google escolhido não há o que testar; recusa do Google sai só com o código", async () => {
  for (const google of [null, { account_id: "1000000001", contato_bom: null, venda: null }]) {
    const m = mundo();
    const r = await testarConversoes("loja", { conversoes: { ...escolha, google } }, m.deps);
    assert.ok("google" in r);
    assert.deepEqual([r.google, m.google.length], [{ ok: true, frase: "Nada a testar no Google." }, 0]);
  }
  const m = mundo({ google: async () => ({ ok: false, status: 400, erro: "texto do Google", razao: "DESTINATION_NOT_ACTIVE" }) });
  const r = await testarConversoes("loja", { conversoes: escolha }, m.deps);
  assert.ok("google" in r);
  assert.deepEqual(r.google, { ok: false, frase: "O Google recusou o teste (DESTINATION_NOT_ACTIVE)." });
});

test("escolha que não é da loja: recusa, e nada sai", async () => {
  const m = mundo({ conferir: async () => "Essa conta não é a que a loja conectou no Google Ads." }, "TEST1");
  assert.deepEqual(await testarConversoes("loja", { conversoes: escolha }, m.deps), { recusa: "Essa conta não é a que a loja conectou no Google Ads." });
  assert.deepEqual([m.meta.length, m.google.length], [0, 0]);
});

test("dois pixels e nenhuma campanha escolhida: pede a escolha", async () => {
  const outra = { ...campanha("TEST1"), id: "66666666-6666-4666-8666-666666666666", metadata: { settings: { integracoes: { meta: { pixel_id: "987654321", capi_token: "outro-token" } } } } };
  const m = mundo({ campanhas: async () => [campanha("TEST1"), outra] });
  const r = await testarConversoes("loja", { conversoes: { ...escolha, meta_campaign_id: null }, codigoDeTeste: "TEST1" }, m.deps);
  assert.ok("meta" in r);
  assert.deepEqual([r.meta, m.meta.length], [{ ok: false, frase: "Escolha a campanha do pixel." }, 0]);
});

test("Google sem conexão: manda conectar no Chat do site", async () => {
  const m = mundo({ token: async () => ({ ok: false, motivo: "sem_conexao" }) as Awaited<ReturnType<DepsDoTeste["token"]>> });
  const r = await testarConversoes("loja", { conversoes: escolha }, m.deps);
  assert.ok("google" in r);
  assert.equal(r.google.frase, "O Google Ads não está conectado. Conecte em Chat do site e tente de novo.");
});
