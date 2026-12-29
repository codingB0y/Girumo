import assert from "node:assert/strict";
import test from "node:test";

import { conferir, foraDoEsperado, formatarRelatorio, OPCOES } from "./check-auth-config.ts";

const SEGREDO = "nao-pode-sair-no-log";
const AMBIENTE = { SUPABASE_ACCESS_TOKEN: `token-${SEGREDO}`, ADVISOR_PROJECT_REFS: "dev=refdev,prod=refprod" };
const SEM_ESPERA = [0, 0, 0];

/** O que a API responde com tudo certo, com os segredos que vêm junto. */
const certa = (mudancas: Record<string, unknown> = {}): Record<string, unknown> => ({
  security_manual_linking_enabled: false,
  external_phone_enabled: false,
  external_anonymous_users_enabled: false,
  security_update_password_require_current_password: true,
  security_update_password_require_reauthentication: true,
  mailer_autoconfirm: false,
  mailer_secure_email_change_enabled: true,
  external_google_secret: SEGREDO,
  smtp_pass: SEGREDO,
  ...mudancas,
});

/** Troca a rede e junta tudo o que o script escreveria no log. */
function ambiente(t: test.TestContext, respostas: Array<[number, string]>) {
  const escrito: string[] = [];
  for (const saida of ["log", "warn", "error"] as const) {
    t.mock.method(console, saida, (...partes: unknown[]) => void escrito.push(partes.join(" ")));
  }
  const rede = t.mock.method(globalThis, "fetch", async (_url: string, _opcoes: RequestInit) => {
    const [status, corpo] = respostas.shift() ?? [599, "tentou mais vezes do que devia"];
    return new Response(corpo, { status });
  });
  return { rede, log: () => escrito.join("\n") };
}

test("tudo como o código espera: passa, e só olha produção", async (t) => {
  const { rede, log } = ambiente(t, [[200, JSON.stringify(certa())]]);
  assert.equal(await conferir(AMBIENTE, SEM_ESPERA), 0);
  assert.match(log(), /as 7 opções estão como o código espera/);
  assert.deepEqual(rede.mock.calls.map((c) => c.arguments[0]), ["https://api.supabase.com/v1/projects/refprod/config/auth"]);
  assert.equal((rede.mock.calls[0].arguments[1]?.headers as Record<string, string>).Authorization, `Bearer ${AMBIENTE.SUPABASE_ACCESS_TOKEN}`);
});

test("cada opção virada reprova, e o log diz qual, como devia estar e por quê", async (t) => {
  for (const opcao of OPCOES) {
    await t.test(opcao.campo, async (t) => {
      const { log } = ambiente(t, [[200, JSON.stringify(certa({ [opcao.campo]: !certa()[opcao.campo] }))]]);
      assert.equal(await conferir(AMBIENTE, SEM_ESPERA), 1);
      const [devia, esta] = opcao.ligada ? ["ligada", "desligada"] : ["desligada", "ligada"];
      assert.ok(log().includes(`x ${opcao.painel} [${opcao.campo}]: devia estar ${devia}, e está ${esta}`), log());
      assert.ok(log().includes(opcao.porque));
      assert.match(log(), /: 1 opção/);
    });
  }
});

test("o relatório fala como a tela, e não como a API", () => {
  assert.match(formatarRelatorio(certa({ mailer_autoconfirm: true })), /x Confirm email \[mailer_autoconfirm\]: devia estar ligada, e está desligada\n/);
});

test("a opção que a API deixou de mandar reprova, em vez de passar calada", () => {
  const config = certa({ security_manual_linking_enabled: undefined });
  assert.deepEqual(foraDoEsperado(config).map((o) => o.campo), ["security_manual_linking_enabled"]);
  assert.match(formatarRelatorio(config), /devia estar desligada, e a API não disse/);
});

test("nenhum caminho escreve o que veio da API nem a chave", async (t) => {
  const tortos: Array<[string, Array<[number, string]>, number | RegExp]> = [
    ["certa", [[200, JSON.stringify(certa())]], 0],
    ["errada", [[200, JSON.stringify(certa({ external_phone_enabled: SEGREDO }))]], 1],
    ["não é JSON", [[200, SEGREDO]], /não é a configuração/],
    ["JSON que não é objeto", [[200, JSON.stringify(SEGREDO)]], /não é a configuração/],
    ["sem permissão", [[403, SEGREDO]], /respondeu 403\. O SUPABASE_ACCESS_TOKEN pode ler/],
    ["fora do ar até o fim", Array.from({ length: 4 }, () => [502, SEGREDO] as [number, string]), /respondeu 502\.$/],
  ];
  for (const [nome, respostas, fim] of tortos) {
    await t.test(nome, async (t) => {
      const { log } = ambiente(t, respostas);
      let mensagem = "";
      const codigo = await conferir(AMBIENTE, SEM_ESPERA).catch((erro: Error) => {
        mensagem = erro.message;
        return null;
      });
      if (typeof fim === "number") assert.equal(codigo, fim);
      else assert.match(mensagem, fim);
      assert.ok(!`${log()}${mensagem}`.includes(SEGREDO), `${log()}${mensagem}`);
      assert.equal(respostas.length, 0, "sobrou resposta: tentou menos vezes do que devia");
    });
  }
});

test("502 uma vez tenta de novo", async (t) => {
  const { rede } = ambiente(t, [[502, ""], [200, JSON.stringify(certa())]]);
  assert.equal(await conferir(AMBIENTE, SEM_ESPERA), 0);
  assert.equal(rede.mock.callCount(), 2);
});

test("sem credencial avisa e passa; com ela e sem o rótulo prod, reprova", async (t) => {
  const { rede, log } = ambiente(t, []);
  assert.equal(await conferir({ ADVISOR_PROJECT_REFS: AMBIENTE.ADVISOR_PROJECT_REFS }), 0);
  assert.equal(await conferir({ SUPABASE_ACCESS_TOKEN: "x" }), 0);
  assert.match(log(), /pulada/);
  await assert.rejects(conferir({ ...AMBIENTE, ADVISOR_PROJECT_REFS: "dev=refdev" }), /não tem o rótulo prod/);
  assert.equal(rede.mock.callCount(), 0);
});
