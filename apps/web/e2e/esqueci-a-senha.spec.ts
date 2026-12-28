import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { apagarConta, bancoDeTeste, criarConta, MOTIVO_SEM_CONTA, senhaSorteada, TEM_CONTA_DESCARTAVEL, URL_SUPABASE, type ContaDescartavel } from "./conta-descartavel";

/**
 * "Esqueci a senha" do pedido à senha nova. O e-mail não sai daqui (o banco de teste não tem a chave do Resend): o link é
 * montado como a rota monta, com o código que o Auth de verdade gera.
 */
test.describe("esqueci a senha", () => {
  test.skip(!TEM_CONTA_DESCARTAVEL, MOTIVO_SEM_CONTA);
  test.use({ storageState: { cookies: [], origins: [] } });

  const banco = TEM_CONTA_DESCARTAVEL ? bancoDeTeste() : null;
  let conta: ContaDescartavel | null = null;
  test.beforeEach(async () => {
    conta = await criarConta(banco!);
  });
  test.afterEach(async () => {
    if (conta) await apagarConta(banco!, conta.userId);
    conta = null;
  });

  test("pede o link, cria a senha nova por ele, e o link não vale duas vezes", async ({ page }) => {
    const { email } = conta!;
    await page.goto("/forgot-password");
    await page.getByPlaceholder("voce@email.com").fill(email);
    const pedido = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/auth/forgot-password");
    await page.getByRole("button", { name: "Enviar link de recuperação" }).click();
    expect((await pedido).status()).toBe(200);
    await expect(page.getByRole("heading", { name: "E-mail enviado!" })).toBeVisible();

    // O trabalho da rota vai depois da resposta: só quando ele acabou o código daqui é o último, e o único que vale.
    const pedidoRegistrado = async () => (await banco!.auth.admin.getUserById(conta!.userId)).data.user?.recovery_sent_at;
    await expect.poll(pedidoRegistrado, { message: "a rota não pediu o link ao Auth" }).toBeTruthy();
    const { data, error } = await banco!.auth.admin.generateLink({ type: "recovery", email });
    if (error) throw error;
    const link = `/reset-password#token_hash=${data.properties.hashed_token}`;

    // Sem rede na hora de abrir: o código não se perde.
    await page.route("**/auth/v1/verify*", (rota) => rota.abort(), { times: 1 });
    await page.goto(link);
    await page.getByRole("button", { name: "Tentar de novo" }).click();
    await expect(page.getByRole("button", { name: "Salvar nova senha" })).toBeVisible();
    expect(new URL(page.url()).hash, "o código ficou no endereço").toBe("");

    const nova = senhaSorteada();
    await page.getByPlaceholder("Minimo 6 caracteres").fill(nova);
    await page.getByPlaceholder("Repita a nova senha").fill(nova);
    await page.getByRole("button", { name: "Salvar nova senha" }).click();
    await expect(page).toHaveURL(/\/login/);
    const anon = createClient(URL_SUPABASE, process.env.SUPABASE_ANON_KEY ?? "", { auth: { persistSession: false } });
    expect((await anon.auth.signInWithPassword({ email, password: nova })).error).toBeNull();

    await page.goto(link);
    await expect(page.getByRole("heading", { name: "Link vencido" })).toBeVisible();
    expect(await page.evaluate(() => Object.keys(window.localStorage).filter((chave) => chave.startsWith("sb-")))).toEqual([]);
  });
});
