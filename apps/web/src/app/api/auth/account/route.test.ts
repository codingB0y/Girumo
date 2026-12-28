import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { lerCodigo } from "@/lib/auth/codigo-da-troca-de-email";

/**
 * A rota de verdade — getTenantContext, supabase-js, revogação — contra um
 * Supabase falso em 127.0.0.1 (molde de `api/members/members.test.ts`). O falso
 * responde Auth e PostgREST e registra cada chamada: é isso que prova que a
 * senha só muda depois da atual conferida, e que o pedido de trocar o e-mail
 * só manda o link, sem trocar nada.
 */

type Rota = typeof import("./route");
type Chamada = { metodo: string; caminho: string; url: URL; corpo: Record<string, unknown> | undefined; bearer: string };

const LOJA = "11111111-1111-4111-8111-111111111111";
const DONO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EMAIL = "dono@loja.test";
const SENHA_ATUAL = "senha-atual-123";

const chamadas: Chamada[] = [];
let identidades: Array<{ provider: string }> = [];
let falhaDoToken: { status: number; code: string } | null = null;
let falhaDoUpdate: { status: number; code: string } | null = null;
let falhaDoPedidoDeEmail: { status: number; code: string } | null = null;
let resendRecusa = false;
/** Cada teste é uma pessoa: o teto de pedidos por hora mora na memória do processo. */
let dono = DONO;
const emails: { to: string; subject: string; html: string }[] = [];
const logs: string[] = [];
const fetchOriginal = globalThis.fetch;
const erroOriginal = console.error;
let rota: Rota;
let auth: typeof import("@/lib/auth");
let revogacao: typeof import("@/lib/auth/session-revocation");

function lerCorpo(req: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  return new Promise((pronto) => {
    let bruto = "";
    req.on("data", (pedaco) => (bruto += pedaco));
    req.on("end", () => pronto(bruto ? JSON.parse(bruto) : undefined));
  });
}

function usuario(extra: Record<string, unknown> = {}) {
  return {
    id: dono,
    aud: "authenticated",
    email: EMAIL,
    app_metadata: {},
    user_metadata: {},
    identities: identidades,
    created_at: "2026-01-01T00:00:00.000Z",
    ...extra,
  };
}

const supabase = createServer((req, res) => {
  const responde = (status: number, dados?: unknown) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(dados === undefined ? "" : JSON.stringify(dados));
  };
  // Exceção no falso vira 500 visível — sem isto o fetch do supabase-js fica
  // esperando a resposta para sempre e o arquivo de teste trava sem dizer nada.
  atender(req, responde).catch((erro: unknown) => responde(500, { message: String(erro) }));
});

async function atender(req: IncomingMessage, responde: (status: number, dados?: unknown) => void) {
  const url = new URL(req.url ?? "/", "http://supabase.falso");
  const metodo = req.method ?? "GET";
  const corpo = await lerCorpo(req);
  const bearer = String(req.headers.authorization ?? "").replace(/^Bearer /, "");
  chamadas.push({ metodo, caminho: url.pathname, url, corpo, bearer });
  const erro = (falha: { status: number; code: string }) =>
    responde(falha.status, { code: falha.status, error_code: falha.code, msg: `falha ${falha.code}` });

  if (url.pathname === "/auth/v1/user" && metodo === "GET") return responde(200, usuario());
  if (url.pathname === `/auth/v1/admin/users/${dono}`) return responde(200, usuario());
  if (url.pathname === "/auth/v1/admin/generate_link") {
    if (falhaDoPedidoDeEmail) return erro(falhaDoPedidoDeEmail);
    return responde(200, usuario({ new_email: corpo?.new_email, action_link: "https://nao-usar.test", hashed_token: "nao-usar", verification_type: "email_change_new" }));
  }
  if (url.pathname === "/auth/v1/token") {
    if (falhaDoToken) return erro(falhaDoToken);
    if (corpo?.email !== EMAIL || corpo?.password !== SENHA_ATUAL) {
      return erro({ status: 400, code: "invalid_credentials" });
    }
    return responde(200, {
      access_token: "token-descartavel",
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: "refresh-descartavel",
      user: usuario(),
    });
  }
  if (url.pathname === "/auth/v1/user" && metodo === "PUT") {
    // Como em produção ("Require current password when updating"): senha nova só com a atual junto.
    if (corpo?.password !== undefined && corpo.current_password !== SENHA_ATUAL) {
      return erro({ status: 400, code: corpo.current_password ? "current_password_invalid" : "current_password_required" });
    }
    if (falhaDoUpdate) return erro(falhaDoUpdate);
    return responde(200, usuario());
  }
  if (url.pathname === "/auth/v1/logout") return responde(204);
  if (url.pathname === "/rest/v1/memberships") return responde(200, [{ tenant_id: LOJA, role: "owner", modules: [] }]);
  if (url.pathname === "/rest/v1/users") {
    return metodo === "GET" ? responde(200, [{ name: "Dono", email: EMAIL }]) : responde(204);
  }
  if (url.pathname === "/rest/v1/platform_admins") return responde(200, [{ auth_user_id: "o-admin" }]);
  if (url.pathname === "/rest/v1/session_revocations" || url.pathname === "/rest/v1/logs") return responde(201);
  responde(500, { message: `inesperado: ${metodo} ${url.pathname}` });
}

