import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

import { ADMIN, servirAdmin } from "@/test/admin-falso";
import type { Linha } from "@/test/postgrest-filtrante";
import { servirResend } from "@/test/resend-falso";

const LOJA = "11111111-1111-4111-8111-111111111111";
const ANTIGA = "44444444-4444-4444-8444-444444444444";
const ID = "33333333-3333-4333-8333-333333333333";
const EMAIL = "pessoa@loja.test";
const adesao = (tenant_id: string, dia: string, extra: Linha = {}): Linha => ({ tenant_id, user_id: ID, role: "owner", accepted_at: `2026-12-${dia}T00:00:00Z`, created_at: `2026-12-${dia}T00:00:00Z`, ...extra });
const tabelas: Record<string, Linha[]> = {
  organizations: [{ id: LOJA, name: "Loja Exemplo" }, { id: ANTIGA, name: "Loja Antiga" }],
  memberships: [], legal_acceptances: [], logs: [],
};
const mundo = servirAdmin(tabelas);
const resend = servirResend();
beforeEach(() => {
  tabelas.memberships = [adesao(LOJA, "10")];
  tabelas.legal_acceptances = [];
  mundo.logins.push({ id: ID, email: EMAIL });
  mock.method(console, "error", () => {});
});

async function mandar(id = LOJA) {
  const { NextRequest } = await import("next/server");
  const { POST } = await import("./route");
  const res = await mundo.comoAdmin(() => POST(new NextRequest(`http://girumo.test/api/admin/tenants/${id}/owner-invite`, { method: "POST" }), { params: Promise.resolve({ id }) }));
  const texto = await res.text();
  assert.doesNotMatch(texto, /codigo=|accept-invite|@/, "a resposta leva o link ou o e-mail");
  return { status: res.status, corpo: JSON.parse(texto) as { error?: string; message?: string } };
}
const auditoria = () => mundo.logs.filter((l) => l.event === "admin.owner.invite");

test("quem nunca entrou recebe o convite, e o log diz qual admin mandou, sem e-mail nem código", async () => {
  assert.deepEqual(await mandar(), { status: 200, corpo: { message: "O convite foi para o e-mail da pessoa." } });
  assert.equal(resend.emails[0].to, EMAIL);
  assert.match(resend.emails[0].html, /Loja Exemplo[\s\S]*\/accept-invite#codigo=/);
  const [linha] = auditoria();
  assert.deepEqual([linha.actor_user_id, linha.tenant_id], [ADMIN.id, LOJA]);
  assert.doesNotMatch(JSON.stringify(linha), /@|codigo/);
});

test("quem já entrou, loja sem dono e convite de equipe pendente: 409, e nada sai", async () => {
  mundo.logins[0].last_sign_in_at = "2026-12-20T00:00:00Z";
  assert.equal((await mandar()).status, 409);
  mundo.logins[0].last_sign_in_at = undefined;
  tabelas.legal_acceptances = [{ auth_user_id: ID, accepted_at: "2026-12-01T00:00:00Z" }];
  assert.equal((await mandar()).status, 409);
  tabelas.legal_acceptances = [];
  for (const memberships of [[], [adesao(LOJA, "10", { role: "operator" })], [adesao(LOJA, "10", { accepted_at: null })], [adesao(ANTIGA, "10")]]) {
    tabelas.memberships = memberships;
    assert.equal((await mandar()).status, 409);
  }
  assert.deepEqual([resend.emails, auditoria()], [[], []]);
});

test("com duas lojas, o e-mail fala da que o painel abre", async () => {
  tabelas.memberships = [adesao(LOJA, "10"), adesao(ANTIGA, "01")];
  assert.match((await mandar()).corpo.message!, /a mais antiga/);
  assert.match(resend.emails[0].html, /Loja Antiga/);
});

test("o e-mail não saiu, ou o banco não respondeu: 503, e o log não diz que mandou", async () => {
  resend.recusa = true;
  assert.deepEqual(await mandar(), { status: 503, corpo: { error: "O convite não saiu. Espere um pouco e tente de novo." } });
  resend.recusa = false;
  mundo.recusar = ({ tabela }) => tabela === "memberships" && { code: "XX000", message: "fora" };
  assert.equal((await mandar()).status, 503);
  assert.deepEqual([resend.emails, auditoria()], [[], []]);
});

test("quem não é admin: 401; endereço que não é de loja: 404", async () => {
  assert.equal((await mandar("nao-e-uuid")).status, 404);
  mundo.conta = "comum";
  assert.equal((await mandar()).status, 401);
  assert.deepEqual(resend.emails, []);
});
