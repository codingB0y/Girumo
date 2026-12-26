import { expect, test, type Page } from "@playwright/test";

import { exigeCredenciais } from "./sessao-helpers";

/**
 * A lista da montagem do G. A rota é simulada, com prazo inventado: a loja de QA não tem montagem aberta, e abrir uma mudaria o
 * plano dela no meio da suíte. O que cada linha lê do banco está em `src/lib/montagem/lista.test.ts`.
 */
test.beforeEach(() => exigeCredenciais());

const montagem = {
  venceEm: "2027-01-25T15:00:00Z",
  itens: [
    ...["numero", "grupos", "link", "pagina", "post"].map((id) => ({ id, estado: "pronto" })),
    { id: "instagram", estado: "falta" }, { id: "bling", estado: "sem_leitura" }, { id: "google", estado: "falta" }, { id: "equipe", estado: "pronto" },
  ],
};

async function simular(page: Page, aberta: boolean) {
  await page.route("**/api/billing/montagem*", (r) => {
    const comLista = new URL(r.request().url()).searchParams.get("lista") === "1";
    return r.fulfill({ json: { montagem: aberta ? (comLista ? montagem : { venceEm: montagem.venceEm }) : null } });
  });
}

test("aberta: o Início e o Plano levam à lista, e ela diz o que está pronto e até quando dar o ok", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await simular(page, true);
  await page.goto("/painel/configuracoes?secao=plano");
  await expect(page.getByTestId("linha-da-montagem")).toContainText("até 25/01");
  await page.goto("/painel");
  await page.getByTestId("linha-da-montagem").click();
  await expect(page).toHaveURL(/\/painel\/montagem$/);

  const tela = page.getByTestId("montagem");
  await expect(tela.getByRole("heading", { level: 1 })).toHaveText("Sua loja montada");
  await expect(tela).toContainText("6 de 9 prontos.");
  await expect(tela.getByRole("link", { name: /Instagram respondendo/ })).toContainText("Falta");
  await expect(tela.getByRole("link", { name: /Pedidos do Bling/ })).toContainText("Não deu para conferir agora");
  await expect(tela).toContainText("Sem ok até 25/01, acabou, sem cobrança.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("sem montagem aberta: a tela leva ao Plano, e nenhuma linha aparece", async ({ page }) => {
  await page.goto("/painel/montagem");
  await expect(page).toHaveURL(/\/painel\/configuracoes\?secao=plano$/);
  await expect(page.getByTestId("configuracoes-plano")).toBeVisible();
  await expect(page.getByTestId("linha-da-montagem")).toHaveCount(0);
});

test("a leitura caiu: a tela diz e deixa tentar de novo", async ({ page }) => {
  let cai = true;
  await page.route("**/api/billing/montagem*", (r) => (cai ? r.fulfill({ status: 500, json: {} }) : r.fulfill({ json: { montagem } })));
  await page.goto("/painel/montagem");
  await expect(page.getByText("Não deu para abrir a sua lista.")).toBeVisible();
  cai = false;
  await page.getByRole("button", { name: "Tentar de novo" }).click();
  await expect(page.getByTestId("montagem")).toBeVisible();
});
