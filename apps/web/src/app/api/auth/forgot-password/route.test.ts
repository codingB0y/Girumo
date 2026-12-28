import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";

/** A rota de verdade contra um Supabase falso em 127.0.0.1 e um Resend de mentira (molde de `lib/email/send.test.ts`). */

const LOJA = "11111111-1111-4111-8111-111111111111";
const PESSOA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CODIGO = "c0d1g0d0l1nk";

const depois: (() => Promise<void>)[] = [];
const banco: { metodo: string; url: URL; corpo: Record<string, unknown> | undefined }[] = [];
const emails: { to: string; subject: string; html: string }[] = [];
const logs: string[] = [];
let temConta = true;
let falhaDoAuth = false;
let loja: string | null = LOJA;
let resendRecusa = false;
let chamar: (req: Request) => Promise<Response>;

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const corpo = bruto ? (JSON.parse(bruto) as Record<string, unknown>) : undefined;
    banco.push({ metodo: req.method ?? "", url, corpo });
    const responde = (status: number, dados?: unknown) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json");
      res.end(dados === undefined ? "" : JSON.stringify(dados));
    };
    if (url.pathname === "/auth/v1/admin/generate_link") {
      if (falhaDoAuth) return responde(500, { code: 500, error_code: "unexpected_failure", msg: `falhou para ${corpo?.email}` });
      if (!temConta) return responde(404, { code: 404, error_code: "user_not_found", msg: "User with this email not found" });
      return responde(200, { id: PESSOA, email: corpo?.email, hashed_token: CODIGO, action_link: "https://nao-usar.test", verification_type: "recovery" });
    }
    if (url.pathname === "/rest/v1/memberships") return responde(200, loja ? [{ tenant_id: loja }] : []);
    if (url.pathname === "/rest/v1/logs") return responde(201);
    responde(500, { message: "inesperado" });
  });
});

const fetchOriginal = globalThis.fetch;
const consoleOriginal = { error: console.error, warn: console.warn };

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-do-falso";
  process.env.RESEND_API_KEY = "re_chave_falsa";
  process.env.NEXT_PUBLIC_APP_URL = "https://app.exemplo.test";
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = entrada instanceof Request ? entrada.url : String(entrada);
    if (!url.startsWith("https://api.resend.com/")) return fetchOriginal(entrada, init);
    emails.push(JSON.parse(String(init?.body)));
    return resendRecusa
      ? new Response(JSON.stringify({ name: "validation_error", message: "recusado" }), { status: 422 })
      : new Response(JSON.stringify({ id: "e-1" }), { status: 200 });
  }) as typeof fetch;
  console.error = console.warn = (...partes: unknown[]) => void logs.push(partes.map(String).join(" "));

  // O Next lê este global uma vez, quando carrega: antes do import da rota.
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const escopo = { afterContext: { after: (tarefa: () => Promise<void>) => void depois.push(tarefa) } } as unknown as WorkStore;
  const { POST } = await import("./route");
  chamar = (req) => workAsyncStorage.run(escopo, () => POST(req));
});
after(() => {
  globalThis.fetch = fetchOriginal;
  Object.assign(console, consoleOriginal);
  supabase.close();
});
beforeEach(() => {
  depois.length = banco.length = emails.length = logs.length = 0;
  temConta = true;
  falhaDoAuth = resendRecusa = false;
  loja = LOJA;
});

/** Pede o link, confere que nada aconteceu antes da resposta, e só então roda o que ficou para depois. */
async function pedir(corpo: unknown, cabecalhos: Record<string, string> = {}): Promise<{ status: number; corpo: unknown }> {
  const res = await chamar(
    new Request("https://app.exemplo.test/api/auth/forgot-password", {
      method: "POST",
      headers: { "content-type": "application/json", ...cabecalhos },
      body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
    }),
  );
  assert.deepEqual([banco.length, emails.length], [0, 0], "a resposta esperou o trabalho, e o tempo diria se a conta existe");
  for (const tarefa of depois.splice(0)) await tarefa();
  return { status: res.status, corpo: await res.json() };
}
const registros = () => banco.filter((c) => c.url.pathname === "/rest/v1/logs");
const PEDIDO_ACEITO = { status: 200, corpo: { ok: true } };

