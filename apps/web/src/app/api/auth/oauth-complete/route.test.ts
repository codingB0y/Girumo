import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";
import timers from "node:timers/promises";

import { LEGAL_VERSION } from "@/lib/legal";
import { noPedido } from "@/test/pedido-do-next";
import { filtrar, type Linha } from "@/test/postgrest-filtrante";

/** A volta do Google contra um Supabase falso em 127.0.0.1, que guarda o login. A prova no Auth de verdade: `senha-antiga.banco-local.test.ts`. */

type Chamada = { metodo: string; caminho: string; corpo: Record<string, unknown> | undefined };

const PESSOA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LOJA = "11111111-1111-4111-8111-111111111111";
const LOJA_NOVA = "22222222-2222-4222-8222-222222222222";
const EMAIL = "pessoa@loja.test";
const identidade = (provider: string, email = EMAIL) => ({ provider, identity_data: { email } });
const NOS_DOIS = [identidade("email"), identidade("google")];
const adesao = { id: "m1", tenant_id: LOJA, user_id: PESSOA, role: "owner", accepted_at: "2026-10-01T00:00:00Z", created_at: "2026-10-01T00:00:00Z" };
const convite = { ...adesao, id: "m2", user_id: null, role: "admin", accepted_at: null, invited_email: EMAIL };

const chamadas: Chamada[] = [];
const logs: string[] = [];
let login: { email: string; identities: unknown[]; app_metadata: Record<string, unknown> };
let adesoes: Linha[] = [];
/** O que o Supabase recusa: `metodo caminho`, com o corpo da chamada para escolher qual. */
let falha: (c: Chamada) => number | null = () => null;

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const chamada: Chamada = { metodo: req.method ?? "", caminho: url.pathname, corpo: bruto ? JSON.parse(bruto) : undefined };
    chamadas.push(chamada);
    const { metodo, caminho, corpo } = chamada;
    const responde = (status: number, dados?: unknown) => {
      const umSo = Array.isArray(dados) && String(req.headers.accept).includes("vnd.pgrst.object");
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(dados === undefined ? "" : JSON.stringify(umSo ? dados[0] : dados));
    };
    const recusado = falha(chamada);
    // O Auth e o banco repetem no erro o que receberam: nada disso pode ir para o log.
    if (recusado) return responde(recusado, { code: String(recusado), error_code: "x", msg: `falhou: ${bruto}`, message: `falhou: ${bruto}` });
    const usuario = () => ({ id: PESSOA, aud: "authenticated", user_metadata: { full_name: "Pessoa Exemplo" }, created_at: "2026-01-01T00:00:00Z", ...login });
    if (caminho === "/auth/v1/user") return responde(200, usuario());
    if (caminho === `/auth/v1/admin/users/${PESSOA}`) {
      login = { ...login, ...(corpo?.email !== undefined && { email: String(corpo.email) }), app_metadata: { ...login.app_metadata, ...(corpo?.app_metadata as object) } };
      return responde(200, usuario());
    }
    if (caminho === "/auth/v1/token") return responde(200, { access_token: "acesso-novo", refresh_token: "renova-novo", token_type: "bearer", expires_in: 3600, user: usuario() });
    if (metodo === "GET" && caminho === "/rest/v1/memberships") return responde(200, filtrar(adesoes, new URL(url.href.replace("=ilike.", "=eq."))));
    if (metodo === "GET") return responde(200, []);
    responde(201, [{ ...corpo, id: caminho === "/rest/v1/organizations" ? LOJA_NOVA : randomUUID() }]);
  });
});

/** A espera entre os dois cortes, sem esperar. */
const esperas: (number | undefined)[] = [];
mock.method(timers, "setTimeout", async (ms?: number) => void esperas.push(ms));
syncBuiltinESMExports();

