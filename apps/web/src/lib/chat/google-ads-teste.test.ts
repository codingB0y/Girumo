import assert from "node:assert/strict";
import { test } from "node:test";

import type { ConversaoDoGoogle, ResultadoDoEnvio } from "@/lib/google/data-manager";

import { testarGoogleAds, TEXTO_DO_TESTE_DO_GOOGLE, type DepsDoTeste } from "./google-ads-teste";

type Conta = { conta: string | null; conversao: string | null };
const CONTA: Conta = { conta: "1234567890", conversao: "987654321" };
const CONVERSA = { eventId: "3f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b", gclid: "Cj0KCQexemplo" };
const AGORA = new Date("2026-12-15T12:00:00.000Z");

function cenario(o: { envio?: ResultadoDoEnvio; credencial?: boolean; conversa?: typeof CONVERSA | null } = {}) {
  const envios: [ConversaoDoGoogle, boolean][] = [];
  const buscas: [string, string][] = [];
  const deps: DepsDoTeste = {
    temCredencial: () => o.credencial ?? true,
    conversaComClique: async (t, c) => {
      buscas.push([t, c]);
      return o.conversa === undefined ? CONVERSA : o.conversa;
    },
    enviar: async (c, validar) => {
      envios.push([c, validar]);
      return o.envio ?? { ok: true, requestId: "r1" };
    },
    agora: () => AGORA,
  };
  return { deps, envios, buscas };
}
const testar = (c: ReturnType<typeof cenario>, ajustes: Conta = CONTA) => testarGoogleAds("loja-a", "chat-1", ajustes, c.deps);

test("ok: manda o evento da conversa mais recente com validateOnly e responde o texto de sucesso", async () => {
  const c = cenario();
  const r = await testar(c);
  assert.deepEqual(r, { resultado: "ok", texto: "Tudo certo. O Google aceitou o teste. Nada foi gravado." });
  assert.deepEqual(c.buscas, [["loja-a", "chat-1"]]);
  assert.deepEqual(c.envios, [[{ ...CONTA, transactionId: CONVERSA.eventId, quando: AGORA, gclid: CONVERSA.gclid }, true]]);
});

test("sem conta, sem credencial, sem conversa: nada sai", async () => {
  const casos: [ReturnType<typeof cenario>, "sem_conta" | "sem_credencial" | "sem_conversa", Conta][] = [
    [cenario(), "sem_conta", { conta: null, conversao: "987654321" }],
    [cenario(), "sem_conta", { conta: "1234567890", conversao: null }],
    [cenario({ credencial: false }), "sem_credencial", CONTA],
    [cenario({ conversa: null }), "sem_conversa", CONTA],
  ];
  for (const [c, esperado, ajustes] of casos) {
    const r = await testar(c, ajustes);
    assert.equal(r.resultado, esperado);
    assert.equal(r.texto, TEXTO_DO_TESTE_DO_GOOGLE[esperado]);
    assert.deepEqual(c.envios, []);
  }
  assert.equal(TEXTO_DO_TESTE_DO_GOOGLE.sem_conta, "Preencha e salve a conta e a ação de conversão antes de testar.");
  assert.equal(TEXTO_DO_TESTE_DO_GOOGLE.sem_credencial, "O envio ao Google Ads ainda não está disponível.");
  assert.equal(
    TEXTO_DO_TESTE_DO_GOOGLE.sem_conversa,
    "Para testar, o Girumo precisa de uma conversa que veio de um anúncio do Google. Assim que a primeira chegar, o teste fica disponível.",
  );
});

test("sem conta e sem credencial não consultam conversas", async () => {
  const c = cenario({ credencial: false });
  await testar(c, { conta: null, conversao: null });
  await testar(c);
  assert.deepEqual(c.buscas, []);
});

test("401 e 403 do Google viram sem_acesso; falta de token vira sem_entrada; o resto é recusou com a mensagem", async () => {
  for (const status of [401, 403]) {
    const r = await testar(cenario({ envio: { ok: false, status, erro: "x" } }));
    assert.equal(r.resultado, "sem_acesso");
    assert.equal(r.texto, "O Google recusou o acesso. Confira se o e-mail acima foi adicionado como usuário na conta e se o ID da conta está certo.");
  }
  const t = await testar(cenario({ envio: { ok: false, status: 0, erro: "sem credencial do Google", semToken: true } }));
  assert.equal(t.resultado, "sem_entrada");
  assert.equal(t.texto, "O Girumo não conseguiu entrar no Google agora. Tente de novo em alguns minutos.");
  const rede = await testar(cenario({ envio: { ok: false, status: 0, erro: "ECONNRESET" } }));
  assert.deepEqual(rede, { resultado: "recusou", texto: "O Google respondeu: ECONNRESET" });
  const longa = await testar(cenario({ envio: { ok: false, status: 400, erro: "a".repeat(500) } }));
  assert.equal(longa.resultado, "recusou");
  assert.equal(longa.texto, `O Google respondeu: ${"a".repeat(300)}`);
});

test("o clique nunca vai no texto, nem quando o Google o repete", async () => {
  const r = await testar(cenario({ envio: { ok: false, status: 400, erro: `clique ${CONVERSA.gclid} inválido` } }));
  assert.ok(!r.texto.includes(CONVERSA.gclid));
});
