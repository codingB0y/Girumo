import { randomUUID } from "node:crypto";

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL } from "./caminhos";
import { assinar, segredoDoEnvLocal } from "./segredo-local";
import { deOutroEndereco, entrar } from "./sessao-helpers";

/**
 * O admin da Girumo no lugar de uma loja, contra as rotas de verdade: o painel lê e grava a loja da troca, e a do admin fica
 * igual. As contas e as lojas nascem aqui e são apagadas no fim; por escrever com a service role, só no banco de dev ou local.
 * O "Resumo semanal" é a prova: o salvo na loja do cliente começa desligado, e o da loja do admin, ligado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE) && ehBancoDeTeste(URL_SUPABASE);

test.skip(!TEM_BANCO, "Precisa do banco de dev ou local.");
test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

const MARCA = randomUUID().slice(0, 8);
const SENHA = randomUUID();
const conta = (nome: string) => ({ email: `e2e-troca-${nome}-${MARCA}@girumo.test`, id: "" });
const ADMIN = conta("admin");
const ADMIN_SEM_LOJA = conta("admin-sem-loja");
const DONA = conta("dona");
const loja = (nome: string) => ({ id: randomUUID(), nome: `Loja Exemplo ${nome} ${MARCA}` });
const DO_ADMIN = loja("do Admin");
const PRIMEIRA = loja("Um");
const SEGUNDA = loja("Dois");

let banco: SupabaseClient;

async function certo<T extends { error: { message: string } | null }>(onde: string, pedido: PromiseLike<T>): Promise<T> {
  const r = await pedido;
  if (r.error) throw new Error(`${onde}: ${r.error.message}`);
  return r;
}

test.beforeAll(async () => {
  banco = createClient(URL_SUPABASE, CHAVE, { auth: { autoRefreshToken: false, persistSession: false } });
  for (const c of [ADMIN, ADMIN_SEM_LOJA, DONA]) {
    const { data } = await certo("conta", banco.auth.admin.createUser({ email: c.email, password: SENHA, email_confirm: true }));
    c.id = data.user!.id;
  }
  await certo("platform_admins", banco.from("platform_admins").insert([ADMIN, ADMIN_SEM_LOJA].map((a) => ({ auth_user_id: a.id, email: a.email, note: "e2e" }))));
  const agora = Date.now();
  for (const [i, [l, dono, resumo]] of ([[DO_ADMIN, ADMIN, true], [PRIMEIRA, DONA, false], [SEGUNDA, DONA, false]] as const).entries()) {
    const quando = new Date(agora + i * 1000).toISOString();
    await certo("organizations", banco.from("organizations").insert({ id: l.id, tenant_id: l.id, name: l.nome, slug: `e2e-troca-${i}-${MARCA}`, status: "active" }));
    await certo("memberships", banco.from("memberships").insert({ tenant_id: l.id, user_id: dono.id, role: "owner", accepted_at: quando, created_at: quando }));
    await certo("users", banco.from("users").insert({ tenant_id: l.id, auth_user_id: dono.id, email: dono.email, name: "Pessoa Exemplo" }));
    await certo("tenant_settings", banco.from("tenant_settings").upsert({ tenant_id: l.id, weekly_report_enabled: resumo }, { onConflict: "tenant_id" }));
  }
});

test.afterAll(async () => {
  if (!banco) return;
  await certo("limpar platform_admins", banco.from("platform_admins").delete().in("auth_user_id", [ADMIN, ADMIN_SEM_LOJA].map((a) => a.id).filter(Boolean)));
  // Sem chave estrangeira: o corte do Sair não some com a conta.
  await certo("limpar cortes", banco.from("session_revocations").delete().in("auth_user_id", [ADMIN, ADMIN_SEM_LOJA, DONA].map((c) => c.id).filter(Boolean)));
  await certo("limpar assinaturas", banco.from("subscriptions").delete().in("tenant_id", [DO_ADMIN, PRIMEIRA].map((l) => l.id)));
  await certo("limpar lojas", banco.from("organizations").delete().in("id", [DO_ADMIN, PRIMEIRA, SEGUNDA].map((l) => l.id)));
  for (const c of [ADMIN, ADMIN_SEM_LOJA, DONA]) if (c.id) await certo("limpar conta", banco.auth.admin.deleteUser(c.id));
});

/** O resumo semanal gravado em cada loja: a do admin, a primeira e a segunda da dona. */
async function gravado(): Promise<unknown[]> {
  const ids = [DO_ADMIN, PRIMEIRA, SEGUNDA].map((l) => l.id);
  const { data } = await certo("ler", banco.from("tenant_settings").select("tenant_id, weekly_report_enabled").in("tenant_id", ids));
  return ids.map((id) => data?.find((l) => l.tenant_id === id)?.weekly_report_enabled);
}