const consoleOriginal = { error: console.error, warn: console.warn };
let POST: (req: Request) => Promise<Response>;
before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-do-falso";
  process.env.SUPABASE_ANON_KEY = "anon-do-falso";
  process.env.AUTH_SECRET ??= "segredo-do-teste";
  ({ POST } = await import("./route"));
  console.error = console.warn = (...partes: unknown[]) => void logs.push(partes.map(String).join(" "));
});
after(() => {
  Object.assign(console, consoleOriginal);
  supabase.close();
});
beforeEach(() => {
  chamadas.length = logs.length = esperas.length = 0;
  login = { email: EMAIL, identities: NOS_DOIS, app_metadata: { provider: "email", providers: ["email", "google"] } };
  adesoes = [adesao];
  falha = () => null;
});

const parte = (dados: unknown) => Buffer.from(JSON.stringify(dados)).toString("base64url");
const token = (method: string) => `${parte({ alg: "HS256" })}.${parte({ sub: PESSOA, amr: [{ method, timestamp: 1 }] })}.x`;

async function voltar(method = "oauth", corpo: object = { legalVersion: LEGAL_VERSION }) {
  const headers = new Headers({ authorization: `Bearer ${token(method)}`, "x-forwarded-for": "203.0.113.7" });
  const { cookies } = await import("next/headers");
  const { r } = await noPedido(headers, async () => {
    const res = await POST(new Request("http://girumo.test/api/auth/oauth-complete", { method: "POST", headers, body: JSON.stringify(corpo) }));
    return { status: res.status, corpo: (await res.json()) as Record<string, unknown>, cookie: (await cookies()).get("dz_session")?.value };
  });
  return r;
}
const noLogin = () => chamadas.filter((c) => c.caminho.startsWith("/auth/v1/admin/"));
const senhas = () => noLogin().flatMap((c) => (typeof c.corpo?.password === "string" ? [c.corpo.password] : []));
const cortes = () => chamadas.filter((c) => c.caminho === "/rest/v1/session_revocations");
const registros = () => chamadas.filter((c) => c.caminho === "/rest/v1/logs" && c.corpo?.event === "auth.password.cancelled");
const DA_LOJA = { id: PESSOA, email: EMAIL, tenantId: LOJA, role: "owner", created: false };
const COM_SESSAO_NOVA = { passwordCancelled: true, accessToken: "acesso-novo", refreshToken: "renova-novo" };

function senhaFicou() {
  assert.deepEqual([noLogin(), cortes(), registros()], [[], [], []]);
  assert.deepEqual(chamadas.filter((c) => c.caminho === "/auth/v1/token"), []);
}

test("conta aberta com senha: a senha cai, as entradas caem, a marca vem depois, e a pessoa entra", async () => {
  const res = await voltar();
  assert.deepEqual([res.status, res.corpo], [200, { ...DA_LOJA, ...COM_SESSAO_NOVA }]);
  assert.ok(res.cookie);

  // Dois cortes, com senhas diferentes: a segunda pega o que estava em andamento na primeira.
  const [primeira, senha] = senhas();
  assert.notEqual(primeira, senha);
  assert.deepEqual(esperas, [2_000]);
  const passos = chamadas.filter((c) => c.metodo !== "GET").map((c) => [c.caminho, c.corpo]);
  assert.deepEqual(passos.slice(0, 7).map(([caminho]) => caminho), [
    `/auth/v1/admin/users/${PESSOA}`,
    "/rest/v1/session_revocations",
    `/auth/v1/admin/users/${PESSOA}`,
    "/rest/v1/session_revocations",
    `/auth/v1/admin/users/${PESSOA}`,
    "/rest/v1/logs",
    "/auth/v1/token",
  ]);
  assert.deepEqual(passos[2][1], { password: senha, email: EMAIL, email_confirm: true });
  assert.deepEqual(passos[4][1], { app_metadata: { email_provado: EMAIL } });
  assert.deepEqual(chamadas.find((c) => c.caminho === "/auth/v1/token")?.corpo?.password, senha);

  assert.equal(registros().length, 1);
  assert.equal(registros()[0].corpo?.tenant_id, LOJA);
  assert.equal(registros()[0].corpo?.actor_user_id, PESSOA);
  assert.doesNotMatch(JSON.stringify(registros()), /@loja/);
  assert.ok(!JSON.stringify([res.corpo, registros(), logs]).includes(senha));
});

