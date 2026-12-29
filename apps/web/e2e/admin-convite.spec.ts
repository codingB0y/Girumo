import { randomBytes } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { emitirConvite } from "../src/lib/auth/codigo-do-convite";
import { bancoDeTeste, senhaSorteada, URL_SUPABASE } from "./conta-descartavel";
import { ehBancoDeTeste } from "./banco-de-teste";
import { segredoDoEnvLocal } from "./segredo-local";
import { entrar, exigeCredenciaisAdmin } from "./sessao-helpers";

/**
 * A loja criada pelo admin, do formulário até a pessoa entrar, no Auth de verdade. O e-mail não sai daqui (o banco de teste não tem a
 * chave do Resend): a tela precisa dizer isso, e o link é montado como a rota monta.
 */
const SEGREDO = segredoDoEnvLocal("AUTH_SECRET");
const TEM_BANCO = Boolean(URL_SUPABASE && (process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)) && ehBancoDeTeste(URL_SUPABASE);

test.describe("convite da loja criada pelo admin", () => {
  test.describe.configure({ timeout: 150_000 });
  exigeCredenciaisAdmin();
  test.skip(!TEM_BANCO || !SEGREDO, "Precisa do banco de dev ou local e do AUTH_SECRET do app.");

  const marca = randomBytes(4).toString("hex");
  const email = `e2e-convite-${marca}@girumo.test`;
  const slug = `loja-exemplo-convite-${marca}`;
  const nomeDaLoja = `Loja Exemplo Convite ${marca}`;
  let banco: SupabaseClient;
  let userId = "";
  let lojaId = "";

  test.beforeAll(() => {
    banco = bancoDeTeste();
  });
  test.afterAll(async () => {
    const { data: lojas } = await banco.from("organizations").select("id, created_by").eq("slug", slug);
    for (const loja of lojas ?? []) {
      userId ||= String(loja.created_by ?? "");
      for (const tabela of ["admin_alerts", "subscriptions"]) expect((await banco.from(tabela).delete().eq("tenant_id", loja.id)).error).toBeNull();
      expect((await banco.from("organizations").delete().eq("id", loja.id)).error).toBeNull();
    }
    if (!userId) return;
    // Sem chave estrangeira: não somem com a conta.
    for (const tabela of ["session_revocations", "access_records"]) expect((await banco.from(tabela).delete().eq("auth_user_id", userId)).error).toBeNull();
    expect((await banco.auth.admin.deleteUser(userId)).error).toBeNull();
  });

  test("cria a loja, a pessoa cria a senha pelo link, entra, e o link não vale mais", async ({ page, browser }) => {
    const senha = senhaSorteada();
    await page.goto("/admin/tenants");
    await page.getByRole("button", { name: "Novo Tenant" }).click();
    await page.getByPlaceholder("Ex: Loja do João").fill(nomeDaLoja);
    await page.getByPlaceholder("owner@exemplo.com").fill(email);
    await expect(page.getByLabel("Mandar o convite agora")).toBeChecked();
    await page.getByRole("button", { name: "Criar Tenant" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Loja criada, mas o convite não saiu. Mande de novo na página da loja." })).toBeVisible();

    const { data: loja } = await banco.from("organizations").select("id, created_by").eq("slug", slug).single();
    [lojaId, userId] = [String(loja!.id), String(loja!.created_by)];
    const fichas = async () => (await banco.from("users").select("tenant_id, name, email").eq("auth_user_id", userId)).data;
    expect(await fichas()).toEqual([{ tenant_id: lojaId, name: email.split("@")[0], email }]);
    // Antes de entrar no lugar da loja: a troca substitui a sessão, e o link é de antes.
    const link = `/accept-invite#codigo=${emitirConvite({ authUserId: userId, email }, SEGREDO!)}`;

    await page.goto(`/admin/tenants/${lojaId}`);
    const cartao = page.getByTestId("convite-do-dono");
    await cartao.getByRole("button", { name: "Mandar convite" }).click();
    await expect(cartao.getByRole("status")).toHaveText("O convite não saiu. Espere um pouco e tente de novo.");

    // O admin entra no lugar da loja e usa o painel: não conta como entrada da pessoa.
    await page.getByRole("button", { name: "Logar como tenant" }).click();
    await page.waitForURL(/\/painel/);
    await expect(page.getByText(`Impersonando: ${nomeDaLoja}`)).toBeVisible();
    await page.getByRole("button", { name: "Voltar ao Admin" }).click();
    await expect(page.locator(".admin-root")).toBeVisible({ timeout: 30_000 });
    expect((await banco.auth.admin.getUserById(userId)).data.user?.last_sign_in_at ?? null).toBeNull();
    await page.goto(`/admin/tenants/${lojaId}`);
    await expect(cartao).toBeVisible();

    const dela = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const tela: Page = await dela.newPage();
    await tela.goto(link);
    await expect(tela.getByRole("heading", { name: "Crie sua senha" })).toBeVisible();
    await expect.poll(() => new URL(tela.url()).hash).toBe("");
    // Recarregar não perde o convite.
    await tela.reload();
    await expect(tela.getByRole("heading", { name: "Crie sua senha" })).toBeVisible();
    const botao = tela.getByRole("button", { name: "Entrar na minha loja" });
    await tela.getByLabel("Seu nome").fill("Pessoa Exemplo");
    await tela.getByLabel("Senha", { exact: true }).fill(senha);
    await expect(botao).toBeDisabled();
    await tela.getByRole("checkbox", { name: /Li e concordo/ }).check();
    await botao.click();
    await expect(tela).toHaveURL(/\/painel/, { timeout: 30_000 });
    const eu = await (await dela.request.get("/api/auth/me")).json();
    expect([eu.userId, eu.tenantId]).toEqual([userId, lojaId]);

    expect(await fichas()).toEqual([{ tenant_id: lojaId, name: "Pessoa Exemplo", email }]);
    const { data: aceites } = await banco.from("legal_acceptances").select("document, source, tenant_id").eq("auth_user_id", userId).order("document");
    expect(aceites).toEqual(["privacy", "terms"].map((document) => ({ document, source: "signup", tenant_id: lojaId })));

    // Sai, entra com a senha, e o link de antes não vale mais.
    expect((await dela.request.post("/api/auth/logout")).status()).toBe(200);
    await dela.close();
    const depois = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const volta = await depois.newPage();
    await entrar(volta, { email, senha });
    await volta.goto(link);
    await volta.getByLabel("Seu nome").fill("Outra Pessoa");
    await volta.getByLabel("Senha", { exact: true }).fill(senhaSorteada());
    await volta.getByRole("checkbox", { name: /Li e concordo/ }).check();
    await volta.getByRole("button", { name: "Entrar na minha loja" }).click();
    await expect(volta.getByRole("heading", { name: "Este convite não vale mais" })).toBeVisible();
    await expect(volta.getByRole("link", { name: "Entrar", exact: true })).toHaveAttribute("href", "/login");
    await expect(volta.getByRole("link", { name: /Falar com a Girumo sobre o convite da loja/ })).toBeVisible();
    expect(await fichas()).toEqual([{ tenant_id: lojaId, name: "Pessoa Exemplo", email }]);
    await depois.close();

    await page.goto(`/admin/tenants/${lojaId}`);
    await expect(page.getByText(email)).toBeVisible();
    await expect(cartao).toHaveCount(0);
  });

  test("e-mail que já tem conta: a loja só nasce depois de o admin conferir", async ({ page }) => {
    const conta = { email: `e2e-convite-conta-${marca}@girumo.test`, slug: `loja-exemplo-conta-${marca}` };
    const { data, error } = await banco.auth.admin.createUser({ email: conta.email, password: senhaSorteada(), email_confirm: true });
    expect(error).toBeNull();
    const dono = data.user!.id;
    const lojas = async () => (await banco.from("organizations").select("id, created_by").or(`slug.eq.${conta.slug},created_by.eq.${dono}`)).data;
    try {
      await page.goto("/admin/tenants");
      await page.getByRole("button", { name: "Novo Tenant" }).click();
      await page.getByPlaceholder("Ex: Loja do João").fill(`Loja Exemplo Conta ${marca}`);
      const campo = page.getByPlaceholder("owner@exemplo.com");
      const criar = page.getByRole("button", { name: "Criar Tenant" });
      const pergunta = page.getByRole("group", { name: "Este e-mail já tem conta na Girumo" });
      await campo.fill(conta.email);
      await criar.click();
      await expect(pergunta).toBeVisible();
      await expect(pergunta.getByRole("button", { name: "Foi ela: criar a loja" })).toBeInViewport({ ratio: 1 });
      await expect(pergunta).toContainText("Ninguém entrou nela ainda.");
      await expect(pergunta).toContainText("Ainda sem loja.");
      await expect(criar).toHaveCount(0);
      expect(await lojas()).toEqual([]);

      await pergunta.getByRole("button", { name: "Voltar" }).click();
      await expect(pergunta).toHaveCount(0);
      await expect(campo).toBeFocused();
      await criar.click();
      await expect(pergunta).toBeVisible();
      // Mudar o nome não derruba a pergunta, nem ela tira o foco de quem digita.
      const nome = page.getByPlaceholder("Ex: Loja do João");
      await nome.press("End");
      await nome.pressSequentially(" bis");
      await expect(nome).toHaveValue(`Loja Exemplo Conta ${marca} bis`);
      await nome.fill(`Loja Exemplo Conta ${marca}`);
      await expect(pergunta).toBeVisible();
      // Outro e-mail, outra pergunta. E Enter num campo não responde por ninguém.
      await campo.fill(`outra-${conta.email}`);
      await expect(pergunta).toHaveCount(0);
      await campo.fill(conta.email);
      await criar.click();
      await expect(pergunta).toBeVisible();
      await campo.press("Enter");
      await expect(pergunta.getByRole("button", { name: "Foi ela: criar a loja" })).toBeEnabled();
      expect(await lojas()).toEqual([]);

      await pergunta.getByRole("button", { name: "Foi ela: criar a loja" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Loja criada, mas o convite não saiu." })).toBeVisible();
      await expect(pergunta).toHaveCount(0);
      const [loja, ...resto] = (await lojas()) ?? [];
      expect([loja?.created_by, resto]).toEqual([dono, []]);
      const { data: adesoes } = await banco.from("memberships").select("tenant_id, role").eq("user_id", dono);
      expect(adesoes).toEqual([{ tenant_id: loja.id, role: "owner" }]);
    } finally {
      for (const loja of (await lojas()) ?? []) {
        for (const tabela of ["admin_alerts", "subscriptions"]) expect((await banco.from(tabela).delete().eq("tenant_id", loja.id)).error).toBeNull();
        expect((await banco.from("organizations").delete().eq("id", loja.id)).error).toBeNull();
      }
      expect((await banco.auth.admin.deleteUser(dono)).error).toBeNull();
    }
  });

  test("sem código: o convite não vale", async ({ page }) => {
    await page.goto("/accept-invite");
    await expect(page.getByRole("heading", { name: "Este convite não vale mais" })).toBeVisible();
    await expect(page.getByText("Se você já criou a senha, é só entrar. Se não, peça outro convite.")).toBeVisible();
  });
});