async function entrarNoAdmin(page: Page, email: string) {
  await page.goto("/login?next=%2Fadmin");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-senha").fill(SENHA);
  await deOutroEndereco(page);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.locator(".admin-root")).toBeVisible({ timeout: 30_000 });
}

async function trocarPara(page: Page, l: { id: string; nome: string }) {
  await page.goto(`/admin/tenants/${l.id}`);
  await page.getByRole("button", { name: "Logar como tenant" }).click();
  await page.waitForURL(/\/painel/);
  await expect(page.getByText(`Impersonando: ${l.nome}`)).toBeVisible();
}

const resumo = (page: Page) => page.getByRole("switch", { name: "Receber o resumo semanal por e-mail" });
async function abrirAvisos(page: Page) {
  await page.goto("/painel/configuracoes?secao=notificacoes");
  await expect(resumo(page)).toBeVisible({ timeout: 30_000 });
}
const salvou = (page: Page) => page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PATCH");

async function tirarOsCookiesDaTroca(context: BrowserContext) {
  await context.clearCookies({ name: "dz_session" });
  await context.clearCookies({ name: "dz_impersonate" });
}

test("admin com loja: a tela lê e grava a loja da troca, os cookies vencidos não gravam em lugar nenhum, e a volta é na loja dele", async ({ page, context }) => {
  test.setTimeout(120_000);
  await entrarNoAdmin(page, ADMIN.email);
  await trocarPara(page, PRIMEIRA);

  await abrirAvisos(page);
  await expect(resumo(page)).toHaveAttribute("aria-checked", "false");
  let [res] = await Promise.all([salvou(page), resumo(page).click()]);
  expect(res.status()).toBe(200);
  await expect(resumo(page)).toHaveAttribute("aria-checked", "true");
  expect(await gravado()).toEqual([true, true, false]);

  // A aba ficou aberta e os cookies da troca venceram: a sessão do admin continua guardada no navegador.
  const cookies = await context.cookies();
  await tirarOsCookiesDaTroca(context);
  [res] = await Promise.all([salvou(page), resumo(page).click()]);
  expect(res.status()).toBe(401);
  expect(await gravado()).toEqual([true, true, false]);

  await context.addCookies(cookies);
  await page.reload();
  const outraAba = await context.newPage();
  await abrirAvisos(outraAba);
  await page.getByRole("button", { name: "Voltar ao Admin" }).click();
  await expect(page.locator(".admin-root")).toBeVisible({ timeout: 30_000 });
  // A aba que mostrava a loja do cliente recarrega já na do admin, em vez de gravar os dados de uma na outra.
  await expect(outraAba.getByText(/Impersonando/)).toHaveCount(0);
  await expect.poll(() => outraAba.evaluate(() => fetch("/api/auth/me").then((r) => r.json()).then((d) => d.tenantId)).catch(() => null)).toBe(DO_ADMIN.id);
  await outraAba.close();
  await abrirAvisos(page);
  await expect(resumo(page)).toHaveAttribute("aria-checked", "true");
  [res] = await Promise.all([salvou(page), resumo(page).click()]);
  expect(res.status()).toBe(200);
  expect(await gravado()).toEqual([false, true, false]);

  // O começo e o fim ficam na loja da troca, em nome do admin.
  const { data: registro } = await certo("registro", banco.from("logs").select("event, actor_user_id").eq("tenant_id", PRIMEIRA.id).like("event", "admin.impersonate.%").order("created_at"));
  expect(registro).toEqual(["start", "end"].map((e) => ({ event: `admin.impersonate.${e}`, actor_user_id: ADMIN.id })));
});

test("admin sem loja, na segunda loja de quem tem duas: a tela é a da segunda", async ({ page }) => {
  test.setTimeout(90_000);
  await entrarNoAdmin(page, ADMIN_SEM_LOJA.email);
  await trocarPara(page, SEGUNDA);
  await abrirAvisos(page);
  await expect(resumo(page)).toHaveAttribute("aria-checked", "false");
  const eu = await page.evaluate(() => fetch("/api/auth/me").then((r) => r.json()));
  expect(eu.tenantId).toBe(SEGUNDA.id);
  const [res] = await Promise.all([salvou(page), resumo(page).click()]);
  expect(res.status()).toBe(200);
  expect((await gravado()).slice(1)).toEqual([true, true]);
});

const SEGREDO = segredoDoEnvLocal("AUTH_SECRET");