test("de outro site: 403; e-mail malformado: 400; nada é feito", async () => {
  assert.equal((await pedir({ email: "ana@loja.test" }, { "sec-fetch-site": "cross-site" })).status, 403);
  for (const corpo of ["{", "null", {}, { email: 1 }, { email: "ana" }, { email: "ana@loja" }, { email: `${"a".repeat(250)}@b.co` }]) {
    assert.equal((await pedir(corpo)).status, 400);
  }
  assert.deepEqual([banco.length, emails.length], [0, 0]);
});

test("com conta: o e-mail leva o link do app, com o código no fragmento, e o registro vai para a loja mais antiga", async () => {
  assert.deepEqual(await pedir({ email: "  Ana@Loja.test " }), PEDIDO_ACEITO);
  assert.deepEqual([banco[0].corpo?.type, banco[0].corpo?.email], ["recovery", "ana@loja.test"]);
  assert.equal(emails.length, 1);
  assert.equal(emails[0].to, "ana@loja.test");
  assert.ok(emails[0].html.includes(`href="https://app.exemplo.test/reset-password#token_hash=${CODIGO}"`));

  const adesao = banco.find((c) => c.url.pathname === "/rest/v1/memberships")!.url.searchParams;
  assert.equal(adesao.get("user_id"), `eq.${PESSOA}`);
  assert.equal(adesao.get("accepted_at"), "not.is.null");
  assert.equal(adesao.get("order"), "created_at.asc");
  const [registro] = registros();
  assert.equal(registro.corpo?.tenant_id, LOJA);
  assert.deepEqual(registro.corpo?.metadata, { kind: "senha_nova", to: "an***@loja.test" });
  assert.doesNotMatch(JSON.stringify(registro.corpo) + logs.join(), new RegExp(`${CODIGO}|ana@loja`));
});

test("sem conta: a mesma resposta, nenhum e-mail e nenhum registro", async () => {
  temConta = false;
  assert.deepEqual(await pedir({ email: "ninguem@loja.test" }), PEDIDO_ACEITO);
  assert.deepEqual([emails.length, registros().length, logs.length], [0, 0, 0]);
});

test("com conta e sem loja: o e-mail sai, sem linha em logs", async () => {
  loja = null;
  assert.deepEqual(await pedir({ email: "semloja@loja.test" }), PEDIDO_ACEITO);
  assert.deepEqual([emails.length, registros().length], [1, 0]);
});

test("acima do teto por e-mail: a mesma resposta e nada é enviado; outro e-mail segue recebendo", async () => {
  for (const email of ["bia@loja.test", "BIA@loja.test", "bia@loja.test", "bia@loja.test", " bia@loja.test"]) {
    const antes = emails.splice(0);
    banco.length = 0;
    assert.deepEqual(await pedir({ email }), PEDIDO_ACEITO);
    emails.unshift(...antes);
  }
  assert.equal(emails.length, 3);
  emails.length = banco.length = 0;
  await pedir({ email: "dora@loja.test" });
  assert.equal(emails.length, 1);
});

test("Auth ou Resend fora do ar: a mesma resposta, e o log não leva o e-mail nem o código", async () => {
  falhaDoAuth = true;
  assert.deepEqual(await pedir({ email: "carla@loja.test" }), PEDIDO_ACEITO);
  assert.match(logs.join("\n"), /o link não saiu: 500/);
  falhaDoAuth = false;
  resendRecusa = true;
  banco.length = 0;
  assert.deepEqual(await pedir({ email: "carla@loja.test" }), PEDIDO_ACEITO);
  assert.equal(emails.length, 1);
  assert.doesNotMatch(logs.join("\n"), new RegExp(`carla@|${CODIGO}`));
});
