import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { POST } from "./route";

/** A rota de verdade contra um Supabase falso em 127.0.0.1 (molde de `api/auth/account/route.test.ts`). */

type Chamada = { metodo: string; caminho: string; url: URL; corpo: Record<string, unknown> | undefined; bearer: string };
type Falha = { status: number; code: string };

const DONO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SENHA = "senha-nova-456";
const MARCA = `/auth/v1/admin/users/${DONO}`;
const chamadas: Chamada[] = [];
let falhaDoToken: Falha | null = null;
let falhaDoUpdate: Falha | null = null;
let falhaDoCorte = false;
let falhaDaMarca = false;
let identidades: unknown[] = [];

function lerCorpo(req: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  return new Promise((pronto) => {
    let bruto = "";
    req.on("data", (pedaco) => (bruto += pedaco));
    req.on("end", () => pronto(bruto ? JSON.parse(bruto) : undefined));
  });
}

const supabase = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://supabase.falso");
  const metodo = req.method ?? "GET";
  chamadas.push({ metodo, caminho: url.pathname, url, corpo: await lerCorpo(req), bearer: String(req.headers.authorization ?? "").replace(/^Bearer /, "") });
  const responde = (status: number, dados?: unknown) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(dados === undefined ? "" : JSON.stringify(dados));
  };
  const erro = (f: Falha) => responde(f.status, { code: f.status, error_code: f.code, msg: `falha ${f.code}` });
  const usuario = { id: DONO, aud: "authenticated", email: "dono@loja.test", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00.000Z", identities: identidades };
  if (url.pathname === "/auth/v1/user" && metodo === "GET") return falhaDoToken ? erro(falhaDoToken) : responde(200, usuario);
  if (url.pathname === "/auth/v1/user" && metodo === "PUT") return falhaDoUpdate ? erro(falhaDoUpdate) : responde(200, usuario);
  if (url.pathname === MARCA) return falhaDaMarca ? erro({ status: 500, code: "unexpected_failure" }) : responde(200, usuario);
  // Token vencido: o supabase-js tenta renovar, e a rota não tem com o quê.
  if (url.pathname === "/auth/v1/token") return erro({ status: 400, code: "refresh_token_not_found" });
  if (url.pathname === "/auth/v1/logout") return responde(204);
  if (url.pathname === "/rest/v1/session_revocations") return falhaDoCorte ? responde(500, { message: "banco fora" }) : responde(201);
  responde(500, { message: `inesperado: ${metodo} ${url.pathname}` });
});

const agora = () => Math.floor(Date.now() / 1000);
const parte = (dados: unknown) => Buffer.from(JSON.stringify(dados)).toString("base64url");
/** Um access token com estes métodos de entrada; quem confere a assinatura é o Supabase. */
const token = (method: string, idadeS = 60, exp = agora() + 3000) =>
  `${parte({ alg: "HS256", typ: "JWT" })}.${parte({ sub: DONO, exp, amr: [{ method, timestamp: agora() - idadeS }] })}.${parte("assinatura")}`;

function pedido(corpo: unknown, cabecalhos: Record<string, string> = {}): Promise<Response> {
  return POST(
    new Request("http://localhost/api/auth/reset-password", {
      method: "POST",
      headers: { "content-type": "application/json", ...cabecalhos },
      body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
    }),
  );
}
const comLink = (password: unknown = SENHA) => pedido({ password }, { authorization: `Bearer ${token("otp")}` });
const em = (caminho: string, metodo?: string) => chamadas.filter((c) => c.caminho === caminho && (!metodo || c.metodo === metodo));

function nadaMudou(res: Response) {
  assert.deepEqual([...em("/auth/v1/user", "PUT"), ...em(MARCA)], []);
  assert.deepEqual(em("/rest/v1/session_revocations"), []);
  assert.equal(res.headers.get("set-cookie"), null);
}

const erroDoConsole = console.error;
const avisoDoConsole = console.warn;
const logs: string[] = [];

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-do-falso";
  process.env.SUPABASE_ANON_KEY = "anon-do-falso";
  console.error = console.warn = (...partes: unknown[]) => void logs.push(partes.map(String).join(" "));
});
after(() => {
  supabase.close();
  console.error = erroDoConsole;
  console.warn = avisoDoConsole;
});
beforeEach(() => {
  chamadas.length = logs.length = 0;
  falhaDoToken = falhaDoUpdate = null;
  falhaDoCorte = falhaDaMarca = false;
  identidades = [];
});

test("de outro site: 403, sem falar com o Supabase", async () => {
  const res = await pedido({}, { "sec-fetch-site": "cross-site" });
  assert.equal(res.status, 403);
  assert.deepEqual(chamadas, []);
});

test("sem token: 401, sem falar com o Supabase", async () => {
  for (const cabecalhos of [{}, { authorization: "Bearer " }, { authorization: "Basic abc" }] as Record<string, string>[]) {
    assert.equal((await pedido({}, cabecalhos)).status, 401);
  }
  assert.deepEqual(chamadas, []);
});

test("senha curta, ausente ou corpo que não é JSON: 400, sem falar com o Supabase", async () => {
  for (const senha of ["12345", undefined, 123456, null]) assert.equal((await comLink(senha ?? "")).status, 400);
  for (const corpo of ["{", "null", { password: 1234567 }]) {
    assert.equal((await pedido(corpo, { authorization: `Bearer ${token("otp")}` })).status, 400);
  }
  assert.deepEqual(chamadas, []);
});

