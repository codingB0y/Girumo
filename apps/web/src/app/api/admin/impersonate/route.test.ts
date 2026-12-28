import assert from "node:assert/strict";
import { before, test, type TestContext } from "node:test";

import type { NextRequest, NextResponse } from "next/server";

import { ADMIN, servirAdmin } from "@/test/admin-falso";

/** De quem e de qual loja é a sessão que a troca assina. */

const [LOJA, OUTRA_LOJA] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
const DONA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const CONVIDADA = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const aceita = "2026-10-01T00:00:00Z";

const mundo = servirAdmin({
  organizations: [{ id: LOJA, name: "Loja Exemplo" }, { id: OUTRA_LOJA, name: "Segunda Loja Exemplo" }],
  users: [{ id: "u-dona", auth_user_id: DONA }, { id: "u-convidada", auth_user_id: CONVIDADA }],
  memberships: [
    { tenant_id: LOJA, user_id: DONA, role: "owner", accepted_at: aceita },
    { tenant_id: OUTRA_LOJA, user_id: DONA, role: "owner", accepted_at: aceita },
    { tenant_id: LOJA, user_id: CONVIDADA, role: "seller", accepted_at: aceita },
    { tenant_id: OUTRA_LOJA, user_id: CONVIDADA, role: "seller", accepted_at: null },
  ],
  logs: [],
});

let iniciar: (corpo: Record<string, string>) => Promise<NextResponse>;
before(async () => {
  const { POST } = await import("./route");
  iniciar = (corpo) => mundo.comoAdmin(() => POST(new Request("http://girumo.test/api/admin/impersonate", { method: "POST", body: JSON.stringify(corpo) }) as NextRequest));
});

async function sessao(res: NextResponse) {
  const { parseSession, SESSION_COOKIE } = await import("@/lib/auth");
  const claims = await parseSession(res.cookies.get(SESSION_COOKIE)?.value);
  return claims && [claims.authUserId, claims.impersonatedBy, claims.impersonatedTenantId];
}

test("a sessão da troca leva a loja escolhida, também para quem tem duas", async () => {
  for (const tenantId of [LOJA, OUTRA_LOJA]) {
    assert.deepEqual(await sessao(await iniciar({ tenantId })), [DONA, ADMIN.id, tenantId]);
    assert.deepEqual(await sessao(await iniciar({ tenantId, userId: "u-dona" })), [DONA, ADMIN.id, tenantId]);
  }
});

test("a pessoa escolhida precisa ter adesão aceita na loja escolhida", async () => {
  assert.deepEqual(await sessao(await iniciar({ tenantId: LOJA, userId: "u-convidada" })), [CONVIDADA, ADMIN.id, LOJA]);
  const recusa = await iniciar({ tenantId: OUTRA_LOJA, userId: "u-convidada" });
  assert.equal(recusa.status, 404);
  assert.equal(await sessao(recusa), null);
  assert.equal(mundo.logs.length, 1);
});

/** O que a volta e o aviso respondem a um navegador com estes dois cookies. */
async function noNavegador(sessaoDoNavegador: string | undefined, troca: string | undefined) {
  const { NextRequest: Pedido } = await import("next/server");
  const pedir = () => new Pedido("http://girumo.test/api/admin/impersonate", { headers: { cookie: `dz_session=${sessaoDoNavegador}; dz_impersonate=${troca}` } });
  const { DELETE } = await import("./route");
  const { GET } = await import("./status/route");
  const aviso = (await (await GET(pedir())).json()) as { impersonating: boolean };
  const volta = (await mundo.comoAdmin(() => DELETE(pedir()))) as NextResponse;
  return { aviso: aviso.impersonating, volta, gravados: volta.headers.getSetCookie().map((c) => c.split("=")[0]) };
}
const doisCookies = (res: NextResponse) => ["dz_session", "dz_impersonate"].map((nome) => res.cookies.get(nome)?.value) as [string, string];

test("os dois cookies da troca saem com 2 horas", async () => {
  const res = await iniciar({ tenantId: LOJA });
  for (const cookie of res.headers.getSetCookie()) assert.match(cookie, /Max-Age=7200;/);
});

test("quem começou a troca vê o aviso e volta", async () => {
  const { aviso, volta } = await noNavegador(...doisCookies(await iniciar({ tenantId: LOJA })));
  assert.equal(aviso, true);
  assert.equal(volta.status, 200);
  assert.deepEqual(await sessao(volta), [ADMIN.id, null, null]);
});

test("se a sessão deste navegador não é a da troca, não há aviso nem volta, e só o cookie da troca sai", async () => {
  const { signSession } = await import("@/lib/auth");
  const [, daTroca] = doisCookies(await iniciar({ tenantId: LOJA }));
  const deOutroAdmin = { impersonatedBy: CONVIDADA, tenantId: LOJA };
  for (const outra of [await signSession(CONVIDADA), await signSession(DONA), await signSession(DONA, deOutroAdmin), undefined]) {
    const { aviso, volta, gravados } = await noNavegador(outra, daTroca);
    assert.equal(aviso, false);
    assert.equal(volta.status, 403);
    assert.deepEqual(gravados, ["dz_impersonate"]);
    assert.equal(volta.cookies.get("dz_impersonate")?.value, "");
  }
});

test("a troca de mais de 2 horas não mostra o aviso nem volta", async (t: TestContext) => {
  const cookies = doisCookies(await iniciar({ tenantId: LOJA }));
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 121 * 60_000 });
  const { aviso, volta, gravados } = await noNavegador(...cookies);
  t.mock.timers.reset();
  assert.deepEqual([aviso, volta.status, gravados], [false, 400, []]);
});