/** Os cookies de uma troca que este admin começou há tantos minutos, na primeira loja da dona. */
async function comTroca(context: BrowserContext, admin: { id: string }, minutos: number) {
  const inicio = Date.now() - minutos * 60_000;
  const valores = {
    dz_session: { sub: DONA.id, iat: inicio, imp: admin.id, ten: PRIMEIRA.id },
    dz_impersonate: { adminAuthUserId: admin.id, tenantId: PRIMEIRA.id, tenantName: PRIMEIRA.nome, startedAt: new Date(inicio).toISOString() },
  };
  await context.addCookies(Object.entries(valores).map(([name, dados]) => ({ name, value: assinar(dados, SEGREDO as string), url: BASE_URL })));
}
const quemSou = async (context: BrowserContext) => {
  const res = await context.request.get("/api/auth/me");
  return res.ok() ? (await res.json()).userId : res.status();
};

test("a troca vale 2 horas, na página e na API", async ({ page, context }) => {
  test.skip(!SEGREDO, "AUTH_SECRET ausente: sem ele não dá para assinar um cookie que o servidor aceite.");
  await comTroca(context, ADMIN, 119);
  expect(await quemSou(context)).toBe(DONA.id);
  await comTroca(context, ADMIN, 121);
  expect(await quemSou(context)).toBe(401);
  await comTroca(context, ADMIN, 121);
  await page.goto("/painel");
  await expect(page).toHaveURL(/\/login/);
});

test("quem deixou de ser admin no meio cai na próxima chamada", async ({ context }) => {
  test.skip(!SEGREDO, "AUTH_SECRET ausente.");
  await comTroca(context, ADMIN_SEM_LOJA, 1);
  expect(await quemSou(context)).toBe(DONA.id);
  await certo("tirar", banco.from("platform_admins").delete().eq("auth_user_id", ADMIN_SEM_LOJA.id));
  expect(await quemSou(context)).not.toBe(DONA.id);
  expect((await context.cookies()).filter((c) => c.name.startsWith("dz_"))).toEqual([]);
  await certo("devolver", banco.from("platform_admins").insert({ auth_user_id: ADMIN_SEM_LOJA.id, email: ADMIN_SEM_LOJA.email, note: "e2e" }));
});

test("outra pessoa entra no mesmo navegador: não vê o aviso, não volta ao admin e continua dentro", async ({ page, context }) => {
  test.skip(!SEGREDO, "AUTH_SECRET ausente.");
  test.setTimeout(90_000);
  await comTroca(context, ADMIN, 1);
  const daTroca = (await context.cookies()).filter((c) => c.name === "dz_impersonate");
  await entrar(page, { email: DONA.email, senha: SENHA });
  expect((await context.cookies()).some((c) => c.name === "dz_impersonate")).toBe(false);

  // Mesmo que o cookie da troca sobre.
  await context.addCookies(daTroca);
  expect(await (await context.request.get("/api/admin/impersonate/status")).json()).toEqual({ impersonating: false });
  await page.reload();
  await expect(page.getByTestId("painel-root")).toBeVisible();
  await expect(page.getByText(/Impersonando/)).toHaveCount(0);
  expect((await context.request.delete("/api/admin/impersonate")).status()).toBe(403);
  expect((await context.cookies()).some((c) => c.name === "dz_impersonate")).toBe(false);
  expect(await quemSou(context)).toBe(DONA.id);
});

const NA_TROCA = /^Você está no lugar da loja: a cobrança é da pessoa/;

test("na troca, Gerenciar cobrança e cancelar só mostram o aviso; na própria loja, o botão segue adiante", async ({ page, context }) => {
  test.skip(!SEGREDO, "AUTH_SECRET ausente.");
  test.setTimeout(120_000);
  const { data: plano } = await certo("plano", banco.from("plans").select("id").eq("code", "GROWTH").single());
  await certo("assinaturas", banco.from("subscriptions").insert([DO_ADMIN, PRIMEIRA].map((l) => ({ tenant_id: l.id, plan_id: plano!.id, status: "active" }))));
  const doPortal = () => page.waitForResponse((r) => r.url().endsWith("/api/billing/portal"));
  const avisoDaTela = page.getByRole("alert").filter({ hasText: /\S/ });

  // Pelo cookie, sem passar pela tela: o login tem teto por minuto, e este arquivo já entra quatro vezes com a do setup.
  await comTroca(context, ADMIN, 1);
  await page.goto("/painel/configuracoes?secao=plano");
  const gerenciar = page.getByRole("button", { name: "Gerenciar cobrança" });
  let [res] = await Promise.all([doPortal(), gerenciar.click()]);
  expect(res.status()).toBe(403);
  await expect(avisoDaTela.filter({ hasText: NA_TROCA })).toBeVisible();
  await expect(page).toHaveURL(/\/painel\/configuracoes\?secao=plano/);

  await page.goto("/painel/configuracoes/cancelar");
  await page.getByLabel("O que podemos melhorar?").fill("Motivo de exemplo");
  await page.getByRole("button", { name: "Quero cancelar mesmo assim" }).click();
  [res] = await Promise.all([doPortal(), page.getByRole("button", { name: "Confirmar cancelamento" }).click()]);
  expect(res.status()).toBe(403);
  await expect(avisoDaTela.filter({ hasText: NA_TROCA })).toBeVisible();
  await expect(page).toHaveURL(/\/configuracoes\/cancelar$/);
  const { data: motivos } = await certo("motivos", banco.from("logs").select("id").eq("tenant_id", PRIMEIRA.id).eq("event", "billing.churn.reason"));
  expect(motivos).toEqual([]);
  expect(context.pages()).toHaveLength(1);

  await page.getByRole("button", { name: "Voltar ao Admin" }).click();
  await expect(page.locator(".admin-root")).toBeVisible({ timeout: 30_000 });
  await page.goto("/painel/configuracoes?secao=plano");
  [res] = await Promise.all([doPortal(), gerenciar.click()]);
  // Esta loja não tem cliente no Stripe: a recusa é da rota, depois da trava.
  expect(res.status()).toBe(404);
  await expect(avisoDaTela.filter({ hasText: "Cliente Stripe nao encontrado" })).toBeVisible();
});

