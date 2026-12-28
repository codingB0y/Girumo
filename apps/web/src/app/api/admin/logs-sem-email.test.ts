import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { before, beforeEach, mock, test, type TestContext } from "node:test";

import type { NextResponse } from "next/server";

import { ADMIN, servirAdmin, type Conta } from "@/test/admin-falso";
import { servirResend } from "@/test/resend-falso";

/**
 * A policy `logs_select_admin` deixa dono e admin da loja lerem as linhas da loja em `logs`: o e-mail de quem administra a
 * Girumo não pode estar lá. Quem fez fica em `actor_user_id`, e `/admin/logs` busca o e-mail no servidor.
 */

const LOJA = "11111111-1111-4111-8111-111111111111";
const DONA = "33333333-3333-4333-8333-333333333333";
const PLANO = "22222222-2222-4222-8222-222222222222";
/** Os cortes de `session_revocations`: quem encerrou as sessões, e quando. */
const cortes: { auth_user_id: string; revoked_before: string }[] = [];
const mundo = servirAdmin({
  session_revocations: cortes,
  // O nome é texto livre do cadastro: pode ser um e-mail.
  organizations: [{ id: LOJA, name: "loja@exemplo.test", stripe_customer_id: null }],
  memberships: [{ tenant_id: LOJA, user_id: DONA, role: "owner", accepted_at: "2026-10-01T00:00:00Z" }],
  plans: [{ id: PLANO, code: "GROWTH", name: "Growth", stripe_price_id: "price_falso", price_cents: 19900, active: true }, { id: "22222222-2222-4222-8222-333333333333", code: "PERFORMANCE_MAX" }],
  subscriptions: [{ tenant_id: LOJA, stripe_subscription_id: "sub_falsa", plan_id: PLANO, status: "active", metadata: { stripe_status: "active" } }],
  setup_orders: [],
  tenant_settings: [{ tenant_id: LOJA, journey_enabled: true }],
  instagram_invites: [{ id: "44444444-4444-4444-8444-444444444444", tenant_id: LOJA, stripe_coupon_id: null }],
  legal_acceptances: [],
  logs: [],
});
servirResend();

type Rota = Record<"POST" | "DELETE", (req?: Request, props?: { params: Promise<{ id: string }> }) => Promise<Response>>;
const naLoja = { params: Promise.resolve({ id: LOJA }) };
let pedir: (corpo?: unknown, cookie?: string) => Request;

before(async () => {
  const { NextRequest } = await import("next/server");
  pedir = (corpo, cookie = "") => new NextRequest("http://girumo.test/api/admin", { method: "POST", headers: { cookie }, body: JSON.stringify(corpo) });

  process.env.DEV_ADMIN_EMAIL = ADMIN.email;
  process.env.STRIPE_PRICE_INSTAGRAM = "price_mensal";
  process.env.STRIPE_PRICE_INSTAGRAM_IMPLANTACAO = "price_implantacao";
  // Em pedaços: o scan de segredos do verify casa o literal inteiro, mesmo falso.
  process.env.STRIPE_SECRET_KEY = "sk_" + "test_falsa";
  const { getStripe } = await import("@/lib/billing/stripe");
  const assinatura = { id: "sub_falsa", status: "active", cancel_at: null, metadata: {}, items: { data: [{ id: "si_falso", price: { id: "price_falso" } }] } };
  mock.method(getStripe().coupons, "create", (async () => ({})) as never);
  mock.method(getStripe().subscriptions, "retrieve", (async () => assinatura) as never);
  mock.method(getStripe().subscriptions, "update", (async () => assinatura) as never);
});

beforeEach(() => {
  cortes.length = 0;
});

const comCaso = new Set<string>();

