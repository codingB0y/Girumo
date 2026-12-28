import { randomUUID } from "node:crypto";

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { ehBancoDeTeste } from "./banco-de-teste";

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