function pedido(metodo: string, corpo?: unknown): Request {
  return new Request("http://localhost/api/auth/account", {
    method: metodo,
    headers: { authorization: "Bearer token-do-dono", "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
}

const em = (caminho: string, metodo?: string) =>
  chamadas.filter((c) => c.caminho === caminho && (!metodo || c.metodo === metodo));

/** Nenhuma credencial mudou: nem pelo fluxo do usuário, nem pela API de admin. */
function nadaMudouNoAuth() {
  assert.deepEqual(emails, []);
  assert.deepEqual(em("/auth/v1/user", "PUT"), []);
  assert.deepEqual(chamadas.filter((c) => c.caminho.startsWith("/auth/v1/admin/") && c.metodo !== "GET"), []);
  assert.deepEqual(em("/rest/v1/session_revocations"), []);
}

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  const { port } = supabase.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-do-falso";
  process.env.SUPABASE_ANON_KEY = "anon-do-falso";
  process.env.AUTH_SECRET ??= "segredo-do-teste";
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
  console.error = (...partes: unknown[]) => void logs.push(partes.map(String).join(" "));
  rota = await import("./route");
  auth = await import("@/lib/auth");
  revogacao = await import("@/lib/auth/session-revocation");
});

after(() => {
  globalThis.fetch = fetchOriginal;
  console.error = erroOriginal;
  supabase.close();
});

beforeEach(() => {
  chamadas.length = emails.length = logs.length = 0;
  dono = DONO;
  resendRecusa = false;
  falhaDoPedidoDeEmail = null;
  identidades = [{ provider: "email" }];
  falhaDoToken = null;
  falhaDoUpdate = null;
});

test("GET: diz se a conta entra só pelo Google — essa conta não tem senha atual para informar", async () => {
  const comSenha = (await (await rota.GET(pedido("GET"))).json()) as Record<string, unknown>;
  assert.equal(comSenha.soGoogle, false);
  assert.equal(comSenha.name, "Dono");
  // `users` tem tenant_id: a leitura do nome fica na loja da sessão.
  assert.equal(em("/rest/v1/users", "GET")[0].url.searchParams.get("tenant_id"), `eq.${LOJA}`);

  identidades = [{ provider: "google" }];
  const google = (await (await rota.GET(pedido("GET"))).json()) as Record<string, unknown>;
  assert.equal(google.soGoogle, true);

  identidades = [{ provider: "google" }, { provider: "email" }];
  const ambos = (await (await rota.GET(pedido("GET"))).json()) as Record<string, unknown>;
  assert.equal(ambos.soGoogle, false);
});

test("PATCH e-mail ou senha sem a senha atual: 400 e nada muda no Auth", async () => {
  for (const corpo of [{ email: "novo@loja.test" }, { password: "senha-nova-456" }]) {
    const res = await rota.PATCH(pedido("PATCH", corpo));
    assert.equal(res.status, 400);
    assert.match(((await res.json()) as { error: string }).error, /senha atual/i);
  }
  assert.deepEqual(em("/auth/v1/token"), []);
  nadaMudouNoAuth();
});

test("PATCH e-mail e senha juntos: 400 e nada muda", async () => {
  const res = await rota.PATCH(pedido("PATCH", { email: "novo@loja.test", password: "senha-nova-456", currentPassword: SENHA_ATUAL }));
  assert.equal(res.status, 400);
  assert.deepEqual(em("/auth/v1/token"), []);
  nadaMudouNoAuth();
});

test("PATCH com a senha atual errada: 403 'Senha atual incorreta.' e nada muda", async () => {
  const res = await rota.PATCH(pedido("PATCH", { email: "novo@loja.test", currentPassword: "chute" }));
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: "Senha atual incorreta." });
  // A senha é conferida contra o e-mail DA SESSÃO, não um e-mail vindo do corpo.
  assert.equal(em("/auth/v1/token")[0].corpo?.email, EMAIL);
  nadaMudouNoAuth();
});

