import { expect, test, type Browser, type BrowserContext } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { apagarConta, bancoDeTeste, criarConta, MOTIVO_SEM_CONTA, senhaSorteada, TEM_CONTA_DESCARTAVEL, URL_SUPABASE, type ContaDescartavel } from "./conta-descartavel";
import { entrar } from "./sessao-helpers";

/**
 * Trocar a senha pela aba Conta, no Auth de verdade e com as opções de produção (subir-banco-local.sh): lá a troca exige a
 * senha atual também no pedido ao Supabase, e a tela falhava sem que o CI visse (12/2026).
 */
test.describe("aba Conta: trocar a senha", () => {
  test.describe.configure({ timeout: 120_000 });
  test.skip(!TEM_CONTA_DESCARTAVEL, MOTIVO_SEM_CONTA);

  const aparelho = (browser: Browser): Promise<BrowserContext> => browser.newContext({ storageState: { cookies: [], origins: [] } });
  const quemSou = async (ctx: BrowserContext) => (await ctx.request.get("/api/auth/me")).status();

  const banco = TEM_CONTA_DESCARTAVEL ? bancoDeTeste() : null;
  let conta: ContaDescartavel | null = null;
  test.beforeEach(async () => {
    conta = await criarConta(banco!);
  });
  // Aqui, e não no fim do teste: roda também quando ele estoura o tempo.
  test.afterEach(async () => {
    if (conta) await apagarConta(banco!, conta.userId);
    conta = null;
  });

  test("a atual errada não troca; a certa troca, mantém este aparelho e derruba o outro", async ({ browser }) => {
    const { email, senha } = conta!;
    const [este, outro] = [await aparelho(browser), await aparelho(browser)];
    const anon = createClient(URL_SUPABASE, process.env.SUPABASE_ANON_KEY ?? "", { auth: { persistSession: false } });
    // Só no banco local: se a opção sair do ar, este spec passaria sem provar nada.
    if (new URL(URL_SUPABASE).hostname === "127.0.0.1") {
      await anon.auth.signInWithPassword({ email, password: senha });
      const { error } = await anon.auth.updateUser({ password: senhaSorteada() });
      expect(error?.code, "o Auth local não exige a senha atual, como produção").toBe("current_password_required");
    }

    await entrar(await outro.newPage(), { email, senha });
    const tela = await este.newPage();
    await entrar(tela, { email, senha });
    expect(await quemSou(outro)).toBe(200);

    await tela.goto("/painel/configuracoes?secao=conta");
    const nova = senhaSorteada();
    const salvar = tela.getByRole("button", { name: "Salvar Nova senha" });

    await tela.getByLabel("Senha atual").fill("nao-e-esta");
    await tela.getByLabel("Nova senha").fill(nova);
    await salvar.click();
    await expect(tela.getByText("Senha atual incorreta.")).toBeVisible();
    expect(await quemSou(outro)).toBe(200);

    await tela.getByLabel("Senha atual").fill(senha);
    await salvar.click();
    await expect(tela.getByText("Senha atualizada. Os outros aparelhos foram desconectados.")).toBeVisible();

    expect(await quemSou(este), "este aparelho caiu junto").toBe(200);
    expect(await quemSou(outro), "o outro aparelho seguiu entrando").toBe(401);
    const entrada = (password: string) => anon.auth.signInWithPassword({ email, password });
    expect((await entrada(senha)).error?.code).toBe("invalid_credentials");
    expect((await entrada(nova)).error).toBeNull();
    await Promise.all([este.close(), outro.close()]);
  });
});
