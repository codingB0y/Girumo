import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join, sep } from "node:path";
import { after, before, beforeEach, test, type TestContext } from "node:test";

import { LEGAL_VERSION } from "@/lib/legal";
import { noPedido } from "@/test/pedido-do-next";
import { filtrar, type Linha } from "@/test/postgrest-filtrante";

/**
 * Cada porta de entrada, e o uso com a sessão aberta, contra um Supabase de mentira: o que chega em `record_access`, e que nada
 * disso segura a pessoa. Quem garante um registro por dia é o banco: infra/tests/registros-de-acesso-check.sql.
 */

const PESSOA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const VENDEDORA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADMIN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const LOJA = "11111111-1111-4111-8111-111111111111";
const LOJA_NOVA = "22222222-2222-4222-8222-222222222222";
const CONVITE = "33333333-3333-4333-8333-333333333333";
const EMAIL = "dona@loja.test";
const SENHA = "a-senha-certa";
const membro = { id: "m1", tenant_id: LOJA, user_id: PESSOA, role: "owner", modules: [], accepted_at: "2026-10-01T00:00:00Z", created_at: "2026-10-01T00:00:00Z" };
const convite = { ...membro, id: CONVITE, user_id: null, role: "seller", accepted_at: null, invited_email: EMAIL };

/** O que chegou em `record_access`, na ordem. */
const gravados: unknown[] = [];
/** Quantas vezes o Supabase foi chamado, para qualquer coisa. */
let chamadas = 0;
let banco: Record<string, Linha[]>;
let contaExiste: boolean;
/** A tabela que o banco não consegue ler. */
let foraDoAr: string;
/** Como o banco responde ao registro. Mudo: a conexão fica aberta, sem resposta. */
let registro: 200 | 500 | "mudo";

function responder(metodo: string, url: URL, corpo: unknown): { status: number; corpo: unknown } {
  const caminho = url.pathname.replace("/rest/v1/", "");
  const pessoa = { id: PESSOA, email: EMAIL, aud: "authenticated", app_metadata: {}, user_metadata: {}, identities: [{ provider: "google", identity_data: { email: EMAIL } }] };
  if (caminho === "rpc/record_access") return { status: Number(registro), corpo: registro === 200 ? null : { message: "banco fora" } };
  if (caminho === "/auth/v1/token") {
    if ((corpo as Linha).password !== SENHA) return { status: 400, corpo: { error_code: "invalid_credentials", msg: "não confere" } };
    return { status: 200, corpo: { access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, user: pessoa } };
  }
  if (caminho === "/auth/v1/user" || caminho === "/auth/v1/admin/users") return { status: 200, corpo: pessoa };
  if (caminho.startsWith("/auth/v1/admin/users/")) return contaExiste ? { status: 200, corpo: pessoa } : { status: 404, corpo: { error_code: "user_not_found", msg: "não existe" } };
  if (caminho === foraDoAr) return { status: 500, corpo: { message: "fora" } };
  if (metodo !== "POST") {
    // O convite é procurado sem diferenciar maiúscula; aqui o e-mail já chega igual.
    const achadas = filtrar(banco[caminho] ?? [], new URL(url.href.replace("=ilike.", "=eq.")));
    return { status: 200, corpo: achadas };
  }
  return { status: 201, corpo: [corpo].flat().map((l) => ({ id: caminho === "organizations" ? LOJA_NOVA : randomUUID(), ...(l as Linha) })) };
}

const supabase = createServer((req, res) => {
  chamadas += 1;
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const pedido = bruto ? JSON.parse(bruto) : undefined;
    if (url.pathname.endsWith("/record_access")) {
      gravados.push(pedido);
      if (registro === "mudo") return;
    }
    const { status, corpo } = responder(req.method ?? "", url, pedido);
    const umSo = Array.isArray(corpo) && String(req.headers.accept).includes("vnd.pgrst.object");
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(umSo ? corpo[0] : corpo));
  });
});