test("PATCH em conta só-Google sem senha: o erro aponta 'Esqueci a senha'", async () => {
  identidades = [{ provider: "google" }];
  const res = await rota.PATCH(pedido("PATCH", { password: "senha-nova-456", currentPassword: "qualquer" }));
  assert.equal(res.status, 403);
  assert.match(((await res.json()) as { error: string }).error, /Google.*Esqueci a senha/);
  nadaMudouNoAuth();
});

test("PATCH barrado pelo limite do Supabase ao conferir a senha: 429, não 'senha incorreta'", async () => {
  falhaDoToken = { status: 429, code: "over_request_rate_limit" };
  const res = await rota.PATCH(pedido("PATCH", { password: "senha-nova-456", currentPassword: SENHA_ATUAL }));
  assert.equal(res.status, 429);
  assert.match(((await res.json()) as { error: string }).error, /Muitas tentativas/);
  nadaMudouNoAuth();
});

const pedirEmail = (email: string) => rota.PATCH(pedido("PATCH", { email, currentPassword: SENHA_ATUAL }));

test("PATCH e-mail com a senha certa: manda o link para o endereço ATUAL, e nada muda ainda", async () => {
  dono = randomUUID();
  const res = await pedirEmail(" Novo@Loja.test ");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });

  // O Auth fica sabendo qual foi o último endereço pedido, e não troca nem manda nada.
  const [noAuth] = em("/auth/v1/admin/generate_link");
  assert.deepEqual([noAuth.corpo?.type, noAuth.corpo?.email, noAuth.corpo?.new_email], ["email_change_new", EMAIL, "novo@loja.test"]);
  assert.deepEqual(em("/auth/v1/user", "PUT"), []);
  assert.deepEqual(chamadas.filter((c) => c.metodo === "PUT" || (c.caminho === "/rest/v1/users" && c.metodo !== "GET")), []);

  assert.equal(emails.length, 1);
  assert.equal(emails[0].to, EMAIL);
  assert.match(emails[0].html, /novo@loja\.test/);
  const codigo = /href="https:\/\/app\.exemplo\.test\/confirm-email#codigo=([^"]+)"/.exec(emails[0].html)?.[1];
  const lido = lerCodigo(decodeURIComponent(codigo ?? ""), process.env.AUTH_SECRET!);
  assert.deepEqual([lido?.authUserId, lido?.novo, lido?.etapa, lido?.saiDe(EMAIL)], [dono, "novo@loja.test", "atual", true]);
  assert.doesNotMatch(JSON.stringify(em("/rest/v1/logs").map((c) => c.corpo)) + logs.join(), new RegExp(`${codigo}|${EMAIL}|novo@loja`));

  // Pedir não derruba ninguém, mas a sessão aberta só para conferir a senha é encerrada
  // — só ela (`local`): `global` derrubaria também a sessão deste aparelho.
  assert.deepEqual(em("/rest/v1/session_revocations"), []);
  const [saida] = em("/auth/v1/logout");
  assert.equal(saida?.bearer, "token-descartavel");
  assert.equal(saida?.url.searchParams.get("scope"), "local");
  assert.equal(res.headers.get("set-cookie"), null);
});

test("PATCH e-mail igual ao atual, de outra conta, inválido ou com o Auth fora: o texto certo, e nenhum e-mail sai", async () => {
  for (const [novo, falha, status, texto] of [
    [EMAIL.toUpperCase(), null, 400, "Este já é o e-mail da sua conta."],
    ["outra@loja.test", { status: 422, code: "email_exists" }, 400, "Este e-mail já é usado por outra conta."],
    ["ruim<a@loja.test>", { status: 400, code: "validation_failed" }, 400, "E-mail inválido."],
    ["novo@loja.test", { status: 500, code: "unexpected_failure" }, 503, "Não foi possível trocar o e-mail. Tente de novo."],
  ] as const) {
    dono = randomUUID();
    falhaDoPedidoDeEmail = falha;
    const res = await pedirEmail(novo);
    assert.equal(res.status, status, texto);
    assert.deepEqual(await res.json(), { error: texto });
  }
  assert.equal((await pedirEmail(`${"a".repeat(250)}@b.co`)).status, 400);
  assert.equal(emails.length, 0);
  assert.doesNotMatch(logs.join("\n"), /@loja/);
});

