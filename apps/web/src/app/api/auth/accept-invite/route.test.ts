import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import type { WorkUnitStore } from "next/dist/server/app-render/work-unit-async-storage.external";

import { emitirCodigo } from "@/lib/auth/codigo-da-troca-de-email";
import { emitirConvite, VALIDADE_DO_CONVITE_MS } from "@/lib/auth/codigo-do-convite";
import { LEGAL_VERSION } from "@/lib/legal";
import { filtrar, type Linha } from "@/test/postgrest-filtrante";

/** A rota de verdade contra um Supabase falso em 127.0.0.1, que guarda o login, as lojas e o aceite. */

// O Next lê este global uma vez, quando carrega: a rota entra por `import()`.
(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;

type Falha = { status: number; code?: string };
type Chamada = { metodo: string; caminho: string; url: URL; corpo: unknown };

const ANTIGA = "11111111-1111-4111-8111-111111111111";
const NOVA = "22222222-2222-4222-8222-222222222222";
const SEGREDO = "segredo-do-teste";
const EMAIL = "pessoa@loja.test";
const SENHA = "senha-boa-1";

const chamadas: Chamada[] = [];
const logs: string[] = [];
let pessoa = "";
let login: { email: string; last_sign_in_at?: string } | null = null;
let adesoes: Linha[] = [];
let aceites: Linha[] = [];
/** O que o Supabase recusa: `metodo caminho`. */
let falhas: Record<string, Falha> = {};

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const corpo = bruto ? (JSON.parse(bruto) as unknown) : undefined;
    const metodo = req.method ?? "";
    chamadas.push({ metodo, caminho: url.pathname, url, corpo });
    const responde = (status: number, dados?: unknown) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json");
      res.end(dados === undefined ? "" : JSON.stringify(dados));
    };
    const falha = falhas[`${metodo} ${url.pathname.replace(pessoa, "ID")}`];
    if (falha) return responde(falha.status, { code: falha.code ?? falha.status, error_code: falha.code, msg: `falhou para ${EMAIL}`, message: `falhou para ${EMAIL}` });
    const usuario = () => ({ id: pessoa, aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z", ...login });
    if (url.pathname === `/auth/v1/admin/users/${pessoa}`) return login ? responde(200, usuario()) : responde(404, { code: 404, error_code: "user_not_found", msg: "x" });
    if (url.pathname === "/auth/v1/token") {
      login = { ...login!, last_sign_in_at: new Date().toISOString() };
      return responde(200, { access_token: "acesso", refresh_token: "renova", token_type: "bearer", expires_in: 3600, user: usuario() });
    }
    if (metodo === "GET" && url.pathname === "/rest/v1/memberships") return responde(200, filtrar(adesoes, url));
    if (metodo === "GET" && url.pathname === "/rest/v1/legal_acceptances") return responde(200, filtrar(aceites, url));
    if (metodo === "POST" && ["/rest/v1/users", "/rest/v1/legal_acceptances", "/rest/v1/rpc/record_access"].includes(url.pathname)) return responde(201);
    responde(500, { message: `inesperado: ${metodo} ${url.pathname}` });
  });
});

const consoleOriginal = { error: console.error, warn: console.warn };
let POST: (req: Request) => Promise<Response>;
let naRequisicao: <T>(cookies: unknown, fn: () => Promise<T>) => Promise<T>;
let novosCookies: () => { getAll(): { name: string; value: string }[]; get(n: string): { value: string } | undefined; set(n: string, v: string): unknown };

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-do-falso";
  process.env.SUPABASE_ANON_KEY = "anon-do-falso";
  process.env.AUTH_SECRET = SEGREDO;
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const { RequestCookies } = await import("next/dist/server/web/spec-extension/cookies");
  novosCookies = () => new RequestCookies(new Headers({ cookie: "dz_impersonate=do-admin" })) as never;
  naRequisicao = (cookies, fn) =>
    workAsyncStorage.run({ route: "/api/auth/accept-invite", incrementalCache: {} } as unknown as WorkStore, () =>
      workUnitAsyncStorage.run({ type: "request", phase: "action", headers: new Headers(), cookies, userspaceMutableCookies: cookies } as unknown as WorkUnitStore, fn));
  ({ POST } = await import("./route"));
  console.error = console.warn = (...partes: unknown[]) => void logs.push(partes.map(String).join(" "));
});
after(() => {
  Object.assign(console, consoleOriginal);
  supabase.close();
});
beforeEach(() => {
  chamadas.length = logs.length = 0;
  pessoa = randomUUID();
  login = { email: EMAIL };
  const adesao = (tenant_id: string, created_at: string) => ({ tenant_id, user_id: pessoa, role: "owner", accepted_at: created_at, created_at });
  adesoes = [adesao(NOVA, "2026-12-20T00:00:00Z"), adesao(ANTIGA, "2026-12-01T00:00:00Z")];
  aceites = [];
  falhas = {};
});