type Rota = (req: Request) => Promise<Response>;
let rotas: Record<"login" | "signup" | "oauth-complete", Rota>;
let auth: typeof import("@/lib/auth");
let resolvedor: typeof import("@/lib/supabase/tenant-context");
let resolvedorDoCookie: typeof import("@/lib/session-tenant");
let guarda: typeof import("@/lib/admin-guard");
let modulo: typeof import("./registro-de-acesso");

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-do-falso";
  process.env.SUPABASE_ANON_KEY = "anon-do-falso";
  process.env.AUTH_SECRET ??= "segredo-do-teste";

  rotas = {
    login: (await import("@/app/api/auth/login/route")).POST,
    signup: (await import("@/app/api/auth/signup/route")).POST,
    "oauth-complete": (await import("@/app/api/auth/oauth-complete/route")).POST,
  };
  auth = await import("@/lib/auth");
  resolvedor = await import("@/lib/supabase/tenant-context");
  resolvedorDoCookie = await import("@/lib/session-tenant");
  guarda = await import("@/lib/admin-guard");
  modulo = await import("./registro-de-acesso");
});
after(() => {
  supabase.closeAllConnections();
  supabase.close();
});
beforeEach(() => {
  gravados.length = 0;
  chamadas = 0;
  banco = { memberships: [membro], platform_admins: [{ auth_user_id: ADMIN }] };
  contaExiste = true;
  foraDoAr = "";
  registro = 200;
});

/** O IP de cada teste é dele: o que já foi gravado hoje fica na memória da instância. */
let ultimoIp = 0;
const novoIp = () => `203.0.113.${(ultimoIp += 1)}`;
const doLog = (erros: { mock: { calls: { arguments: unknown[] }[] } }) => erros.mock.calls.map((c) => c.arguments.join(" ")).filter((linha) => linha.startsWith("[acesso]"));
const calar = (t: TestContext) => t.mock.method(console, "error", () => {});

/** Os cookies que a última entrada deixou neste navegador. */
let cookiesDepois: string[] = [];
async function entrar(porta: keyof typeof rotas, corpo: object, ip: string | null, origem: Record<string, string> = {}): Promise<Response> {
  const headers = new Headers({ authorization: "Bearer token-do-google", "user-agent": "O navegador da pessoa", ...origem });
  // Como a Vercel manda: o de quem pediu vem primeiro.
  if (ip) headers.set("x-forwarded-for", `${ip}, 10.0.0.1`);
  const req = new Request(`http://girumo.test/api/auth/${porta}`, { method: "POST", headers, body: JSON.stringify(corpo) });
  const { cookies } = await import("next/headers");
  const { r } = await noPedido(headers, async () => {
    const resposta = await rotas[porta](req);
    cookiesDepois = (await cookies()).getAll().map((c) => c.name);
    return resposta;
  });
  return r;
}
const cadastro = { name: "Dona Exemplo", email: EMAIL, password: SENHA, legalVersion: LEGAL_VERSION };

for (const [nome, porta, corpo, memberships, loja, status] of [
  ["senha", "login", { email: EMAIL, password: SENHA }, [membro], LOJA, 200],
  ["senha, sem loja", "login", { email: EMAIL, password: SENHA }, [], null, 200],
  ["cadastro", "signup", cadastro, [], LOJA_NOVA, 201],
  ["cadastro pelo convite", "signup", { ...cadastro, inviteId: CONVITE }, [convite], LOJA, 201],
  ["Google, com conta", "oauth-complete", {}, [membro], LOJA, 200],
  ["Google, pelo convite", "oauth-complete", { legalVersion: LEGAL_VERSION }, [convite], LOJA, 200],
  ["Google, primeiro acesso", "oauth-complete", { legalVersion: LEGAL_VERSION }, [], LOJA_NOVA, 201],
] as const) {
  test(`${nome}: tira o aviso de uma troca de antes`, async () => {
    banco = { memberships: [...memberships] };
    assert.equal((await entrar(porta, corpo, novoIp(), { cookie: "dz_session=velha; dz_impersonate=do-admin; outro=fica" })).status, status);
    assert.deepEqual(cookiesDepois.sort(), ["dz_session", "outro"]);
  });
  test(`${nome}: grava só a pessoa, a loja e o IP, e se o banco não gravar ela entra do mesmo jeito`, async (t) => {
    const erros = calar(t);
    const ip = novoIp();
    for (registro of [200, 500] as const) {
      banco = { memberships: [...memberships] };
      gravados.length = 0;
      const r = await entrar(porta, corpo, ip);
      assert.equal(r.status, status, await r.clone().text());
      assert.deepEqual(gravados, [{ p_user: PESSOA, p_tenant: loja, p_ip: ip, p_entry: true }]);
    }
    assert.deepEqual(doLog(erros), [`[acesso] entrada de ${PESSOA} sem registro: banco fora`]);
  });
}

