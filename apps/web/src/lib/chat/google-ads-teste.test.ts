import assert from "node:assert/strict";
import { test } from "node:test";

import type { ConversaoDoGoogle, ResultadoDoEnvio } from "@/lib/google/data-manager";

import type { CredencialDoGoogle } from "./google-credencial";
import { testarGoogleAds, TEXTO_DO_TESTE_DO_GOOGLE, type DepsDoTeste } from "./google-ads-teste";

type Conta = { conta: string | null; conversao: string | null };
const CONTA: Conta = { conta: "1234567890", conversao: "987654321" };
const CONVERSA = { eventId: "3f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b", gclid: "Cj0KCQexemplo" };
const AGORA = new Date("2026-12-15T12:00:00.000Z");

type Opcoes = { envio?: ResultadoDoEnvio; credencial?: boolean; conversa?: typeof CONVERSA | null; loja?: CredencialDoGoogle };
function cenario(o: Opcoes = {}) {
  const envios: [ConversaoDoGoogle, boolean][] = [];
  const buscas: [string, string][] = [];
  const tokens: (string | undefined)[] = [];
  const reautorizar: [string, string, string][] = [];
  const deps: DepsDoTeste = {
    temCredencial: () => o.credencial ?? true,
    conversaComClique: async (t, c) => {
      buscas.push([t, c]);
      return o.conversa === undefined ? CONVERSA : o.conversa;
    },
    credencial: async () => o.loja ?? { tipo: "girumo" },
    marcarReautorizar: async (t, c, s) => void reautorizar.push([t, c, s]),
    enviar: async (c, validar, token) => {
      envios.push([c, validar]);
      tokens.push(token);
      return o.envio ?? { ok: true, requestId: "r1" };
    },
    agora: () => AGORA,
  };
  return { deps, envios, buscas, tokens, reautorizar };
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
  assert.equal(rede.resultado, "sem_entrada");
  const longa = await testar(cenario({ envio: { ok: false, status: 400, erro: "a".repeat(500) } }));
  assert.equal(longa.resultado, "recusou");
  assert.equal(longa.texto, `O Google respondeu: ${"a".repeat(300)}`);
});

test("o clique nunca vai no texto, nem quando o Google o repete", async () => {
  const r = await testar(cenario({ envio: { ok: false, status: 400, erro: `clique ${CONVERSA.gclid} inválido` } }));
  assert.ok(!r.texto.includes(CONVERSA.gclid));
});

const LOJA: CredencialDoGoogle = { tipo: "loja", token: "access-loja", loginConta: "0987654321", selo: "v1.lido" };

test("modo loja: testa com o token e a gerente da loja, sem precisar da conta de serviço", async () => {
  const c = cenario({ loja: LOJA, credencial: false });
  assert.equal((await testar(c)).resultado, "ok");
  assert.deepEqual(c.tokens, ["access-loja"]);
  assert.equal(c.envios[0][0].loginConta, "0987654321");
});

test("modo loja: 403 tem texto próprio; 401 marca e pede para conectar de novo", async () => {
  const negado = await testar(cenario({ loja: LOJA, envio: { ok: false, status: 403, erro: "x" } }));
  assert.deepEqual(negado, {
    resultado: "sem_acesso",
    texto: "O Google recusou o acesso. Confira se a conta escolhida é a certa ou conecte de novo.",
  });
  const c = cenario({ loja: LOJA, envio: { ok: false, status: 401, erro: "x" } });
  assert.deepEqual(await testar(c), { resultado: "reautorizar", texto: "O Google pediu para conectar de novo." });
  assert.deepEqual(c.reautorizar, [["loja-a", "api_401", "v1.lido"]]);
});

test("reautorizar e sem entrada: nada sai, sem cair para a conta de serviço", async () => {
  for (const tipo of ["reautorizar", "sem_entrada"] as const) {
    const c = cenario({ loja: { tipo } });
    assert.equal((await testar(c)).resultado, tipo);
    assert.equal(c.envios.length, 0);
  }
});

test("401 e a marcação falhando: ainda reautorizar", async (t) => {
  t.mock.method(console, "warn", () => {});
  const c = cenario({ loja: LOJA, envio: { ok: false, status: 401, erro: "x" } });
  c.deps.marcarReautorizar = async () => {
    throw new Error("banco");
  };
  assert.equal((await testar(c)).resultado, "reautorizar");
});