test("a senha sorteada passa na política de produção, cabe no bcrypt e nunca se repete", async () => {
  for (let n = 0; n < 5; n++) {
    login.app_metadata = {};
    await voltar();
  }
  assert.equal(new Set(senhas()).size, 10);
  for (const senha of senhas()) {
    for (const tipo of [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/]) assert.match(senha, tipo);
    assert.ok(senha.length >= 32 && Buffer.byteLength(senha) <= 72);
  }
});

test("a segunda volta não muda nada", async () => {
  await voltar();
  chamadas.length = 0;
  const res = await voltar();
  assert.deepEqual([res.status, res.corpo], [200, DA_LOJA]);
  assert.ok(res.cookie);
  senhaFicou();
});

test("quem já provou o e-mail, só tem Google, entrou por senha ou por link: nada muda", async () => {
  const casos: [string, () => void, string?][] = [
    ["marca", () => (login.app_metadata = { email_provado: EMAIL })],
    ["marca e maiúsculas", () => ((login.email = "Pessoa@Loja.test"), (login.app_metadata = { email_provado: EMAIL }))],
    ["só Google", () => (login.identities = [identidade("google")])],
    ["trocou o e-mail pelo app", () => ((login.identities = [identidade("email"), identidade("google", "antes@loja.test")]), (login.app_metadata = { email_provado: EMAIL }))],
    ["sessão por senha", () => undefined, "password"],
    ["sessão por link", () => undefined, "otp"],
  ];
  for (const [nome, mudar, metodo] of casos) {
    login = { email: EMAIL, identities: NOS_DOIS, app_metadata: {} };
    mudar();
    chamadas.length = 0;
    const res = await voltar(metodo);
    assert.deepEqual([res.status, res.corpo], [200, { ...DA_LOJA, email: login.email }], nome);
    senhaFicou();
  }
});

test("marca de outro endereço, ou que não é texto, não vale", async () => {
  for (const marca of ["antes@loja.test", "", true, null, [EMAIL]]) {
    login.app_metadata = { email_provado: marca };
    assert.equal((await voltar()).corpo.passwordCancelled, true, String(marca));
  }
});

test("e-mail da conta mudado por fora do app: a senha cai, e o e-mail volta a ser o do Google", async () => {
  login.email = "mudou@loja.test";
  login.app_metadata = { email_provado: EMAIL };
  const res = await voltar();
  assert.deepEqual([res.status, res.corpo], [200, { ...DA_LOJA, ...COM_SESSAO_NOVA }]);
  assert.deepEqual([login.email, login.app_metadata.email_provado], [EMAIL, EMAIL]);
  assert.equal(chamadas.find((c) => c.caminho === "/auth/v1/token")?.corpo?.email, EMAIL);
});

test("dois Googles, e nenhum é o da conta: não abre, e nada muda", async () => {
  login.identities = [identidade("email"), identidade("google", "uma@loja.test"), identidade("google", "outra@loja.test")];
  const res = await voltar();
  assert.deepEqual([res.status, res.cookie], [503, undefined]);
  assert.doesNotMatch(logs.join(), /@loja/);
  senhaFicou();
});

