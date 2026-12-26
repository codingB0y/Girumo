/**
 * A letra do plano vai da página até o teste (`/signup?plano=p|m`): conta nova de verdade no banco de teste.
 *
 * Só duas respostas são de mentira, porque o CI não tem Stripe: o catálogo ganha um preço falso (nome e valor vêm do
 * banco) e a conta aparece como podendo testar.
 */
import { expect, test, type Page } from "@playwright/test";

// Cria conta e não apaga: só no banco local, que some com o job. A suíte também roda todo dia contra o de dev.
const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? "";
const LOCAL = URL.canParse(URL_SUPABASE) && new URL(URL_SUPABASE).hostname === "127.0.0.1";

test.use({ storageState: { cookies: [], origins: [] } });

async function semStripe(page: Page) {
  await page.route("**/api/plans", async (route) => {
    const resposta = await route.fetch();
    const planos = (await resposta.json()) as Array<Record<string, unknown>>;
    await route.fulfill({ response: resposta, json: planos.map((p) => ({ ...p, stripe_price_id: "price_falso" })) });
  });
  await page.route("**/api/billing/trial", (route) =>
    route.fulfill({ json: { elegivel: true, emTeste: null, cartaoRepetido: false } }),
  );
}

const linha = (page: Page) => page.getByTestId("plano-escolhido");
const oferta = (page: Page) => page.getByRole("dialog", { name: "Ganhe 7 dias grátis no Girumo" });
const marcado = (page: Page) => oferta(page).locator('input[name="plano-teste"]:checked');

/** Esquece a escolha e a marca de "já vi a oferta", como quem chega pela primeira vez. */
async function chegarDeNovo(page: Page, endereco: string) {
  await page.evaluate(() => {
    localStorage.removeItem("girumo:plano-escolhido");
    sessionStorage.clear();
  });
  await page.goto(endereco);
  await expect(page.getByRole("button", { name: "Criar conta", exact: true })).toBeVisible();
}

async function abrirPainel(page: Page) {
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/painel");
  await expect(oferta(page)).toBeVisible();
}

test("a letra da página marca o plano na oferta do teste", async ({ page }) => {
  test.skip(!LOCAL, "Só no Supabase local: o teste cria uma conta nova.");
  test.slow();
  const erros: string[] = [];
  page.on("pageerror", (erro) => erros.push(erro.message));
  await semStripe(page);

  await page.goto("/signup?plano=p&convite=00000000-0000-0000-0000-000000000000");
  await expect(page.getByRole("button", { name: "Criar conta", exact: true })).toBeVisible();
  await expect(linha(page)).toHaveCount(0);

  await page.goto("/signup?plano=p");
  await expect(linha(page)).toHaveText(
    "Você escolheu o P · Grupos. 7 dias grátis, depois R$ 197 por mês. Dá para trocar antes de pôr o cartão.",
  );
  await page.getByLabel("Seu nome").fill("Loja Exemplo");
  await page.getByLabel("E-mail").fill(`plano-${Date.now()}@exemplo.invalid`);
  await page.getByLabel("Senha").fill("senha-de-teste-123");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Criar conta", exact: true }).click();

  await expect(oferta(page)).toBeVisible({ timeout: 30_000 });
  await expect(marcado(page)).toHaveValue("ESSENCIAL");
  await expect(oferta(page).getByText("1ª cobrança: R$ 197/mês")).toBeVisible();

  // Trocou na oferta: quem volta do checkout encontra o que tinha marcado.
  await oferta(page).locator("label", { has: page.locator('input[value="GROWTH"]') }).click();
  await abrirPainel(page);
  await expect(marcado(page)).toHaveValue("GROWTH");

  await chegarDeNovo(page, "/signup?plano=m");
  await expect(linha(page)).toContainText("Você escolheu o M · Grupos e anúncio.");
  await abrirPainel(page);
  await expect(marcado(page)).toHaveValue("GROWTH");
  await expect(oferta(page).getByText("1ª cobrança: R$ 297/mês")).toBeVisible();

  for (const endereco of ["/signup?plano=g", "/signup?plano=xx", "/signup"]) {
    await chegarDeNovo(page, endereco);
    await expect(linha(page)).toHaveCount(0);
    await abrirPainel(page);
    await expect(marcado(page)).toHaveValue("GROWTH");
  }

  // Armazenamento que recusa a escolha: o cadastro segue e a oferta abre no do meio.
  await page.addInitScript(() => {
    for (const metodo of ["getItem", "setItem"] as const) {
      const original = Storage.prototype[metodo] as (...args: string[]) => unknown;
      Storage.prototype[metodo] = function (this: Storage, ...args: string[]) {
        if (args[0] === "girumo:plano-escolhido") throw new DOMException("bloqueado", "SecurityError");
        return original.apply(this, args) as never;
      };
    }
  });
  await page.goto("/signup?plano=p");
  await expect(linha(page)).toBeVisible();
  await abrirPainel(page);
  await expect(marcado(page)).toHaveValue("GROWTH");

  expect(erros).toEqual([]);
});
