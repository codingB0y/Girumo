import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { BASE_URL } from "./caminhos";
import { apagarConta, bancoDeTeste, criarConta, MOTIVO_SEM_CONTA, senhaSorteada, TEM_CONTA_DESCARTAVEL, URL_SUPABASE, type ContaDescartavel } from "./conta-descartavel";
import { entrar } from "./sessao-helpers";

/** O link de "esqueci a senha" contra o Auth de verdade: a senha nova encerra as outras entradas, e nada fica no navegador. */
test.describe("senha nova pelo link", () => {
  test.describe.configure({ timeout: 120_000 });
  test.skip(!TEM_CONTA_DESCARTAVEL, MOTIVO_SEM_CONTA);

  const banco = TEM_CONTA_DESCARTAVEL ? bancoDeTeste() : null;
  let conta: ContaDescartavel | null = null;
  test.beforeEach(async () => {
    conta = await criarConta(banco!);
  });
  test.afterEach(async () => {
    if (conta) await apagarConta(banco!, conta.userId);
    conta = null;
  });

  const quemSou = async (ctx: BrowserContext) => (await ctx.request.get("/api/auth/me")).status();
  const guardado = (page: Page) => page.evaluate(() => Object.keys(window.localStorage).filter((chave) => chave.startsWith("sb-")));
  async function pedirLink(email: string): Promise<string> {
    const { data, error } = await banco!.auth.admin.generateLink({
      type: "recovery",
      email,
      options: { redirectTo: `${BASE_URL}/reset-password` },
    });
    if (error) throw error;
    return data.properties.action_link;
  }
  async function salvar(page: Page, senha: string) {
    await page.getByPlaceholder("Minimo 6 caracteres").fill(senha);
    await page.getByPlaceholder("Repita a nova senha").fill(senha);
    await page.getByRole("button", { name: "Salvar nova senha" }).click();
  }

  test("a senha igual deixa tentar de novo; a nova derruba o outro aparelho, e o link não vale duas vezes", async ({ browser }) => {
    const { email, senha } = conta!;
    const limpo = { storageState: { cookies: [], origins: [] } };
    const [a, b] = [await browser.newContext(limpo), await browser.newContext(limpo)];
    await entrar(await a.newPage(), { email, senha });
    expect(await quemSou(a)).toBe(200);
    // O corte poupa quem entrou no último segundo (a folga de `session-revocation.ts`), e numa máquina rápida o teste cabia nele.
    await new Promise((passou) => setTimeout(passou, 1_100));

    const link = await pedirLink(email);
    const tela = await b.newPage();
    await tela.goto(link);
    await expect(tela).toHaveURL(/\/reset-password/);
    await salvar(tela, senha);
    await expect(tela.getByText("A senha nova precisa ser diferente da atual.")).toBeVisible();
    expect(await quemSou(a), "a tentativa recusada derrubou o outro aparelho").toBe(200);
    expect(await guardado(tela)).toEqual([]);

    const nova = senhaSorteada();
    await salvar(tela, nova);
    await expect(tela).toHaveURL(/\/login/);
    expect(await guardado(tela)).toEqual([]);
    expect(await quemSou(a), "o outro aparelho seguiu entrando").toBe(401);

    await tela.goto(link);
    await expect(tela.getByRole("heading", { name: "Link vencido" })).toBeVisible();

    // Direto no Auth: pela tela, somado aos specs vizinhos, passaria do nosso limite de logins por minuto.
    const anon = createClient(URL_SUPABASE, process.env.SUPABASE_ANON_KEY ?? "", { auth: { persistSession: false } });
    expect((await anon.auth.signInWithPassword({ email, password: senha })).error?.code).toBe("invalid_credentials");
    expect((await anon.auth.signInWithPassword({ email, password: nova })).error).toBeNull();
    await Promise.all([a.close(), b.close()]);
  });

  test("aberto onde outra pessoa está logada: o link não troca a conta dela", async ({ page }) => {
    await page.goto("/painel");
    await expect(page.getByTestId("painel-root")).toBeVisible({ timeout: 30_000 });
    const sessao = () => page.evaluate(() => Object.entries(window.localStorage).find(([chave]) => /^sb-.+-auth-token$/.test(chave))?.[1] ?? "");
    const dono = JSON.parse(await sessao()) as { user: { id: string } };

    await page.goto(await pedirLink(conta!.email));
    await page.getByPlaceholder("Minimo 6 caracteres").fill("nao-vai-salvar");
    await page.getByPlaceholder("Repita a nova senha").fill("nao-vai-salvar");
    await expect(page.getByRole("button", { name: "Salvar nova senha" })).toBeEnabled();
    expect((JSON.parse(await sessao()) as { user: { id: string } }).user.id).toBe(dono.user.id);
  });
});
