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
  const emOutraLoja = { impersonatedBy: ADMIN.id, tenantId: OUTRA_LOJA };
  for (const outra of [await signSession(CONVIDADA), await signSession(DONA), await signSession(DONA, deOutroAdmin), await signSession(DONA, emOutraLoja), undefined]) {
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

const semRegistro = { code: "57014", message: "canceling statement due to statement timeout" };
const recusarLogs = () => {
  mundo.recusar = ({ metodo, tabela }) => metodo === "POST" && tabela === "logs" && semRegistro;
};

test("sem registro, a troca não abre: 503 com a frase, e nenhum cookie", async (t: TestContext) => {
  t.mock.method(console, "error", () => {});
  recusarLogs();
  const res = await iniciar({ tenantId: LOJA });
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: "Não deu para registrar a entrada, então ela não aconteceu. Tente de novo." });
  assert.deepEqual(res.headers.getSetCookie(), []);
});

test("o começo, o fim e a recusa ficam na loja da troca", async () => {
  await noNavegador(...doisCookies(await iniciar({ tenantId: OUTRA_LOJA })));
  const cookies = doisCookies(await iniciar({ tenantId: OUTRA_LOJA }));
  mundo.conta = "comum";
  await noNavegador(...cookies);
  assert.deepEqual(
    mundo.logs.map((l) => [l.event, l.tenant_id, l.actor_user_id]),
    ["start", "end", "start", "revoked"].map((e) => [`admin.impersonate.${e}`, OUTRA_LOJA, ADMIN.id]),
  );
});

test("o fim que não grava aparece no log do servidor e devolve o admin do mesmo jeito", async (t: TestContext) => {
  const avisos = t.mock.method(console, "error", () => {});
  const cookies = doisCookies(await iniciar({ tenantId: LOJA }));
  recusarLogs();
  const { volta } = await noNavegador(...cookies);
  assert.equal(volta.status, 200);
  assert.deepEqual(await sessao(volta), [ADMIN.id, null, null]);
  assert.equal(avisos.mock.callCount(), 1);
});

test("a loja apagada no meio da troca não some com o registro do fim: ele vai para a loja da plataforma", async () => {
  const cookies = doisCookies(await iniciar({ tenantId: LOJA }));
  let primeira = true;
  mundo.recusar = ({ metodo, tabela }) => {
    if (metodo !== "POST" || tabela !== "logs" || !primeira) return false;
    primeira = false;
    return { code: "23503", message: 'insert or update on table "logs" violates foreign key constraint "logs_tenant_id_fkey"' };
  };
  const { volta } = await noNavegador(...cookies);
  assert.equal(volta.status, 200);
  const fim = mundo.logs.at(-1);
  assert.deepEqual([fim?.event, fim?.tenant_id, fim?.actor_user_id], ["admin.impersonate.end", "00000000-0000-0000-0000-000000000001", ADMIN.id]);
  assert.deepEqual(fim?.metadata, { admin_user_id: ADMIN.id, tenant_id: LOJA });
});
