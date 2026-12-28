import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { emitirCodigo, type Etapa } from "../src/lib/auth/codigo-da-troca-de-email";
import { apagarConta, bancoDeTeste, criarConta, MOTIVO_SEM_CONTA, TEM_CONTA_DESCARTAVEL, URL_SUPABASE, type ContaDescartavel } from "./conta-descartavel";
import { segredoDoEnvLocal } from "./segredo-local";
import { entrar } from "./sessao-helpers";

/**
 * Trocar o e-mail de entrada, do pedido na aba Conta ao segundo link, no Auth de verdade. Os e-mails não saem daqui (o banco de
 * teste não tem a chave do Resend): a tela precisa dizer isso, e os links são montados como a rota monta.
 */
const SEGREDO = segredoDoEnvLocal("AUTH_SECRET");

test.describe("trocar o e-mail da conta", () => {
  test.describe.configure({ timeout: 120_000 });
  test.skip(!TEM_CONTA_DESCARTAVEL || !SEGREDO, `${MOTIVO_SEM_CONTA} E do AUTH_SECRET do app.`);

  const banco = TEM_CONTA_DESCARTAVEL ? bancoDeTeste() : null;
  let conta: ContaDescartavel | null = null;
  test.beforeEach(async () => {
    conta = await criarConta(banco!);
  });
  test.afterEach(async () => {
    if (conta) await apagarConta(banco!, conta.userId);
    conta = null;
  });

  const confirmar = (page: Page) => page.getByRole("button", { name: "Confirmar", exact: true });

  test("pede na aba Conta, confirma nos dois links, e entra com o novo e a mesma senha", async ({ browser }) => {
    const { userId, email, senha } = conta!;
    const novo = email.replace("@", "-novo@");
    const { data: adesao } = await banco!.from("memberships").select("tenant_id").eq("user_id", userId).single();
    const { error: erroDoPerfil } = await banco!.from("users").insert({ tenant_id: adesao!.tenant_id, auth_user_id: userId, name: "Pessoa do teste", email });
    expect(erroDoPerfil).toBeNull();

    const link = (etapa: Etapa) => `/confirm-email#codigo=${emitirCodigo({ authUserId: userId, atual: email, novo, etapa }, SEGREDO!)}`;
    const noAuth = async () => (await banco!.auth.admin.getUserById(userId)).data.user;
    const limpo = (): Promise<BrowserContext> => browser.newContext({ storageState: { cookies: [], origins: [] } });
    const [logado, semLogin] = [await limpo(), await limpo()];

    const tela = await logado.newPage();
    await entrar(tela, { email, senha });
    await tela.goto("/painel/configuracoes?secao=conta");
    await expect(tela.getByRole("link", { name: /Falar com a Girumo sobre a troca de e-mail/ })).toBeVisible();
    await tela.getByLabel("Senha atual").fill(senha);
    await tela.getByLabel("E-mail", { exact: true }).fill(novo);
    await tela.getByRole("button", { name: "Salvar E-mail" }).click();
    await expect(tela.getByText("O e-mail não saiu. Espere um pouco e tente de novo.")).toBeVisible();
    await expect(tela.getByText(/Mandamos um link/)).toHaveCount(0);
    expect([(await noAuth())?.email, (await noAuth())?.new_email]).toEqual([email, novo]);

    // Com o e-mail saindo, o aviso fica na tela e o campo volta ao atual.
    await tela.route("**/api/auth/account", (rota) => (rota.request().method() === "PATCH" ? rota.fulfill({ json: { ok: true } }) : rota.continue()));
    await tela.getByRole("button", { name: "Salvar E-mail" }).click();
    await expect(tela.getByText("Mandamos um link para o seu e-mail atual.")).toBeVisible();
    await expect(tela.getByLabel("E-mail", { exact: true })).toHaveValue(email);

    // Abrir o primeiro link não confirma nada, e o código sai do endereço.
    const primeiro = await semLogin.newPage();
    const chamadas: string[] = [];
    primeiro.on("request", (r) => void (r.url().includes("/api/auth/confirm-email") && chamadas.push(r.method())));
    await primeiro.goto(link("atual"));
    await expect(confirmar(primeiro)).toBeEnabled();
    expect(new URL(primeiro.url()).hash).toBe("");
    expect(chamadas).toEqual([]);
    await confirmar(primeiro).click();
    await expect(primeiro.getByText("O e-mail não saiu. Espere um pouco e tente de novo.")).toBeVisible();
    expect((await noAuth())?.email, "o primeiro link trocou o e-mail").toBe(email);

    // O segundo, num navegador sem login: troca, e não abre sessão.
    const segundo = await semLogin.newPage();
    await segundo.goto(link("novo"));
    await confirmar(segundo).click();
    await expect(segundo.getByText(`Agora você entra com ${novo}.`)).toBeVisible();
    expect((await semLogin.cookies()).map((c) => c.name)).not.toContain("dz_session");
    expect((await semLogin.request.get("/api/auth/me")).status()).toBe(401);

    const trocado = await noAuth();
    expect([trocado?.email, trocado?.identities?.map((i) => [i.provider, i.identity_data?.email])]).toEqual([novo, [["email", novo]]]);
    expect((await banco!.from("users").select("email").eq("auth_user_id", userId)).data).toEqual([{ email: novo }]);

    const anon = createClient(URL_SUPABASE, process.env.SUPABASE_ANON_KEY ?? "", { auth: { persistSession: false } });
    expect((await anon.auth.signInWithPassword({ email, password: senha })).error?.code).toBe("invalid_credentials");
    expect((await anon.auth.signInWithPassword({ email: novo, password: senha })).data.user?.id).toBe(userId);

    // A sessão que já estava aberta continua, e mostra o novo.
    expect((await logado.request.get("/api/auth/me")).status()).toBe(200);
    await tela.unroute("**/api/auth/account");
    await tela.reload();
    await expect(tela.getByLabel("E-mail", { exact: true })).toHaveValue(novo);

    // A lista da equipe também.
    await tela.goto("/painel/configuracoes?secao=equipe");
    await expect(tela.getByText(novo, { exact: true })).toBeVisible();
    await expect(tela.getByText(email, { exact: true })).toHaveCount(0);

    // O primeiro link morreu. O segundo, aberto na mesma aba, só repete que está pronto.
    const velho = await semLogin.newPage();
    await velho.goto(link("atual"));
    await confirmar(velho).click();
    await expect(velho.getByRole("heading", { name: "Link vencido" })).toBeVisible();
    await velho.goto(link("novo"));
    await confirmar(velho).click();
    await expect(velho.getByText(`Agora você entra com ${novo}.`)).toBeVisible();
    await Promise.all([logado.close(), semLogin.close()]);
  });

  test("sem código: link vencido", async ({ page }) => {
    await page.goto("/confirm-email");
    await expect(page.getByRole("heading", { name: "Link vencido" })).toBeVisible();
    await expect(page.getByText("Peça a troca de novo em Configurações, na aba Conta.")).toBeVisible();
  });
});