test("link vencido, sessão encerrada ou token ilegível: 401", async () => {
  falhaDoToken = { status: 403, code: "session_not_found" };
  nadaMudou(await comLink());
  assert.equal((await comLink()).status, 401);
  falhaDoToken = null;
  for (const ruim of ["lixo", "a.b.c", token("otp", 60, agora() - 10)]) {
    chamadas.length = 0;
    const res = await pedido({ password: SENHA }, { authorization: `Bearer ${ruim}` });
    assert.equal(res.status, 401, ruim);
    nadaMudou(res);
  }
});

test("sessão que não nasceu do link, ou nasceu há mais de 1 hora: 403 e nada muda", async () => {
  for (const outro of [token("password"), token("oauth"), token("otp", 3700)]) {
    const res = await pedido({ password: SENHA }, { authorization: `Bearer ${outro}` });
    assert.equal(res.status, 403);
    nadaMudou(res);
  }
});

test("Supabase fora do ar: 503, e não 'link vencido'", async () => {
  falhaDoToken = { status: 500, code: "unexpected_failure" };
  const res = await comLink();
  assert.equal(res.status, 503);
  nadaMudou(res);
});

test("troca pela sessão da pessoa, encerra todas as entradas e limpa este navegador", async () => {
  for (const metodo of ["otp", "recovery"]) {
    chamadas.length = 0;
    const bearer = token(metodo);
    const res = await pedido({ password: SENHA }, { authorization: `Bearer ${bearer}` });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });

    const [troca] = em("/auth/v1/user", "PUT");
    assert.equal(troca.corpo?.password, SENHA);
    assert.equal(troca.bearer, bearer);
    // A chave de serviço só grava que o e-mail foi provado, e depois da troca.
    const pelaChave = chamadas.filter((c) => c.caminho.startsWith("/auth/v1/admin/"));
    assert.deepEqual(pelaChave.map((c) => [c.metodo, c.caminho, c.corpo]), [["PUT", MARCA, { app_metadata: { email_provado: "dono@loja.test" } }]]);
    assert.ok(chamadas.indexOf(troca) < chamadas.indexOf(pelaChave[0]));
    assert.equal(em("/rest/v1/session_revocations", "POST")[0].corpo?.auth_user_id, DONO);
    assert.equal(em("/auth/v1/logout")[0].url.searchParams.get("scope"), "global");
    assert.equal(em("/auth/v1/logout")[0].bearer, bearer);
    const cookies = res.headers.getSetCookie();
    for (const nome of ["dz_session", "dz_impersonate"]) {
      assert.match(cookies.find((c) => c.startsWith(`${nome}=`)) ?? "", /=;.*(Max-Age=0|Expires=Thu, 01 Jan 1970)/);
    }
  }
});

test("senha igual à atual, fácil ou no limite: o texto certo, e ninguém cai", async () => {
  for (const [falha, status, texto] of [
    [{ status: 422, code: "same_password" }, 400, "A senha nova precisa ser diferente da atual."],
    [{ status: 422, code: "weak_password" }, 400, "Essa senha é fácil de adivinhar. Escolha outra."],
    [{ status: 429, code: "over_request_rate_limit" }, 429, "Muitas tentativas. Espere alguns minutos e tente de novo."],
    [{ status: 500, code: "unexpected_failure" }, 503, "Não foi possível salvar a senha. Tente de novo."],
  ] as [Falha, number, string][]) {
    chamadas.length = 0;
    falhaDoUpdate = falha;
    const res = await comLink();
    assert.equal(res.status, status);
    assert.deepEqual(await res.json(), { error: texto });
    // A sessão do link continua: a pessoa tenta de novo sem pedir outro.
    assert.deepEqual(em("/auth/v1/logout"), []);
    assert.deepEqual([...em("/rest/v1/session_revocations"), ...em(MARCA)], []);
    assert.equal(res.headers.get("set-cookie"), null);
  }
});

test("o corte falhou: a senha já mudou, a resposta é ok, e o log não leva token nem senha", async () => {
  falhaDoCorte = true;
  const res = await comLink();
  assert.equal(res.status, 200);
  assert.equal(em("/auth/v1/logout").length, 1);
  assert.match(logs.join("\n"), /revogação das sessões falhou/);
  assert.doesNotMatch(logs.join("\n"), /senha-nova|eyJ/);
});

test("a marca do e-mail provado falhou: a senha nova vale do mesmo jeito, e as entradas caem", async () => {
  falhaDaMarca = true;
  assert.equal((await comLink()).status, 200);
  assert.deepEqual([em("/rest/v1/session_revocations", "POST").length, em("/auth/v1/logout").length], [1, 1]);
  assert.match(logs.join("\n"), /a marca não gravou/);
  assert.doesNotMatch(logs.join("\n"), /@loja|senha-nova|eyJ/);
});

test("conta com o Google de outro endereço, sem marca: a senha muda, e o e-mail não conta como provado", async () => {
  identidades = [{ provider: "google", identity_data: { email: "outro@loja.test" } }];
  assert.equal((await comLink()).status, 200);
  assert.deepEqual(em(MARCA), []);
});