const convite = (extra: Partial<{ authUserId: string; email: string }> = {}, em?: number) => emitirConvite({ authUserId: pessoa, email: EMAIL, ...extra }, SEGREDO, em);
const BOM = { name: "  Pessoa Exemplo ", password: SENHA, legalVersion: LEGAL_VERSION };
async function aceitar(codigo: string | null, corpo: unknown = BOM, cabecalhos: Record<string, string> = {}) {
  const cookies = novosCookies();
  const headers = { "x-forwarded-for": "203.0.113.7", "user-agent": "Navegador", ...cabecalhos, ...(codigo !== null && { authorization: `Bearer ${codigo}` }) };
  const res = await naRequisicao(cookies, () => POST(new Request("https://app.exemplo.test/api/auth/accept-invite", { method: "POST", headers, body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) })));
  return { status: res.status, corpo: (await res.json()) as Record<string, unknown>, cookies };
}
const escritas = () => chamadas.filter((c) => c.metodo !== "GET");
const em = (caminho: string) => escritas().filter((c) => c.caminho === caminho);
type Resposta = Awaited<ReturnType<typeof aceitar>>;
function nadaMudou({ cookies }: Resposta) {
  assert.deepEqual(escritas(), []);
  assert.equal(cookies.get("dz_session"), undefined);
}
const NAO_VALE = { error: "Este convite não vale mais." };

test("de outro site: 403, sem falar com o Supabase", async () => {
  const res = await aceitar(convite(), BOM, { "sec-fetch-site": "cross-site" });
  assert.equal(res.status, 403);
  assert.deepEqual(chamadas, []);
});

test("código que não vale responde sempre igual, e nada muda", async () => {
  const troca = emitirCodigo({ authUserId: pessoa, atual: EMAIL, novo: "nova@loja.test", etapa: "novo" }, SEGREDO);
  const ruins = [null, "inventado", "a.b", troca, emitirConvite({ authUserId: pessoa, email: EMAIL }, "outro"), convite({}, Date.now() - VALIDADE_DO_CONVITE_MS), convite({ email: "antes@loja.test" })];
  for (const ruim of ruins) {
    // Nem o corpo muda a resposta: quem não tem o código não descobre o que falta.
    for (const corpo of [BOM, {}, "lixo"]) {
      const res = await aceitar(ruim, corpo);
      assert.deepEqual([res.status, res.corpo], [401, NAO_VALE], String(ruim));
      nadaMudou(res);
    }
  }
});

test("quem já entrou, quem já aceitou os termos antes, conta apagada ou sem loja: o mesmo 401", async () => {
  const casos: [string, () => void][] = [
    ["já entrou", () => (login = { email: EMAIL, last_sign_in_at: "2026-12-27T00:00:00Z" })],
    ["já tinha conta", () => (aceites = [{ auth_user_id: pessoa, accepted_at: "2026-12-01T00:00:00Z" }])],
    ["apagada", () => (login = null)],
    ["sem loja", () => (adesoes = [])],
    ["adesão pendente", () => (adesoes = adesoes.map((a) => ({ ...a, accepted_at: null })))],
  ];
  const antes = { login, adesoes, aceites };
  for (const [nome, mudar] of casos) {
    ({ login, adesoes, aceites } = antes);
    mudar();
    const res = await aceitar(convite());
    assert.deepEqual([res.status, res.corpo], [401, NAO_VALE], nome);
    nadaMudou(res);
  }
});

test("sem aceite, com a versão antiga, sem nome ou com senha curta: a recusa diz o quê, nada muda, e o mesmo link serve", async () => {
  const codigo = convite();
  for (const [corpo, status, code] of [
    [{ ...BOM, legalVersion: undefined }, 400, "legal_required"],
    [{ ...BOM, legalVersion: "2020-01-01" }, 409, "legal_outdated"],
    [{ ...BOM, name: " " }, 400, undefined],
    [{ ...BOM, name: 7 }, 400, undefined],
    [{ ...BOM, password: "12345" }, 400, undefined],
    [{ ...BOM, password: { length: 9 } }, 400, undefined],
    ["lixo", 400, undefined],
  ] as const) {
    const res = await aceitar(codigo, corpo);
    assert.equal(res.status, status, JSON.stringify(corpo));
    if (code) assert.equal(res.corpo.code, code);
    nadaMudou(res);
  }
  assert.equal((await aceitar(codigo)).status, 200);
});

