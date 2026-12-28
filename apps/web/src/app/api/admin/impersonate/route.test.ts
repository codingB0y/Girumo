import assert from "node:assert/strict";
import { before, test } from "node:test";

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