test("PATCH e-mail quando o envio falha: erro na tela, nunca 'mandamos'", async () => {
  dono = randomUUID();
  resendRecusa = true;
  const res = await pedirEmail("novo@loja.test");
  assert.equal(res.status, 503);
  assert.match(((await res.json()) as { error: string }).error, /não saiu/i);
});

test("PATCH e-mail: até 3 pedidos por pessoa por hora; outra pessoa segue podendo", async () => {
  dono = randomUUID();
  const respostas = [];
  for (const n of [1, 2, 3, 4]) respostas.push((await pedirEmail(`novo${n}@loja.test`)).status);
  assert.deepEqual(respostas, [200, 200, 200, 429]);
  assert.equal(emails.length, 3);
  dono = randomUUID();
  assert.equal((await pedirEmail("novo@loja.test")).status, 200);
});

test("PATCH senha com a senha certa: troca, derruba as outras sessões e mantém este aparelho", async () => {
  const res = await rota.PATCH(pedido("PATCH", { password: "senha-nova-456", currentPassword: SENHA_ATUAL }));
  assert.equal(res.status, 200);

  const [troca] = em("/auth/v1/user", "PUT");
  assert.equal(troca.corpo?.password, "senha-nova-456");
  assert.equal(troca.corpo?.current_password, SENHA_ATUAL);
  assert.equal(troca.bearer, "token-descartavel");
  // Sessões do Supabase: logout global a partir da sessão descartável.
  assert.equal(em("/auth/v1/logout")[0].url.searchParams.get("scope"), "global");
  // Cookie dz_session: corte em session_revocations para este usuário…
  const [corte] = em("/rest/v1/session_revocations", "POST");
  assert.equal(corte.corpo?.auth_user_id, DONO);
  // …e um cookie novo para este aparelho, emitido depois do corte (não cai junto).
  const cookie = /dz_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1];
  const claims = await auth.parseSession(cookie ? decodeURIComponent(cookie) : null);
  assert.equal(claims?.authUserId, DONO);
  assert.equal(revogacao.isSessionRevoked(claims!.issuedAt, String(corte.corpo?.revoked_before)), false);
  // Um cookie emitido 1 minuto antes da troca cai.
  assert.equal(revogacao.isSessionRevoked(claims!.issuedAt - 60_000, String(corte.corpo?.revoked_before)), true);
});

test("PATCH por um admin da Girumo no lugar da pessoa: o nome troca; o e-mail e a senha não, nem com a senha atual certa", async () => {
  const cookie = `${auth.SESSION_COOKIE}=${await auth.signSession(DONO, { impersonatedBy: "o-admin", tenantId: LOJA })}`;
  const naTroca = (corpo: object) => {
    const req = pedido("PATCH", corpo);
    req.headers.delete("authorization");
    req.headers.set("cookie", cookie);
    return rota.PATCH(req);
  };
  for (const corpo of [{ email: "novo@loja.test" }, { password: "senha-nova-456" }, { name: "Nome Novo", password: "senha-nova-456" }]) {
    const res = await naTroca({ ...corpo, currentPassword: SENHA_ATUAL });
    assert.equal(res.status, 403);
    assert.match(((await res.json()) as { error: string }).error, /Voltar ao Admin/);
  }
  assert.deepEqual(em("/auth/v1/token"), []);
  assert.deepEqual(em("/auth/v1/user", "PUT"), []);
  assert.deepEqual(em("/rest/v1/users", "PATCH"), []);
  assert.equal((await naTroca({ name: "Nome Novo" })).status, 200);
  assert.equal(em("/rest/v1/users", "PATCH").length, 1);
});

test("PATCH senha igual à atual: mensagem em português e ninguém é desconectado", async () => {
  falhaDoUpdate = { status: 422, code: "same_password" };
  const res = await rota.PATCH(pedido("PATCH", { password: SENHA_ATUAL, currentPassword: SENHA_ATUAL }));
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: "A senha nova precisa ser diferente da atual." });
  assert.deepEqual(em("/rest/v1/session_revocations"), []);
  assert.equal(res.headers.get("set-cookie"), null);
});

test("PATCH nome continua sem senha atual e fica na loja da sessão", async () => {
  const res = await rota.PATCH(pedido("PATCH", { name: "  Dona Ana  " }));
  assert.equal(res.status, 200);
  assert.deepEqual(em("/auth/v1/token"), []);
  const [escrita] = em("/rest/v1/users", "PATCH");
  assert.deepEqual(escrita.corpo, { name: "Dona Ana" });
  assert.equal(escrita.url.searchParams.get("auth_user_id"), `eq.${DONO}`);
  assert.equal(escrita.url.searchParams.get("tenant_id"), `eq.${LOJA}`);
});