test("a pessoa entrou enquanto o corpo ainda chegava: o convite já não vale, e nada muda", async () => {
  const codigo = convite();
  const cookies = novosCookies();
  const body = new ReadableStream({
    async start(fluxo) {
      await new Promise((r) => setTimeout(r, 100));
      login = { email: EMAIL, last_sign_in_at: new Date().toISOString() };
      fluxo.enqueue(new TextEncoder().encode(JSON.stringify(BOM)));
      fluxo.close();
    },
  });
  const pedido = new Request("https://app.exemplo.test/api/auth/accept-invite", { method: "POST", headers: { authorization: `Bearer ${codigo}` }, body, duplex: "half" } as RequestInit);
  const res = await naRequisicao(cookies, () => POST(pedido));
  assert.equal(res.status, 401);
  assert.deepEqual(escritas(), []);
});

test("senha que o Auth recusa: a frase dele em português, e nada mais é gravado", async () => {
  falhas["PUT /auth/v1/admin/users/ID"] = { status: 422, code: "weak_password" };
  const res = await aceitar(convite());
  assert.deepEqual([res.status, res.corpo], [400, { error: "Essa senha é fácil de adivinhar. Escolha outra." }]);
  assert.deepEqual(escritas().map((c) => c.metodo), ["PUT"]);
  assert.equal(res.cookies.get("dz_session"), undefined);
});

test("aceitou: senha, nome, aceite e sessão, na loja mais antiga; o mesmo link não vale mais", async () => {
  const codigo = convite();
  const res = await aceitar(codigo);
  assert.deepEqual([res.status, res.corpo], [200, { tenantId: ANTIGA, accessToken: "acesso", refreshToken: "renova" }]);

  assert.deepEqual(em(`/auth/v1/admin/users/${pessoa}`)[0].corpo, { password: SENHA, email_confirm: true, user_metadata: { name: "Pessoa Exemplo" }, app_metadata: { email_provado: EMAIL } });
  const [ficha] = em("/rest/v1/users");
  assert.equal(ficha.url.searchParams.get("on_conflict"), "tenant_id,auth_user_id");
  assert.deepEqual(ficha.corpo, [ANTIGA, NOVA].map((tenant_id) => ({ tenant_id, auth_user_id: pessoa, name: "Pessoa Exemplo", email: EMAIL })));
  const aceite = { auth_user_id: pessoa, tenant_id: ANTIGA, version: LEGAL_VERSION, ip: "203.0.113.7", user_agent: "Navegador", source: "signup" };
  assert.deepEqual(em("/rest/v1/legal_acceptances")[0].corpo, [{ ...aceite, document: "terms" }, { ...aceite, document: "privacy" }]);
  assert.deepEqual(em("/rest/v1/rpc/record_access")[0].corpo, { p_user: pessoa, p_tenant: ANTIGA, p_ip: "203.0.113.7", p_entry: true });

  const { parseSession } = await import("@/lib/auth");
  const sessao = await parseSession(res.cookies.get("dz_session")?.value);
  assert.deepEqual([sessao?.authUserId, sessao?.impersonatedBy], [pessoa, null]);
  assert.equal(res.cookies.get("dz_impersonate")?.value || undefined, undefined, "o aviso da troca do admin ficou no navegador");

  chamadas.length = 0;
  const deNovo = await aceitar(codigo);
  assert.deepEqual([deNovo.status, deNovo.corpo], [401, NAO_VALE]);
  nadaMudou(deNovo);
});

test("Auth ou banco fora do ar: 503, sem sessão, sem e-mail nem código no log, e o mesmo link serve depois", async () => {
  const codigo = convite();
  for (const onde of [
    "GET /auth/v1/admin/users/ID",
    "GET /rest/v1/memberships",
    "GET /rest/v1/legal_acceptances",
    "PUT /auth/v1/admin/users/ID",
    "POST /rest/v1/users",
    "POST /rest/v1/legal_acceptances",
    "POST /auth/v1/token",
  ]) {
    falhas = { [onde]: { status: 500 } };
    logs.length = 0;
    const res = await aceitar(codigo);
    assert.equal(res.status, 503, onde);
    assert.equal(res.cookies.get("dz_session"), undefined, onde);
    assert.ok(logs.length > 0, onde);
    assert.doesNotMatch(logs.join("\n"), /@loja/, onde);
    assert.ok(!logs.join("\n").includes(codigo), onde);
  }
  falhas = {};
  // O aceite que a tentativa anterior já gravou é de depois do convite.
  aceites = [{ auth_user_id: pessoa, accepted_at: new Date(Date.now() + 1000).toISOString() }];
  assert.equal((await aceitar(codigo)).status, 200);
});

test("limite do Auth: 429, e não 'convite não vale'", async () => {
  falhas["POST /auth/v1/token"] = { status: 429, code: "over_request_rate_limit" };
  const res = await aceitar(convite());
  assert.equal(res.status, 429);
  assert.equal(res.cookies.get("dz_session"), undefined);
});