test("falhou no meio: 503, sem cookie nem sessão, e a próxima tentativa refaz tudo", async () => {
  const casos: [string, (c: Chamada) => boolean][] = [
    ["a senha", (c) => c.corpo?.password !== undefined && c.caminho.includes("/admin/")],
    ["o corte", (c) => c.caminho === "/rest/v1/session_revocations"],
    ["a marca", (c) => c.corpo?.app_metadata !== undefined],
  ];
  for (const [nome, qual] of casos) {
    login.app_metadata = {};
    chamadas.length = logs.length = 0;
    falha = (c) => (qual(c) ? 500 : null);
    const res = await voltar();
    assert.deepEqual([res.status, Object.keys(res.corpo), res.cookie], [503, ["error"], undefined], nome);
    assert.equal(login.app_metadata.email_provado, undefined, nome);
    assert.deepEqual(registros(), [], nome);
    assert.ok(logs.length > 0, nome);
    assert.doesNotMatch(logs.join("\n"), /@loja/, nome);
    for (const senha of senhas()) assert.ok(!logs.join("\n").includes(senha), nome);

    falha = () => null;
    const antes = senhas().length;
    assert.equal((await voltar()).corpo.passwordCancelled, true, nome);
    assert.equal(senhas().length, antes + 2, nome);
  }
});

test("a entrada com a senha nova falhou, ou a linha em logs: a pessoa entra do mesmo jeito", async () => {
  falha = (c) => (c.caminho === "/auth/v1/token" ? 429 : null);
  const res = await voltar();
  assert.deepEqual([res.status, res.corpo], [200, { ...DA_LOJA, passwordCancelled: true, accessToken: null, refreshToken: null }]);
  assert.ok(res.cookie);

  login.app_metadata = {};
  falha = (c) => (c.caminho === "/rest/v1/logs" ? 500 : null);
  assert.deepEqual((await voltar()).corpo, { ...DA_LOJA, ...COM_SESSAO_NOVA });
  for (const senha of senhas()) assert.ok(!logs.join("\n").includes(senha));
});

test("sem loja, com convite ou no primeiro acesso: a mesma regra, antes de ganhar a loja e o cookie", async () => {
  for (const [linhas, status, loja] of [[[convite], 200, LOJA], [[], 201, LOJA_NOVA]] as const) {
    login.app_metadata = {};
    adesoes = [...linhas];
    chamadas.length = 0;
    const res = await voltar();
    assert.deepEqual([res.status, res.corpo.tenantId], [status, loja]);
    assert.deepEqual({ ...res.corpo, ...COM_SESSAO_NOVA }, res.corpo);
    assert.ok(res.cookie);
    const escritas = chamadas.filter((c) => c.metodo !== "GET").map((c) => c.caminho);
    assert.equal(escritas[0], `/auth/v1/admin/users/${PESSOA}`);

    login.app_metadata = {};
    chamadas.length = 0;
    falha = (c) => (c.caminho === "/rest/v1/session_revocations" ? 500 : null);
    const falhou = await voltar();
    assert.deepEqual([falhou.status, falhou.cookie], [503, undefined]);
    assert.deepEqual(chamadas.filter((c) => /organizations|memberships|users$/.test(c.caminho) && c.metodo !== "GET"), []);
    falha = () => null;
  }
});

test("sem loja, e a conta não terminou de nascer: a próxima volta ainda traz o aviso e a linha em logs", async () => {
  for (const tabela of ["organizations", "legal_acceptances"]) {
    login.app_metadata = {};
    adesoes = [];
    falha = (c) => (c.caminho === `/rest/v1/${tabela}` ? 500 : null);
    const res = await voltar();
    assert.deepEqual([res.status, res.cookie, senhas().length > 0], [500, undefined, true], tabela);
    assert.equal(login.app_metadata.email_provado, undefined, tabela);
    falha = () => null;
    chamadas.length = 0;
    assert.equal((await voltar()).corpo.passwordCancelled, true, tabela);
    assert.equal(registros().length, 1, tabela);
  }
});

test("sem loja e sem o aceite dos termos: a recusa vem antes, e a senha fica", async () => {
  adesoes = [];
  const res = await voltar("oauth", {});
  assert.equal(res.status, 400);
  senhaFicou();
});
