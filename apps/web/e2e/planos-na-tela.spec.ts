/**
 * O que a loja vê dos planos P, M e G, com o banco de antes e com o de depois da troca de nomes: a migração e o deploy
 * chegam em minutos diferentes. O G nunca tem botão de assinar. Catálogo, assinatura e teste são respostas de mentira.
 */
import { expect, test, type Page } from "@playwright/test";

type Plano = { id: string; code: string; name: string; price_cents: number; stripe_price_id: string | null; sort_order: number };

const plano = (code: string, name: string, price_cents: number, stripe_price_id: string | null, sort_order: number): Plano => ({
  id: code, code, name, price_cents, stripe_price_id, sort_order,
});
const BANCOS: Record<string, Plano[]> = {
  "banco de antes": [
    plano("ESSENCIAL", "Essencial", 19700, "price_p", 20),
    plano("GROWTH", "Growth", 29700, "price_m", 30),
    plano("PERFORMANCE_MAX", "Operação", 49700, "price_g", 40),
  ],
  "banco de depois": [
    plano("ESSENCIAL", "P · Grupos", 19700, "price_p", 20),
    plano("GROWTH", "M · Grupos e anúncio", 29700, "price_m", 30),
    plano("PERFORMANCE_MAX", "G · Tudo montado", 69700, null, 40),
  ],
};

const FIM = "2099-01-05T15:00:00.000Z";
const NADA = { elegivel: false, emTeste: null, cartaoRepetido: false };

async function responder(page: Page, planos: Plano[], teste: object, meu?: Plano) {
  await page.route("**/api/plans", (route) => route.fulfill({ json: planos }));
  await page.route("**/api/billing/trial", (route) => route.fulfill({ json: { ...NADA, ...teste } }));
  await page.route("**/api/subscription", (route) =>
    route.fulfill({
      json: meu
        ? {
            status: "active", current_period_end: FIM, cancel_at_period_end: false,
            metadata: { stripe_status: "active", cancel_reason: null },
            plans: { code: meu.code, name: meu.name, price_cents: meu.price_cents },
          }
        : null,
    }),
  );
}

const semRolarDeLado = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

for (const [banco, planos] of Object.entries(BANCOS)) {
  test.describe(banco, () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("a oferta do teste vende P e M, e o G vai para o WhatsApp", async ({ page }) => {
      await responder(page, planos, { elegivel: true });
      await page.goto("/painel");
      const oferta = page.getByRole("dialog", { name: "Ganhe 7 dias grátis no Girumo" });
      await expect(oferta).toBeVisible({ timeout: 30_000 });
      await expect(oferta.getByRole("radio")).toHaveCount(2);
      await expect(oferta).toContainText("P · Grupos");
      await expect(oferta).toContainText("M · Grupos e anúncio");
      await expect(oferta.getByRole("button", { name: "Começar 7 dias grátis no plano M" })).toBeVisible();
      const g = oferta.getByTestId("plano-com-a-gente");
      await expect(g).toContainText(planos[2].name);
      await expect(g).toContainText(new RegExp(`R\\$\\s${planos[2].price_cents / 100} por mês\\. A gente monta em uma semana\\.`));
      await expect(g.getByRole("link", { name: /^Falar com a Girumo/ })).toHaveAttribute("href", /^https:\/\/wa\.me\/\d+\?text=Ol/);
      await expect(oferta).not.toContainText(/Essencial|Growth/);
      expect(await semRolarDeLado(page)).toBe(true);
    });

    test("o paywall assina P e M, e o G vem depois, sem botão de assinar", async ({ page }) => {
      await responder(page, planos, { cartaoRepetido: true });
      await page.goto("/painel");
      await page.getByRole("button", { name: "Ver planos" }).click({ timeout: 30_000 });
      const paywall = page.getByRole("dialog", { name: "Escolha um plano pra continuar" });
      await expect(paywall.getByRole("button", { name: /^Assinar o plano/ })).toHaveCount(2);
      await expect(paywall.getByRole("button", { name: "Assinar o plano P" })).toBeVisible();
      await expect(paywall.getByTestId("plano-com-a-gente").getByRole("link", { name: /^Falar com a Girumo/ })).toBeVisible();
      await expect(paywall).not.toContainText(/Essencial|Growth/);
    });

    test("quem está no G e bate num teto fala com a Girumo, sem oferta de plano menor", async ({ page }) => {
      await responder(page, planos, { cartaoRepetido: true }, planos[2]);
      await page.goto("/painel");
      await page.getByRole("button", { name: "Ver planos" }).click({ timeout: 30_000 });
      const paywall = page.getByRole("dialog", { name: "Fale com a gente pra continuar" });
      await expect(paywall.getByRole("link", { name: /^Falar com a Girumo/ })).toHaveCount(1);
      await expect(paywall.getByRole("button", { name: /^Assinar/ })).toHaveCount(0);
      await expect(paywall).not.toContainText(/[46]97/);
    });

    test("Configurações: quem está no M e quem está no G", async ({ page }) => {
      await responder(page, planos, {}, planos[1]);
      await page.goto("/painel/configuracoes?secao=plano");
      const aba = page.getByTestId("configuracoes-plano");
      await expect(aba.getByRole("button", { name: "Ver o que muda" })).toHaveCount(1, { timeout: 30_000 });
      await expect(aba.getByRole("link", { name: /^Falar com a Girumo/ })).toHaveCount(1);

      await page.unrouteAll();
      await responder(page, planos, {}, planos[2]);
      await page.goto("/painel/configuracoes?secao=plano");
      await expect(aba.getByRole("link", { name: /^Falar com a Girumo/ })).toHaveCount(2, { timeout: 30_000 });
      await expect(aba.getByRole("button", { name: /^Ver o que/ })).toHaveCount(0);
      await expect(aba).not.toContainText(/[46]97/);
      expect(await semRolarDeLado(page)).toBe(true);
    });

    test("a faixa do teste diz o tamanho", async ({ page }) => {
      await responder(page, planos, {
        emTeste: { fim: FIM, codigo: "GROWTH", plano: planos[1].name, precoCents: 29700, semCobranca: false },
      });
      await page.goto("/painel");
      await expect(page.getByText(/^Teste grátis do plano M: faltam/)).toBeVisible({ timeout: 30_000 });
    });
  });
}