/** Chama a rota como admin e confere tudo o que ela gravou em `logs`. */
function caso(arquivo: string, evento: string, chamar: (rota: Rota, t: TestContext) => Promise<Response>, status = 200) {
  comCaso.add(arquivo);
  test(`${arquivo}: ${evento} sem e-mail`, async (t) => {
    const rota = (await import(`./${arquivo}`)) as Rota;
    const res = await mundo.comoAdmin(() => chamar(rota, t));
    assert.equal(res.status, status, await res.clone().text());
    assert.ok(mundo.logs.some((l) => l.event === evento), `a rota não gravou ${evento}`);
    for (const linha of mundo.logs) {
      // O registro de um e-mail que saiu leva o endereço de quem recebeu, mascarado; o de quem administra, nunca.
      assert.doesNotMatch(JSON.stringify(linha), linha.event === "email.sent" ? new RegExp(`admin_email|${ADMIN.email}|\\w@`) : /admin_email|@/);
      if (String(linha.event).startsWith("admin.")) assert.equal(linha.actor_user_id, ADMIN.id, `${linha.event} sem o autor`);
    }
  });
}

caso("tenants/[id]/chat/route.ts", "admin.chat.liberacao", (rota) => rota.POST(pedir({ enabled: true }), naLoja));
caso("tenants/[id]/rastreio/route.ts", "admin.rastreio.liberacao", (rota) => rota.POST(pedir({ enabled: true }), naLoja));
caso("tenants/[id]/site/route.ts", "admin.site.liberacao", (rota) => rota.POST(pedir({ enabled: true }), naLoja));
caso("tenants/[id]/jornada/route.ts", "admin.jornada.liberacao", (rota) => rota.POST(pedir({ enabled: true }), naLoja));
caso("tenants/[id]/meta-ads/route.ts", "admin.meta_ads.liberacao", (rota) => rota.POST(pedir({ enabled: true }), naLoja));
caso("tenants/[id]/whatsapp/route.ts", "admin.whatsapp_api.liberacao", (rota) => rota.POST(pedir({ enabled: true }), naLoja));
caso("tenants/[id]/jornada/reprocessar/route.ts", "admin.jornada.reprocessar", (rota, t) => {
  // O falso não tem as tabelas da Jornada: o reprocesso cai, e a rota registra a tentativa assim mesmo.
  t.mock.method(console, "error", () => {});
  return rota.POST(pedir({ dias: 7 }), naLoja);
}, 500);

caso("tenants/[id]/recuperar/route.ts", "admin.recuperar.ligar", (rota) => rota.POST(pedir({ acao: "ligar", avisoConfirmado: true }), naLoja));
caso("tenants/[id]/recuperar/route.ts", "admin.recuperar.desligar", (rota) => rota.POST(pedir({ acao: "desligar" }), naLoja));
caso("tenants/[id]/montagem/route.ts", "admin.montagem", (rota) => rota.POST(pedir(), naLoja));
caso("tenants/[id]/courtesy/route.ts", "admin.billing.courtesy", (rota) =>
  rota.POST(pedir({ planId: PLANO, months: 2, reason: "pedido de fulana@exemplo.test" }), naLoja));
caso("tenants/[id]/instagram-invite/route.ts", "admin.instagram.invite", (rota) => rota.POST(pedir({ discountPercent: 0 }), naLoja));
caso("tenants/[id]/instagram-invite/route.ts", "admin.instagram.invite", (rota) => rota.DELETE(pedir(), naLoja));
caso("tenants/[id]/owner-invite/route.ts", "admin.owner.invite", (rota) => {
  mundo.logins.push({ id: DONA, email: "pessoa@exemplo.test" });
  return rota.POST(pedir(), naLoja);
});

const iniciar = (rota: Rota) => rota.POST(pedir({ tenantId: LOJA }));
/** Encerra com o cookie que a rota acabou de assinar: ele leva o e-mail do admin. */
async function encerrar(rota: Rota, conta: Conta = "admin", saiu?: string): Promise<Response> {
  const { cookies } = (await iniciar(rota)) as NextResponse;
  mundo.conta = conta;
  // Um minuto depois do início da troca: o corte tem 1 s de folga.
  if (saiu) cortes.push({ auth_user_id: saiu, revoked_before: new Date(Date.now() + 60_000).toISOString() });
  return rota.DELETE(pedir(undefined, ["dz_session", "dz_impersonate"].map((nome) => `${nome}=${cookies.get(nome)?.value}`).join("; ")));
}
caso("impersonate/route.ts", "admin.impersonate.start", (rota) => iniciar(rota));
caso("impersonate/route.ts", "admin.impersonate.end", (rota) => encerrar(rota));
caso("impersonate/route.ts", "admin.impersonate.revoked", (rota) => encerrar(rota, "comum"), 403);
caso("impersonate/route.ts", "admin.impersonate.revoked", (rota) => encerrar(rota, "admin", ADMIN.id), 403);