test("sem IP, com IP que não é IP ou com o banco mudo, a pessoa entra do mesmo jeito, e o log diz por quê", async (t) => {
  const erros = calar(t);
  const prazo = AbortSignal.timeout.bind(AbortSignal);
  const prazos = t.mock.method(AbortSignal, "timeout", () => prazo(20));
  const senha = { email: EMAIL, password: SENHA };
  for (const ip of [null, "desconhecido", "fe80::1%eth0"]) assert.equal((await entrar("login", senha, ip)).status, 200);
  assert.deepEqual(gravados, []);
  registro = "mudo";
  assert.equal((await entrar("login", senha, novoIp())).status, 200);
  assert.deepEqual(prazos.mock.calls.map((c) => c.arguments), [[3000]]);
  const [semIp, naoEIp, comZona, mudo] = doLog(erros);
  assert.deepEqual([semIp, naoEIp, comZona], Array(3).fill(`[acesso] entrada de ${PESSOA} sem registro: o pedido chegou sem IP`));
  assert.match(mudo, /sem registro: .*timeout/i);
});

test("senha errada não é entrada", async () => {
  assert.equal((await entrar("login", { email: EMAIL, password: "outra" }, novoIp())).status, 401);
  assert.deepEqual(gravados, []);
});

for (const [porta, corpo, memberships, status] of [
  ["login", { email: EMAIL, password: SENHA }, [membro], 200],
  ["signup", cadastro, [], 201],
] as const) {
  test(`${porta}: pedido de outro site é 403, sem falar com o Supabase, sem sessão e sem registro; do próprio site ou sem cabeçalho, entra`, async (t) => {
    t.mock.method(console, "warn", () => {});
    const sessoes = t.mock.method(crypto.subtle, "sign");
    banco = { memberships: [...memberships] };
    for (const origem of [{ "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, { origin: "https://outro.test" }, { origin: "null" }] as Record<string, string>[]) {
      const r = await entrar(porta, corpo, novoIp(), { host: "girumo.test", ...origem });
      assert.equal(r.status, 403, JSON.stringify(origem));
      assert.match(((await r.json()) as { error: string }).error, /outro site/);
    }
    assert.deepEqual([chamadas, sessoes.mock.callCount(), gravados], [0, 0, []]);

    for (const origem of [{ "sec-fetch-site": "same-origin", origin: "https://girumo.test" }, { origin: "https://girumo.test" }, {}] as Record<string, string>[]) {
      banco = { memberships: [...memberships] };
      gravados.length = 0;
      assert.equal((await entrar(porta, corpo, novoIp(), { host: "girumo.test", ...origem })).status, status, JSON.stringify(origem));
      assert.equal(gravados.length, 1);
    }
    assert.equal(sessoes.mock.callCount(), 3);
  });
}

test("toda rota que abre uma sessão grava a entrada", () => {
  const raiz = join(process.cwd(), "src");
  const semRegistro = readdirSync(raiz, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.ts$/.test(f) && !f.startsWith("test"))
    .map((f) => [f.split(sep).join("/"), readFileSync(join(raiz, f), "utf8")])
    .filter(([, texto]) => /await signSession\(/.test(texto) && !/await registrarEntrada\(/.test(texto))
    .map(([f]) => f);
  // No lugar da pessoa, o admin já estava dentro: o acesso dele entra como uso. Trocar a senha só renova o cookie.
  assert.deepEqual(semRegistro.sort(), ["app/api/admin/impersonate/route.ts", "app/api/auth/account/route.ts"]);
});

const peloContexto = (req: Request): Promise<string | number | null> =>
  resolvedor.getTenantContext(req).then((ctx) => ctx.tenantId, (e: unknown) => (e instanceof Response ? e.status : Promise.reject(e)));
/** Uma chamada do painel. Devolve a loja, ou o status da recusa, e quantos registros saíram antes da resposta. */
async function usar(headers: Record<string, string>, caminho = "/api/groups", resolver = peloContexto): Promise<{ r: string | number | null; antes: number }> {
  const req = new Request(`http://girumo.test${caminho}`, { headers });
  const { r, depois } = await noPedido(req.headers, () => resolver(req));
  const antes = gravados.length;
  await depois();
  return { r, antes };
}
const comCookie = async (ip: string, { quem = PESSOA, impersonatedBy }: { quem?: string; impersonatedBy?: string } = {}) => ({
  "x-forwarded-for": ip,
  cookie: `${auth.SESSION_COOKIE}=${await auth.signSession(quem, impersonatedBy ? { impersonatedBy, tenantId: LOJA } : null)}`,
});
const uso = (p_ip: string, p_user = PESSOA, p_tenant: string | null = LOJA) => ({ p_user, p_tenant, p_ip, p_entry: false });

test("a sessão já aberta grava um uso por IP no dia de Brasília, sem fazer a resposta esperar; se não gravou, a próxima chamada tenta de novo", async (t) => {
  const quaseMeiaNoite = Date.parse("2027-01-10T23:59:00-03:00");
  t.mock.timers.enable({ apis: ["Date"], now: quaseMeiaNoite });
  const erros = calar(t);
  const [ip, outro] = [novoIp(), novoIp()];
  const daqui = await comCookie(ip);
  registro = 500;
  assert.deepEqual(await usar(daqui), { r: LOJA, antes: 0 });
  assert.deepEqual(doLog(erros), [`[acesso] uso de ${PESSOA} sem registro: banco fora`]);
  registro = 200;
  await usar(daqui);
  await usar(daqui);
  assert.deepEqual(gravados, [uso(ip), uso(ip)]);
  // O app do celular manda o token no lugar do cookie.
  await usar({ "x-forwarded-for": outro, authorization: "Bearer token" });
  assert.deepEqual(gravados.slice(2), [uso(outro)]);

  t.mock.timers.setTime(quaseMeiaNoite + 120_000);
  await usar(daqui);
  assert.deepEqual(gravados.slice(3), [uso(ip)]);
});

test("quem não tem loja, ou não pode abrir a tela, também acessou, e duas pessoas no mesmo Wi-Fi são dois registros", async () => {
  banco.memberships = [{ ...membro, user_id: VENDEDORA, role: "seller" }];
  const ip = novoIp();
  assert.equal((await usar(await comCookie(ip))).r, 403);
  assert.equal((await usar(await comCookie(ip, { quem: VENDEDORA }), "/api/billing/portal")).r, 403);
  assert.deepEqual(gravados, [uso(ip, PESSOA, null), uso(ip, VENDEDORA)]);
});

test("sem saber a loja, porque a consulta falhou ou porque a pedida não é dela, nada é gravado com a errada: a próxima chamada grava com a certa", async () => {
  const ip = novoIp();
  const daqui = await comCookie(ip);
  foraDoAr = "memberships";
  assert.equal((await usar(daqui)).r, 403);
  foraDoAr = "";
  // O navegador guarda a última loja, e a pessoa pode ter saído dela.
  assert.equal((await usar({ ...daqui, "x-tenant-id": LOJA_NOVA })).r, 403);
  assert.deepEqual(gravados, []);
  await usar(daqui);
  assert.deepEqual(gravados, [uso(ip)]);
});

test("a rota que lê a sessão sem getTenantContext também grava o uso, na loja pedida", async () => {
  banco.memberships.push({ ...membro, tenant_id: LOJA_NOVA, created_at: "2026-11-01T00:00:00Z" });
  const [ip, doAdmin] = [novoIp(), novoIp()];
  const pedir = async (headers: Record<string, string>) => (await usar(headers, "/api/broadcasts", resolvedorDoCookie.resolveSessionTenantId)).r;
  assert.equal(await pedir({ ...(await comCookie(ip)), "x-tenant-id": LOJA_NOVA }), LOJA_NOVA);
  assert.equal(await pedir(await comCookie(doAdmin, { impersonatedBy: ADMIN })), LOJA);
  assert.equal(await pedir({ "x-forwarded-for": novoIp() }), null);
  assert.deepEqual(gravados, [uso(ip, PESSOA, LOJA_NOVA), uso(doAdmin, ADMIN)]);
});

test("um admin da Girumo no lugar da pessoa: o acesso é dele, e o dela, do mesmo IP, continua valendo", async () => {
  const ip = novoIp();
  assert.equal((await usar(await comCookie(ip, { impersonatedBy: ADMIN }))).r, LOJA);
  await usar(await comCookie(ip));
  assert.deepEqual(gravados, [uso(ip, ADMIN), uso(ip)]);
});

test("não é acesso da pessoa: cookie forjado, sessão encerrada e conta apagada", async () => {
  const ip = novoIp();
  // Quem forja a marca não some do registro, nem o põe no nome de outro: ela só vale assinada.
  const [corpo, assinatura] = (await auth.signSession(PESSOA)).split(".");
  const forjado = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(corpo, "base64url").toString()), imp: ADMIN })).toString("base64url");
  assert.equal((await usar({ "x-forwarded-for": ip, cookie: `${auth.SESSION_COOKIE}=${forjado}.${assinatura}` })).r, 401);
  banco.session_revocations = [{ auth_user_id: PESSOA, revoked_before: new Date(Date.now() + 60_000).toISOString() }];
  assert.equal((await usar(await comCookie(ip))).r, 401);
  banco = {};
  contaExiste = false;
  assert.equal((await usar(await comCookie(ip))).r, 403);
  assert.deepEqual(gravados, []);
});