/** Convida pela API com a sessão deste navegador, e devolve quem ficou como autor: no convite e no registro da loja. */
async function autorDoConvite(context: BrowserContext, l: { id: string }, nome: string): Promise<unknown[]> {
  const email = `e2e-troca-convite-${nome}-${MARCA}@girumo.test`;
  const res = await context.request.post("/api/members", { data: { email, role: "operator" } });
  expect(res.status(), await res.text()).toBe(201);
  const { data: convite } = await certo("convite", banco.from("memberships").select("id, invited_by").eq("tenant_id", l.id).eq("invited_email", email).single());
  const { data: registro } = await certo("registro", banco.from("logs").select("actor_user_id").eq("tenant_id", l.id).eq("event", "membership.invited").contains("metadata", { membership_id: convite!.id }).single());
  return [convite!.invited_by, registro!.actor_user_id];
}

test("o convite feito na troca fica com o admin; o da própria pessoa, com ela; e o de quem voltou, na loja dele", async ({ context }) => {
  test.skip(!SEGREDO, "AUTH_SECRET ausente.");
  await comTroca(context, ADMIN, 1);
  expect(await autorDoConvite(context, PRIMEIRA, "troca")).toEqual([ADMIN.id, ADMIN.id]);
  expect((await context.request.delete("/api/admin/impersonate")).status()).toBe(200);
  expect(await autorDoConvite(context, DO_ADMIN, "volta")).toEqual([ADMIN.id, ADMIN.id]);

  await context.clearCookies();
  await context.addCookies([{ name: "dz_session", value: assinar({ sub: DONA.id, iat: Date.now() - 1000 }, SEGREDO as string), url: BASE_URL }]);
  expect(await autorDoConvite(context, PRIMEIRA, "dona")).toEqual([DONA.id, DONA.id]);
});

/** Por último: encerra as sessões do admin. */
test("sair no lugar da loja encerra a troca, e não a sessão da pessoa", async ({ context, request }) => {
  test.skip(!SEGREDO, "AUTH_SECRET ausente.");
  await comTroca(context, ADMIN, 1);
  const troca = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const daPessoa = `dz_session=${assinar({ sub: DONA.id, iat: Date.now() - 60_000 }, SEGREDO as string)}`;
  const usar = async (cookie: string) => (await request.get("/api/auth/me", { headers: { cookie } })).status();
  expect([await usar(troca), await usar(daPessoa)]).toEqual([200, 200]);
  // Os testes de antes também deixam o fim nesta loja: conta só o do Sair.
  const fins = async () =>
    (await certo("fim", banco.from("logs").select("actor_user_id, metadata").eq("tenant_id", PRIMEIRA.id).eq("event", "admin.impersonate.end").contains("metadata", { via: "sair" }))).data;
  expect(await fins()).toEqual([]);
  expect((await request.post("/api/auth/logout", { headers: { cookie: troca } })).status()).toBe(200);
  expect([await usar(troca), await usar(daPessoa)]).toEqual([401, 200]);
  // Com o mesmo cookie outra vez, a troca já acabou: continua uma linha só.
  expect((await request.post("/api/auth/logout", { headers: { cookie: troca } })).status()).toBe(200);
  expect(await fins()).toEqual([{ actor_user_id: ADMIN.id, metadata: { admin_user_id: ADMIN.id, via: "sair" } }]);
});