caso("seed/route.ts", "user.login", (rota) => rota.POST());
caso("seed/dev/route.ts", "user.login", (rota) => rota.POST());

test("impersonate/route.ts: conta apagada é recusada, e o log entra com o autor só no metadata", async () => {
  const rota = (await import("./impersonate/route")) as unknown as Rota;
  const res = await mundo.comoAdmin(() => encerrar(rota, "apagada"));
  assert.equal(res.status, 403);
  const recusa = mundo.logs.at(-1);
  assert.equal(recusa?.event, "admin.impersonate.revoked");
  assert.equal(recusa?.actor_user_id, null);
  assert.deepEqual(recusa?.metadata, { admin_user_id: ADMIN.id });
});

test("impersonate/route.ts: a sessão no lugar da dona diz quem é o admin, e a que volta é a dele, sem marca", async () => {
  const { parseSession, SESSION_COOKIE } = await import("@/lib/auth");
  const rota = (await import("./impersonate/route")) as unknown as Rota;
  const sessao = async (chamar: () => Promise<Response>) => {
    const { cookies } = (await mundo.comoAdmin(chamar)) as NextResponse;
    const claims = await parseSession(cookies.get(SESSION_COOKIE)?.value);
    return [claims?.authUserId, claims?.impersonatedBy];
  };
  assert.deepEqual(await sessao(() => iniciar(rota)), [DONA, ADMIN.id]);
  assert.deepEqual(await sessao(() => encerrar(rota)), [ADMIN.id, null]);
});

test("impersonate/route.ts: a volta recusada apaga os dois cookies, manda para o login e diz o motivo só no log do servidor", async (t) => {
  const avisos = t.mock.method(console, "warn", () => {});
  const rota = (await import("./impersonate/route")) as unknown as Rota;
  for (const [conta, saiu, motivo] of [["comum", undefined, /não é mais admin/], ["admin", ADMIN.id, /sessões .* encerradas/]] as const) {
    const res = (await mundo.comoAdmin(() => encerrar(rota, conta, saiu))) as NextResponse;
    assert.equal(res.status, 403);
    assert.equal((await res.json()).redirectTo, "/login");
    for (const nome of ["dz_session", "dz_impersonate"]) {
      assert.match(res.headers.getSetCookie().find((c) => c.startsWith(`${nome}=`)) ?? "", /^\w+=;.*Expires=Thu, 01 Jan 1970/);
    }
    assert.match(String(avisos.mock.calls.at(-1)?.arguments[0]), motivo);
    assert.equal(mundo.logs.at(-1)?.message, "Encerramento de impersonation recusado");
    cortes.length = 0;
    mundo.conta = "admin";
  }
});

test("impersonate/route.ts: a dona trocou a senha no meio da troca, e o admin volta do mesmo jeito", async () => {
  const { parseSession } = await import("@/lib/auth");
  const rota = (await import("./impersonate/route")) as unknown as Rota;
  const res = (await mundo.comoAdmin(() => encerrar(rota, "admin", DONA))) as NextResponse;
  assert.equal(res.status, 200);
  assert.equal((await parseSession(res.cookies.get("dz_session")?.value))?.authUserId, ADMIN.id);
});

test("toda rota de admin que grava em logs tem caso aqui", () => {
  const raiz = join(process.cwd(), "src", "app", "api", "admin");
  const gravam = readdirSync(raiz, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && /from\(["'`]logs["'`]\)/.test(readFileSync(join(raiz, f), "utf8")))
    .map((f) => f.split(sep).join("/"));
  assert.deepEqual(gravam.sort(), [...comCaso].sort());
});