test("o cookie dz_impersonate ao lado, que qualquer pessoa pode inventar, não esconde o acesso dela", async () => {
  const daqui = await comCookie(novoIp());
  await usar({ ...daqui, cookie: `${daqui.cookie}; dz_impersonate=inventado` });
  assert.equal(gravados.length, 1);
});

test("quem usa só o /admin também fica registrado, sem loja; no lugar de outro admin, ele nem abre", async () => {
  banco.platform_admins = [{ auth_user_id: PESSOA, email: EMAIL }];
  const ip = novoIp();
  const abrir = async (opcoes?: { impersonatedBy: string }) => {
    const { r, depois } = await noPedido(new Headers(await comCookie(ip, opcoes)), () => guarda.getAdminContext());
    await depois();
    return r?.authUserId;
  };
  assert.equal(await abrir({ impersonatedBy: ADMIN }), undefined);
  assert.deepEqual(gravados, []);
  assert.equal(await abrir(), PESSOA);
  assert.deepEqual(gravados, [uso(ip, PESSOA, null)]);
});

test("fora de um pedido do Next o uso não grava, e não derruba quem chamou", async (t) => {
  const erros = calar(t);
  modulo.registrarUso({ authUserId: PESSOA, tenantId: LOJA, headers: new Headers({ "x-forwarded-for": novoIp() }) });
  assert.deepEqual(gravados, []);
  assert.match(doLog(erros)[0], /uso de .* sem registro: .*request scope/);
});
