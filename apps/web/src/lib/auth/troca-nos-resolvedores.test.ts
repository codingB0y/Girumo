import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test, type TestContext } from "node:test";

import { noPedido } from "@/test/pedido-do-next";
import { filtrar, type Linha } from "@/test/postgrest-filtrante";

/**
 * De quem é o pedido durante a troca do admin, nos dois resolvedores de loja, contra um Supabase de mentira que filtra
 * de verdade. O navegador do admin guarda o token e a loja DELE ao lado do cookie da troca.
 */

const ADMIN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const DONA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OUTRA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const [LOJA_DO_ADMIN, LOJA_ANTIGA, LOJA_NOVA, LOJA_DA_OUTRA] = [1, 2, 3, 4].map((n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`);

const membro = (user_id: string, tenant_id: string, mes: string): Linha => ({
  user_id, tenant_id, role: "owner", modules: [], accepted_at: `2026-${mes}-01T00:00:00Z`, created_at: `2026-${mes}-01T00:00:00Z`,
});
let memberships: Linha[] = [];
let cortes: Linha[] = [];
/** `null`: o banco não responde quem é admin. */
let admins: Linha[] | null = [];

const supabase = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const responder = (status: number, corpo: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(corpo));
    };
    const pessoa = (id: string) => ({ id, aud: "authenticated", email: `${id.slice(0, 4)}@loja.test`, app_metadata: {}, user_metadata: {} });
    // O token do teste é o próprio código da pessoa.
    if (url.pathname === "/auth/v1/user") return responder(200, pessoa(String(req.headers.authorization).replace("Bearer ", "")));
    if (url.pathname.startsWith("/auth/v1/admin/users/")) return responder(200, pessoa(url.pathname.split("/").at(-1) ?? ""));
    if (url.pathname === "/rest/v1/memberships") return responder(200, filtrar(memberships, url));
    if (url.pathname === "/rest/v1/session_revocations") return responder(200, filtrar(cortes, url));
    if (url.pathname === "/rest/v1/platform_admins" && admins) return responder(200, filtrar(admins, url));
    if (url.pathname === "/rest/v1/rpc/record_access") return responder(200, null);
    responder(500, { message: `inesperado: ${url.pathname}` });
  });
});

let auth: typeof import("@/lib/auth");

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-do-falso";
  process.env.SUPABASE_ANON_KEY = "anon-do-falso";
  process.env.AUTH_SECRET ??= "segredo-do-teste";
  auth = await import("@/lib/auth");
});
after(() => {
  supabase.closeAllConnections();
  supabase.close();
});
beforeEach(() => {
  cortes = [];
  admins = [{ auth_user_id: ADMIN }];
  memberships = [membro(ADMIN, LOJA_DO_ADMIN, "01"), membro(DONA, LOJA_ANTIGA, "02"), membro(DONA, LOJA_NOVA, "03"), membro(OUTRA, LOJA_DA_OUTRA, "04")];
});

const troca = (tenantId = LOJA_NOVA) => auth.signSession(DONA, { impersonatedBy: ADMIN, tenantId });

type Pedido = { sessao?: string; token?: string; loja?: string };
type Resposta = { pessoa: string | null; loja: string | null; status: number; cookies: string[] };

function pedido({ sessao, token, loja }: Pedido): Request {
  const headers = new Headers();
  if (sessao) headers.set("cookie", `dz_session=${sessao}; dz_impersonate=qualquer`);
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (loja) headers.set("x-tenant-id", loja);
  return new Request("http://girumo.test/api/groups", { headers });
}

async function peloContexto(p: Pedido): Promise<Resposta> {
  const { cookies } = await import("next/headers");
  const { getTenantContext } = await import("@/lib/supabase/tenant-context");
  const req = pedido(p);
  const { r } = await noPedido(req.headers, async () => {
    const [ctx, status] = await getTenantContext(req).then((c) => [c, 200] as const, (e: Response) => [null, e.status] as const);
    return { pessoa: ctx?.authUserId ?? null, loja: ctx?.tenantId ?? null, status, cookies: (await cookies()).getAll().map((c) => c.name) };
  });
  return r;
}

async function peloCookie(p: Pedido): Promise<string | null> {
  const { resolveSessionTenantId } = await import("@/lib/session-tenant");
  const req = pedido(p);
  return (await noPedido(req.headers, () => resolveSessionTenantId(req))).r;
}

const OS_DOIS = ["dz_session", "dz_impersonate"];

test("na troca, o token e a loja guardada do admin não valem: a pessoa e a loja são as da troca", async () => {
  const p = { sessao: await troca(), token: ADMIN, loja: LOJA_DO_ADMIN };
  assert.deepEqual(await peloContexto(p), { pessoa: DONA, loja: LOJA_NOVA, status: 200, cookies: OS_DOIS });
  assert.equal(await peloCookie(p), LOJA_NOVA);
});

test("na troca, só com o cookie, a loja guardada do admin não vale, nem a outra loja da mesma dona", async () => {
  for (const loja of [undefined, LOJA_DO_ADMIN, LOJA_ANTIGA]) {
    const p = { sessao: await troca(), loja };
    assert.deepEqual(await peloContexto(p), { pessoa: DONA, loja: LOJA_NOVA, status: 200, cookies: OS_DOIS });
    assert.equal(await peloCookie(p), LOJA_NOVA);
  }
});

test("a troca encerrada não vira a loja do admin: 401, e os dois cookies saem", async () => {
  for (const quem of [ADMIN, DONA]) {
    cortes = [{ auth_user_id: quem, revoked_before: new Date(Date.now() + 60_000).toISOString() }];
    const p = { sessao: await troca(), token: ADMIN, loja: LOJA_DO_ADMIN };
    assert.deepEqual(await peloContexto(p), { pessoa: null, loja: null, status: 401, cookies: [] });
    assert.equal(await peloCookie(p), null);
  }
});

/** A troca assinada há tantos minutos. */
async function trocaDe(t: TestContext, minutos: number): Promise<string> {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() - minutos * 60_000 });
  const sessao = await troca();
  t.mock.timers.reset();
  return sessao;
}

test("a troca vale 2 horas; a sessão da própria pessoa, 30 dias", async (t) => {
  assert.equal((await peloContexto({ sessao: await trocaDe(t, 119) })).loja, LOJA_NOVA);
  assert.equal((await peloContexto({ sessao: await trocaDe(t, 121) })).status, 401);
  assert.equal(await auth.verifySession(await trocaDe(t, 121)), null);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() - 29 * 24 * 60 * 60_000 });
  const daDona = await auth.signSession(DONA);
  t.mock.timers.reset();
  assert.equal((await peloContexto({ sessao: daDona })).loja, LOJA_ANTIGA);
});

test("quem deixou de ser admin perde a troca na próxima chamada, e sem resposta do banco ela também não abre", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const agora of [[], null]) {
    admins = agora;
    const p = { sessao: await troca(), token: ADMIN };
    assert.deepEqual(await peloContexto(p), { pessoa: null, loja: null, status: 401, cookies: [] });
    assert.equal(await peloCookie(p), null);
    assert.equal((await peloContexto({ sessao: await auth.signSession(DONA) })).loja, LOJA_ANTIGA);
  }
});

test("a troca vencida também não vira a loja do admin", async (t) => {
  const sessao = await trocaDe(t, 121);
  const p = { sessao, token: ADMIN, loja: LOJA_DO_ADMIN };
  assert.deepEqual(await peloContexto(p), { pessoa: null, loja: null, status: 401, cookies: [] });
  assert.equal(await peloCookie(p), null);
});

test("a troca sem loja, de antes desta regra, está encerrada", async () => {
  const sessao = await auth.signImpersonate({ sub: DONA, iat: Date.now(), imp: ADMIN });
  assert.equal((await peloContexto({ sessao, token: ADMIN })).status, 401);
  assert.equal((await peloContexto({ sessao })).status, 401);
  assert.equal(await peloCookie({ sessao }), null);
});

test("a pessoa que saiu da loja da troca no meio: recusa, e não a outra loja dela", async () => {
  memberships = memberships.filter((m) => m.tenant_id !== LOJA_NOVA);
  const p = { sessao: await troca(), token: ADMIN };
  assert.equal((await peloContexto(p)).status, 403);
  assert.equal(await peloCookie(p), null);
});

test("o token de outra pessoa vale por ela, e nunca abre a loja da troca", async () => {
  assert.deepEqual(await peloContexto({ sessao: await troca(), token: OUTRA, loja: LOJA_DA_OUTRA }), {
    pessoa: OUTRA, loja: LOJA_DA_OUTRA, status: 200, cookies: OS_DOIS,
  });
  assert.equal((await peloContexto({ sessao: await troca(), token: OUTRA, loja: LOJA_NOVA })).status, 403);
  // Este resolvedor nunca leu o token: quem vale é o cookie, sempre na loja da troca.
  assert.equal(await peloCookie({ sessao: await troca(), token: OUTRA, loja: LOJA_DA_OUTRA }), LOJA_NOVA);
});

test("sem troca, igual a antes: o token vem primeiro, e a loja pedida vale entre as da pessoa", async () => {
  const sessao = await auth.signSession(DONA);
  assert.equal((await peloContexto({ sessao })).loja, LOJA_ANTIGA);
  assert.equal((await peloContexto({ sessao, loja: LOJA_NOVA })).loja, LOJA_NOVA);
  assert.equal((await peloContexto({ sessao, loja: LOJA_DO_ADMIN })).status, 403);
  assert.deepEqual(await peloContexto({ sessao, token: ADMIN }), { pessoa: ADMIN, loja: LOJA_DO_ADMIN, status: 200, cookies: OS_DOIS });
  assert.equal(await peloCookie({ sessao }), LOJA_ANTIGA);
  assert.equal(await peloCookie({ sessao, loja: LOJA_NOVA }), LOJA_NOVA);
});

test("quem fez: o admin na troca, pelos dois caminhos do painel; fora dela, a própria pessoa", async () => {
  const { getTenantContext } = await import("@/lib/supabase/tenant-context");
  const { getRouteTenantContext } = await import("@/lib/route-tenant-context");
  const quemFez = async (p: Pedido) => {
    const req = pedido(p);
    const { r } = await noPedido(req.headers, async () => [await getTenantContext(req), await getRouteTenantContext(req, { allowEngine: false })]);
    return r.map((c) => [c.authUserId, c.actorUserId]);
  };
  const nosDois = (pessoa: string, autor: string) => [[pessoa, autor], [pessoa, autor]];
  const [daTroca, daDona] = [await troca(), await auth.signSession(DONA)];
  assert.deepEqual(await quemFez({ sessao: daTroca }), nosDois(DONA, ADMIN));
  assert.deepEqual(await quemFez({ sessao: daTroca, token: ADMIN }), nosDois(DONA, ADMIN));
  assert.deepEqual(await quemFez({ sessao: daDona }), nosDois(DONA, DONA));
  assert.deepEqual(await quemFez({ token: DONA }), nosDois(DONA, DONA));
  // O token de outra pessoa vale por ela: o cookie da troca ao lado não a transforma no admin.
  assert.deepEqual(await quemFez({ sessao: daTroca, token: OUTRA }), nosDois(OUTRA, OUTRA));
});
