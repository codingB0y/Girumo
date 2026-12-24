import { mkdirSync } from "node:fs";
import path from "node:path";

import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";

import { BASE_URL } from "./caminhos";
import { entrar, semErroDeRuntime } from "./sessao-helpers";

/**
 * Resultados › Anúncios, as conversas que a Meta informa. Com banco e sem rota simulada: a loja e o gasto saem de
 * `scripts/semear-e2e-local.ts` (loja própria com a Jornada ligada), que só existe no Supabase local. Dados inventados.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? "";
const LOCAL = URL.canParse(URL_SUPABASE) && new URL(URL_SUPABASE).hostname === "127.0.0.1";
const DONA = { email: "qa-conversas@girumo.test", senha: process.env.E2E_PASSWORD ?? "" };
/** Só para quem quer as fotos fora do relatório do Playwright. */
const PASTA_DAS_FOTOS = process.env.FOTOS_DIR;

const ZAP = "Chama no WhatsApp Exemplo";
const SITE = "Coleção Exemplo no Site";
const SEM_VENDA = "As vendas do WhatsApp ainda não estão ligadas a esta campanha";
/** O Intl separa "R$" do número com espaço sem quebra. */
const reais = (valor: string) => new RegExp(`R\\$\\s${valor}`);

test.skip(!LOCAL || !DONA.senha, "Precisa da loja semeada no Supabase local (infra/e2e/na-nuvem.sh ou o job e2e).");

/** Um login só para o arquivo: a porta de entrada barra muitas tentativas por minuto. */
let sessao: Awaited<ReturnType<BrowserContext["storageState"]>>;

test.beforeAll(async ({ browser }) => {
  const contexto = await browser.newContext({ baseURL: BASE_URL, storageState: { cookies: [], origins: [] } });
  await entrar(await contexto.newPage(), DONA, "/painel/resultados/anuncios");
  sessao = await contexto.storageState();
  await contexto.close();
});

async function naTela(browser: Browser, width: number) {
  const contexto = await browser.newContext({
    baseURL: BASE_URL, viewport: { width, height: 900 }, deviceScaleFactor: 2, storageState: sessao,
  });
  return { contexto, page: await contexto.newPage() };
}

async function abrir(page: Page): Promise<void> {
  await page.goto("/painel/resultados/anuncios");
  await expect(page.getByRole("heading", { name: "Do anúncio à venda" })).toBeVisible({ timeout: 30_000 });
}

async function fotografar(page: Page, largura: number): Promise<void> {
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra, `rolagem lateral em ${largura}px`).toBeLessThanOrEqual(0);
  if (!PASTA_DAS_FOTOS) return;
  mkdirSync(PASTA_DAS_FOTOS, { recursive: true });
  await page.screenshot({ path: path.join(PASTA_DAS_FOTOS, `conversas-${largura}.png`), fullPage: true });
}

for (const largura of [1280, 768]) {
  test(`tabela em ${largura} px: conversas, custo por conversa e o retorno explicado`, async ({ browser }) => {
    const { contexto, page } = await naTela(browser, largura);
    await abrir(page);

    const tabela = page.getByRole("table", { name: "Resultado por campanha, conjunto e anúncio" });
    await expect(tabela.getByRole("columnheader", { name: "Conversas" })).toBeVisible();
    // Colunas depois do nome: mini-funil, gasto, conversas, cadastros, compraram, vendido, retorno.
    const celulas = (nome: string) => tabela.getByRole("row").filter({ hasText: nome }).getByRole("cell");

    const zap = celulas(ZAP);
    await expect(zap.nth(1)).toContainText(reais("672"));
    await expect(zap.nth(2)).toContainText("320");
    await expect(zap.nth(2)).toContainText(/R\$\s2,10 por\sconversa/);
    await expect(zap.nth(3)).toHaveText("0");
    await expect(zap.nth(6).locator("[title]")).toHaveAttribute("title", SEM_VENDA);
    await expect(zap.nth(6)).toContainText(SEM_VENDA);
    await expect(zap.nth(6)).not.toContainText("×");

    const site = celulas(SITE);
    await expect(site.nth(2)).toHaveText("20");
    await expect(site.nth(3)).toHaveText("41");
    await expect(site.nth(5)).toContainText(reais("1\\.920"));
    await expect(site.nth(6)).toHaveText("5,1×");

    const total = celulas("Total dos anúncios");
    await expect(total.nth(2)).toHaveText("340");
    await expect(total.nth(3)).toHaveText("41");

    await tabela.getByRole("button", { name: `Abrir ${SITE}` }).click();
    await expect(celulas("Lojistas").nth(2)).toHaveText("—");

    const regras = page.getByText("Como cada número é contado");
    await regras.click();
    await expect(page.getByText(/Contadas pela própria Meta/)).toBeVisible();
    await regras.click();
    await tabela.getByRole("button", { name: `Fechar ${SITE}` }).click();

    // No computador a coluna a mais cabe sem rolar a tabela.
    if (largura === 1280) {
      expect(await tabela.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth)).toBeLessThanOrEqual(0);
    }
    await fotografar(page, largura);
    await semErroDeRuntime(page);
    await contexto.close();
  });
}

test("cartões em 390 px: conversas, custo por conversa e o retorno explicado", async ({ browser }) => {
  const { contexto, page } = await naTela(browser, 390);
  await abrir(page);

  const zap = page.getByRole("article", { name: ZAP });
  await expect(zap).toContainText(/320 conversas · R\$\s2,10 por\sconversa/);
  await expect(zap.locator(`[title="${SEM_VENDA}"]`)).toBeVisible();
  await expect(zap).toContainText(SEM_VENDA);

  const site = page.getByRole("article", { name: SITE });
  await expect(site).toContainText("20 conversas");
  await expect(site).not.toContainText("por conversa");
  await expect(site).toContainText("5,1×");
  await expect(site).not.toContainText(SEM_VENDA);

  await fotografar(page, 390);
  await semErroDeRuntime(page);
  await contexto.close();
});
